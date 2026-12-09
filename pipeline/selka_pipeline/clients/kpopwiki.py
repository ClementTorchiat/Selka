from __future__ import annotations

import json
import re
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any

from .cache import FileCache

KPOP_WIKI_API = "https://kpop.fandom.com/api.php"

NEGATIVE_KEYWORDS = (
    "tour",
    "japanese",
    "japan",
    "jp ",
    "mv ",
    "m/v",
    "music video",
    "behind",
    "album cover",
    "digital",
    "logo",
    "banner",
    "group ",
    " group",
    "unit ",
    " unit",
    "season's greetings",
    "seasons greetings",
    "anniversary",
    "making",
    "highlight medley",
    "tracklist",
    "scheduler",
    "schedule",
    "lyrics",
    "dance practice",
    "fancam",
    "jacket",
    "teaser video",
    "video teaser",
)

POSITIVE_KEYWORDS = (
    ("concept photo", 45),
    ("teaser photo", 40),
    ("title poster", 40),
    ("promotional photo", 35),
    ("promo photo", 35),
    ("individual", 25),
    ("concept", 20),
    ("teaser", 15),
    ("poster", 10),
)

VALID_IMAGE_EXTS = (".jpg", ".jpeg", ".png", ".webp")


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def _has_word(haystack_norm: str, needle_norm: str) -> bool:
    if not needle_norm:
        return False
    return re.search(rf"(?:^|\s){re.escape(needle_norm)}(?:\s|$)", haystack_norm) is not None


@dataclass
class ImageCandidate:
    file_title: str
    url: str
    width: int
    height: int
    score: float
    match_quality: str  # "exact_comeback" | "idol_fallback" | "eveil_editorial"
    gallery_page: str


class KpopWikiClient:
    """Queries Kpop Wiki (Fandom) MediaWiki API for idol galleries & comeback concept photos."""

    def __init__(
        self,
        user_agent: str,
        cache: FileCache | None = None,
        timeout: float = 15.0,
    ) -> None:
        self.user_agent = user_agent
        self.cache = cache or FileCache("kpopwiki", ttl_seconds=86400 * 7)
        self.timeout = timeout

    def _api(self, params: dict[str, Any]) -> dict[str, Any]:
        merged = {**params, "format": "json"}
        qs = urllib.parse.urlencode(sorted(merged.items()))
        cached = self.cache.get(qs)
        if cached is not None:
            return cached

        url = f"{KPOP_WIKI_API}?{qs}"
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": self.user_agent,
                "Accept": "application/json",
            },
        )
        with urllib.request.urlopen(req, timeout=self.timeout) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        self.cache.set(qs, data)
        return data

    def _page_exists(self, title: str) -> str | None:
        res = self._api(
            {"action": "query", "titles": title, "redirects": "1"}
        )
        pages = res.get("query", {}).get("pages", {})
        for pid, info in pages.items():
            if str(pid) != "-1" and "missing" not in info:
                return str(info.get("title", title))
        return None

    def find_idol_gallery_page(
        self, stage_name: str, group_name: str
    ) -> str | None:
        """Resolves the exact `<Idol>/Gallery` page on Kpop Wiki."""
        cache_key = f"gallery_lookup:{group_name}:{stage_name}"
        cached = self.cache.get(cache_key)
        if cached is not None:
            return cached.get("page")

        direct_candidates = [
            f"{stage_name} ({group_name})/Gallery",
            f"{stage_name}/Gallery",
        ]
        for cand in direct_candidates:
            resolved = self._page_exists(cand)
            if resolved and resolved.endswith("/Gallery"):
                self.cache.set(cache_key, {"page": resolved})
                return resolved

        # Fallback: MediaWiki search for `<stage_name> <group_name> Gallery`
        search_queries = [
            f'"{stage_name}" "{group_name}" Gallery',
            f"{stage_name} {group_name} Gallery",
            f"{stage_name} {group_name}",
        ]
        stage_norm = _norm(stage_name)
        group_norm = _norm(group_name)

        for q in search_queries:
            res = self._api(
                {
                    "action": "query",
                    "list": "search",
                    "srsearch": q,
                    "srlimit": 10,
                }
            )
            hits = [item["title"] for item in res.get("query", {}).get("search", [])]

            # Prefer explicit `<Idol>/Gallery` pages that mention the stage name
            for title in hits:
                t_norm = _norm(title)
                if (
                    title.endswith("/Gallery")
                    and not title.lower().startswith(group_name.lower() + "/gallery")
                    and _has_word(t_norm, stage_norm)
                ):
                    self.cache.set(cache_key, {"page": title})
                    return title

            # Or find the idol's main page and check `<MainPage>/Gallery`
            for title in hits:
                if "/" in title:
                    continue
                t_norm = _norm(title)
                if _has_word(t_norm, stage_norm) and t_norm != group_norm:
                    gallery_candidate = self._page_exists(f"{title}/Gallery")
                    if gallery_candidate:
                        self.cache.set(cache_key, {"page": gallery_candidate})
                        return gallery_candidate

        self.cache.set(cache_key, {"page": None})
        return None

    def list_page_images(self, page_title: str, max_images: int = 1200) -> list[str]:
        """Lists all File: titles embedded on a Kpop Wiki page (handling pagination)."""
        cache_key = f"page_images:{page_title}"
        cached = self.cache.get(cache_key)
        if cached is not None:
            return list(cached)

        images: list[str] = []
        imcontinue: str | None = None
        while len(images) < max_images:
            params: dict[str, Any] = {
                "action": "query",
                "titles": page_title,
                "prop": "images",
                "imlimit": 500,
            }
            if imcontinue:
                params["imcontinue"] = imcontinue
            res = self._api(params)
            for page_info in res.get("query", {}).get("pages", {}).values():
                for im in page_info.get("images", []):
                    title = str(im.get("title", ""))
                    if title.lower().endswith(VALID_IMAGE_EXTS):
                        images.append(title)
            imcontinue = res.get("continue", {}).get("imcontinue")
            if not imcontinue:
                break

        self.cache.set(cache_key, images)
        return images

    def get_image_infos(self, file_titles: list[str]) -> dict[str, dict[str, Any]]:
        """Fetches URL and pixel dimensions for up to 50 File: titles per call."""
        infos: dict[str, dict[str, Any]] = {}
        for i in range(0, len(file_titles), 40):
            batch = file_titles[i : i + 40]
            if not batch:
                continue
            res = self._api(
                {
                    "action": "query",
                    "titles": "|".join(batch),
                    "prop": "imageinfo",
                    "iiprop": "url|size",
                }
            )
            for page_info in res.get("query", {}).get("pages", {}).values():
                title = page_info.get("title")
                ii_list = page_info.get("imageinfo")
                if title and ii_list:
                    ii = ii_list[0]
                    infos[title] = {
                        "url": ii.get("url"),
                        "width": int(ii.get("width", 0) or 0),
                        "height": int(ii.get("height", 0) or 0),
                    }
        return infos

    def _score_filename(
        self,
        file_title: str,
        *,
        stage_name: str,
        group_name: str,
        comeback_title: str | None,
    ) -> tuple[float, str]:
        name_no_prefix = file_title.removeprefix("File:")
        lower = name_no_prefix.lower()
        norm_name = _norm(name_no_prefix)
        stage_norm = _norm(stage_name)
        cb_norm = _norm(comeback_title) if comeback_title else ""

        score = 0.0
        quality = "idol_fallback"

        if comeback_title:
            if _has_word(norm_name, cb_norm):
                score += 100.0
                quality = "exact_comeback"
                # Bonus when comeback title directly precedes concept/teaser/poster
                if (
                    f"{cb_norm} concept" in norm_name
                    or f"{cb_norm} teaser" in norm_name
                    or f"{cb_norm} title" in norm_name
                    or f"{cb_norm} promo" in norm_name
                ):
                    score += 35.0
            else:
                # Keep as fallback candidate only if it's a clean concept/promo photo
                score -= 20.0
        else:
            quality = "eveil_editorial"
            if any(k in lower for k in ("polaroid", "concert", "stage", "award", "encore")):
                score += 25.0

        if _has_word(norm_name, stage_norm):
            score += 20.0
        if _has_word(norm_name, _norm(group_name)):
            score += 10.0

        for kw, bonus in POSITIVE_KEYWORDS:
            if kw in lower:
                score += bonus
                break

        for neg in NEGATIVE_KEYWORDS:
            if neg in lower:
                score -= 45.0

        # Slightly prefer photo #1 / #2 over #15 (main concept shots come first)
        if re.search(r"\b1\.(jpg|jpeg|png|webp)$", lower):
            score += 6.0
        elif re.search(r"\b2\.(jpg|jpeg|png|webp)$", lower):
            score += 3.0

        return score, quality

    def find_best_photos(
        self,
        *,
        group_name: str,
        stage_name: str,
        comeback_title: str | None,
        top_k: int = 5,
    ) -> list[ImageCandidate]:
        """Returns up to top_k ranked concept-photo candidates with dimensions & URLs."""
        gallery_page = self.find_idol_gallery_page(stage_name, group_name)
        if not gallery_page:
            return []

        all_files = self.list_page_images(gallery_page)
        if not all_files:
            return []

        pre_scored: list[tuple[float, str, str]] = []
        for f in all_files:
            s, quality = self._score_filename(
                f,
                stage_name=stage_name,
                group_name=group_name,
                comeback_title=comeback_title,
            )
            pre_scored.append((s, quality, f))

        pre_scored.sort(key=lambda x: x[0], reverse=True)
        shortlist = pre_scored[:20]

        infos = self.get_image_infos([f for _, _, f in shortlist])
        candidates: list[ImageCandidate] = []

        for base_score, quality, f in shortlist:
            info = infos.get(f)
            if not info or not info.get("url"):
                continue
            w = info["width"]
            h = info["height"]
            if w < 300 or h < 300:
                continue

            final_score = base_score
            ratio = w / h
            # Target photocard aspect ratio is 2:3 (~0.667)
            if h >= w:
                final_score += 25.0
                closeness = max(0.0, 1.0 - abs(ratio - (2.0 / 3.0)) * 2.0)
                final_score += 15.0 * closeness
            else:
                # Landscape still usable via center crop, but portrait is strongly preferred
                final_score -= 10.0

            if w >= 700 and h >= 900:
                final_score += 12.0

            candidates.append(
                ImageCandidate(
                    file_title=f,
                    url=str(info["url"]),
                    width=w,
                    height=h,
                    score=round(final_score, 1),
                    match_quality=quality,
                    gallery_page=gallery_page,
                )
            )

        candidates.sort(key=lambda c: c.score, reverse=True)
        return candidates[:top_k]
