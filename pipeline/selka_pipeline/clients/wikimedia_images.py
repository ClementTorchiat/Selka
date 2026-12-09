from __future__ import annotations

import json
import re
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any

from .cache import FileCache

VALID_EXTS = (".jpg", ".jpeg", ".png", ".webp")
SKIP_KEYWORDS = (
    "logo",
    "signature",
    "autograph",
    "flag",
    "icon",
    "map",
    "diagram",
    "poster",
    "album",
    "cover",
    "lightstick",
)


def _strip_html(raw: str | None) -> str:
    if not raw:
        return ""
    return re.sub(r"<[^>]+>", "", raw).strip()


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def _has_word(haystack_norm: str, needle_norm: str) -> bool:
    if not needle_norm:
        return False
    return (
        re.search(rf"(?:^|\s){re.escape(needle_norm)}(?:\s|$)", haystack_norm)
        is not None
    )


@dataclass
class WikimediaImageCandidate:
    file_title: str
    download_url: str
    page_url: str
    width: int
    height: int
    license_name: str
    artist: str
    source: str  # "wikipedia_en" | "wikipedia_ko" | "wikimedia_commons"
    score: float


class WikimediaImageClient:
    """Fetches open-licensed idol portraits via official Wikipedia & Wikimedia Commons APIs."""

    def __init__(
        self,
        user_agent: str,
        cache: FileCache | None = None,
        timeout: float = 15.0,
    ) -> None:
        self.user_agent = user_agent
        self.cache = cache or FileCache("wikimedia_images", ttl_seconds=86400 * 7)
        self.timeout = timeout

    def _api(self, host: str, params: dict[str, Any]) -> dict[str, Any]:
        merged = {**params, "format": "json"}
        qs = urllib.parse.urlencode(sorted(merged.items()))
        cache_key = f"{host}?{qs}"
        cached = self.cache.get(cache_key)
        if cached is not None:
            return cached

        url = f"https://{host}/w/api.php?{qs}"
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": self.user_agent,
                "Accept": "application/json",
            },
        )
        with urllib.request.urlopen(req, timeout=self.timeout) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        self.cache.set(cache_key, data)
        return data

    def _image_info_from_commons(
        self, file_title: str, source: str, base_score: float = 100.0
    ) -> WikimediaImageCandidate | None:
        normalized = (
            file_title
            if file_title.startswith("File:")
            else f"File:{file_title}"
        )
        if not normalized.lower().endswith(VALID_EXTS):
            return None

        res = self._api(
            "commons.wikimedia.org",
            {
                "action": "query",
                "titles": normalized,
                "prop": "imageinfo",
                "iiprop": "url|size|extmetadata",
                "iiurlwidth": 1000,
            },
        )
        for pid, info in res.get("query", {}).get("pages", {}).items():
            if str(pid) == "-1":
                continue
            ii_list = info.get("imageinfo")
            if not ii_list:
                continue
            ii = ii_list[0]
            url = ii.get("thumburl") or ii.get("url")
            if not url:
                continue
            w = int(ii.get("thumbwidth") or ii.get("width") or 0)
            h = int(ii.get("thumbheight") or ii.get("height") or 0)
            if w < 250 or h < 250:
                continue
            meta = ii.get("extmetadata", {})
            lic = _strip_html(meta.get("LicenseShortName", {}).get("value")) or "CC / Wikimedia"
            artist = _strip_html(meta.get("Artist", {}).get("value"))[:120] or "Wikimedia Commons"
            return WikimediaImageCandidate(
                file_title=str(info.get("title", normalized)),
                download_url=str(url),
                page_url=str(ii.get("descriptionurl") or ""),
                width=w,
                height=h,
                license_name=lic,
                artist=artist,
                source=source,
                score=base_score,
            )
        return None

    def get_wikipedia_pageimage(
        self,
        host: str,
        slug: str | None,
        exclude_group_slug: str | None = None,
    ) -> WikimediaImageCandidate | None:
        if not slug:
            return None
        res = self._api(
            host,
            {
                "action": "query",
                "titles": slug.replace(" ", "_"),
                "redirects": "1",
                "prop": "pageimages",
                "piprop": "thumbnail|name",
                "pithumbsize": 1000,
            },
        )
        redirects = res.get("query", {}).get("redirects", [])
        if any("tofragment" in r for r in redirects):
            return None

        pages = res.get("query", {}).get("pages", {})
        for pid, info in pages.items():
            if str(pid) == "-1" or "missing" in info:
                continue
            title = str(info.get("title", "")).replace(" ", "_")
            if exclude_group_slug and title.lower() == exclude_group_slug.lower():
                return None

            pageimage = info.get("pageimage")
            thumb = info.get("thumbnail", {})
            if pageimage:
                commons_cand = self._image_info_from_commons(
                    str(pageimage),
                    source="wikipedia_en" if host.startswith("en.") else "wikipedia_ko",
                    base_score=110.0,
                )
                if commons_cand:
                    return commons_cand

            # Fallback directly to Wikipedia thumbnail if file is local to that wiki
            src = thumb.get("source")
            if src and any(ext in str(src).lower() for ext in VALID_EXTS):
                return WikimediaImageCandidate(
                    file_title=f"File:{pageimage or title}",
                    download_url=str(src),
                    page_url=f"https://{host}/wiki/{urllib.parse.quote(title)}",
                    width=int(thumb.get("width", 0) or 0),
                    height=int(thumb.get("height", 0) or 0),
                    license_name="Wikipedia / Wikimedia",
                    artist="Wikimedia",
                    source="wikipedia_en" if host.startswith("en.") else "wikipedia_ko",
                    score=100.0,
                )
        return None

    def search_commons_portraits(
        self,
        *,
        stage_name: str,
        group_name: str,
        top_k: int = 5,
        prefer_stage_or_award: bool = False,
        exclude_titles: set[str] | None = None,
    ) -> list[WikimediaImageCandidate]:
        exclude = exclude_titles or set()
        stage_norm = _norm(stage_name)
        group_norm = _norm(group_name)

        queries = [
            f'"{stage_name}" "{group_name}"',
            f"{stage_name} {group_name}",
        ]
        if prefer_stage_or_award:
            queries.insert(0, f'"{stage_name}" "{group_name}" concert OR stage OR award')

        candidates_by_title: dict[str, WikimediaImageCandidate] = {}

        for q in queries:
            res = self._api(
                "commons.wikimedia.org",
                {
                    "action": "query",
                    "generator": "search",
                    "gsrnamespace": 6,
                    "gsrsearch": q,
                    "gsrlimit": 15,
                    "prop": "imageinfo",
                    "iiprop": "url|size|extmetadata",
                    "iiurlwidth": 1000,
                },
            )
            pages = res.get("query", {}).get("pages", {})
            for info in pages.values():
                title = str(info.get("title", ""))
                if not title or title in exclude or title in candidates_by_title:
                    continue
                lower = title.lower()
                if not lower.endswith(VALID_EXTS):
                    continue
                if any(bad in lower for bad in SKIP_KEYWORDS):
                    continue

                ii_list = info.get("imageinfo")
                if not ii_list:
                    continue
                ii = ii_list[0]
                url = ii.get("thumburl") or ii.get("url")
                if not url:
                    continue
                w = int(ii.get("thumbwidth") or ii.get("width") or 0)
                h = int(ii.get("thumbheight") or ii.get("height") or 0)
                if w < 300 or h < 300:
                    continue

                t_norm = _norm(title)
                score = 50.0
                if _has_word(t_norm, stage_norm):
                    score += 35.0
                else:
                    # Avoid unrelated group shots where stage_name isn't in filename
                    score -= 25.0
                if _has_word(t_norm, group_norm):
                    score += 15.0

                # Prefer solo portrait aspect ratio (~2:3)
                ratio = w / h
                if h >= w:
                    score += 25.0
                    closeness = max(0.0, 1.0 - abs(ratio - (2.0 / 3.0)) * 2.0)
                    score += 15.0 * closeness
                else:
                    score -= 12.0

                # Penalize multi-member photos ("and", "&", ",")
                if " and " in lower or " & " in lower or "," in title:
                    score -= 20.0

                if prefer_stage_or_award and any(
                    k in lower for k in ("concert", "stage", "festival", "tour", "award", "coachella", "mama")
                ):
                    score += 20.0

                meta = ii.get("extmetadata", {})
                lic = _strip_html(meta.get("LicenseShortName", {}).get("value")) or "CC / Wikimedia"
                artist = _strip_html(meta.get("Artist", {}).get("value"))[:120] or "Wikimedia Commons"

                candidates_by_title[title] = WikimediaImageCandidate(
                    file_title=title,
                    download_url=str(url),
                    page_url=str(ii.get("descriptionurl") or ""),
                    width=w,
                    height=h,
                    license_name=lic,
                    artist=artist,
                    source="wikimedia_commons",
                    score=round(score, 1),
                )

            if len(candidates_by_title) >= top_k:
                break

        ranked = sorted(
            candidates_by_title.values(), key=lambda c: c.score, reverse=True
        )
        return ranked[:top_k]

    def find_idol_photos(
        self,
        *,
        stage_name: str,
        group_name: str,
        wiki_en_slug: str | None,
        wiki_ko_slug: str | None,
        group_en_slug: str | None,
        group_ko_slug: str | None,
        prefer_distinct_eveil: bool = False,
        exclude_titles: set[str] | None = None,
        top_k: int = 5,
    ) -> list[WikimediaImageCandidate]:
        exclude = exclude_titles or set()
        results: list[WikimediaImageCandidate] = []
        seen: set[str] = set(exclude)

        if not prefer_distinct_eveil:
            for host, slug, gslug in (
                ("en.wikipedia.org", wiki_en_slug, group_en_slug),
                ("ko.wikipedia.org", wiki_ko_slug, group_ko_slug),
            ):
                cand = self.get_wikipedia_pageimage(host, slug, exclude_group_slug=gslug)
                if cand and cand.file_title not in seen:
                    seen.add(cand.file_title)
                    results.append(cand)

        commons_hits = self.search_commons_portraits(
            stage_name=stage_name,
            group_name=group_name,
            top_k=top_k,
            prefer_stage_or_award=prefer_distinct_eveil,
            exclude_titles=seen,
        )
        for c in commons_hits:
            if c.file_title not in seen:
                seen.add(c.file_title)
                results.append(c)

        results.sort(key=lambda c: c.score, reverse=True)
        return results[:top_k]
