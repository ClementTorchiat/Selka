from __future__ import annotations

import html
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any, Sequence

from .cache import FileCache
from .dbkpop import (
    EXCLUDE_FILE_TOKENS,
    _contains_token_seq,
    _matches_member,
    _tokens,
)

SOOMPI_API = "https://www.soompi.com/wp-json/wp/v2"
MVTEASER_CATEGORY_ID = 21381

SOOMPI_IMG_RE = re.compile(
    r"https://\d\.soompi\.io/wp-content/uploads/[^\s\"'<>]+\.(?:jpg|jpeg|png|webp)",
    re.IGNORECASE,
)
WP_THUMB_SUFFIX_RE = re.compile(r"-\d+x\d+\.(?:jpg|jpeg|png|webp)$", re.IGNORECASE)

SOOMPI_EXCLUDE_FILE_WORDS = EXCLUDE_FILE_TOKENS | {
    "soompi",
    "banner",
    "highlight",
    "medley",
    "teaser",
    "poster",
    "map",
    "promo",
    "concept",
}

SOOMPI_EXCLUDE_TITLE_WORDS = (
    "drama",
    "ost",
    "reality show",
    "variety",
    "light stick",
    "lightstick",
    "photobook",
    "season's greetings",
    "seasons greetings",
    "announces plans",
    "confirms plans",
    "collaborates with",
    "collab",
    "covers",
    "k-drama",
    "film",
    "movie",
    "merch",
    "pop-up",
    "fanmeeting",
    "concert",
    "tour",
    "interview",
    "performance video",
    "choreography",
    "dance practice",
    "remix",
    "overwatch",
    "pubg",
)


@dataclass
class SoompiPhotoMatch:
    url: str
    filename: str
    post_id: int
    post_slug: str
    post_title: str
    post_date: str
    score: float


class SoompiClient:
    """Fetches official HD comeback concept photos from Soompi's public WordPress REST API.

    Uses category 21381 (MV/Teaser master comeback threads, active through 2026) and
    enforces the exact same strict solo-member filename matching as DbkpopClient.
    """

    def __init__(
        self,
        user_agent: str,
        cache: FileCache | None = None,
        timeout: float = 18.0,
    ) -> None:
        self.user_agent = user_agent
        self.cache = cache or FileCache("soompi", ttl_seconds=86400 * 7)
        self.timeout = timeout

    def _wp_get(self, path: str, params: dict[str, Any] | None = None) -> Any:
        params = params or {}
        qs = urllib.parse.urlencode(sorted(params.items()))
        cache_key = f"{path}?{qs}"
        cached = self.cache.get(cache_key)
        if cached is not None:
            return cached

        url = f"{SOOMPI_API}/{path}" + (f"?{qs}" if qs else "")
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
        time.sleep(0.18)
        return data

    def find_group_tag_id(self, group_name: str) -> int | None:
        try:
            tags = self._wp_get(
                "tags",
                {"search": group_name, "per_page": 10, "_fields": "id,name,slug,count"},
            )
        except (urllib.error.URLError, TimeoutError, OSError):
            return None

        target_norm = " ".join(_tokens(group_name))
        best: dict[str, Any] | None = None
        for t in tags:
            name_norm = " ".join(_tokens(str(t.get("name", ""))))
            if name_norm == target_norm:
                if best is None or int(t.get("count", 0)) > int(best.get("count", 0)):
                    best = t
        # Special case: (G)I-DLE is tagged "i-dle" or "(G)I-DLE" on Soompi
        if best is None and target_norm == "g i dle":
            for alt_q in ("(G)I-DLE", "i-dle"):
                try:
                    alt_tags = self._wp_get(
                        "tags",
                        {"search": alt_q, "per_page": 10, "_fields": "id,name,slug,count"},
                    )
                except (urllib.error.URLError, TimeoutError, OSError):
                    continue
                for t in alt_tags:
                    if int(t.get("count", 0)) > 100 and (
                        "idle" in "".join(_tokens(str(t.get("name", ""))))
                    ):
                        if best is None or int(t.get("count", 0)) > int(best.get("count", 0)):
                            best = t
        if best is None and tags:
            # Only fallback if slug/name closely matches
            for t in sorted(tags, key=lambda x: int(x.get("count", 0)), reverse=True):
                if target_norm in " ".join(_tokens(str(t.get("name", "")))):
                    best = t
                    break
        return int(best["id"]) if best and int(best.get("count", 0)) > 0 else None

    def list_group_mvteaser_posts(
        self,
        tag_id: int,
        *,
        max_pages: int = 3,
    ) -> list[dict[str, Any]]:
        """Fetches MV/Teaser master comeback threads for a group (100/page, with content)."""
        all_posts: list[dict[str, Any]] = []
        seen: set[int] = set()
        for page_num in range(1, max_pages + 1):
            try:
                batch = list(
                    self._wp_get(
                        "posts",
                        {
                            "tags": tag_id,
                            "categories": MVTEASER_CATEGORY_ID,
                            "per_page": 50,
                            "page": page_num,
                            "_fields": "id,date,slug,title,content",
                        },
                    )
                )
            except (urllib.error.URLError, TimeoutError, OSError):
                break
            if not batch:
                break
            for p in batch:
                pid = int(p["id"])
                if pid not in seen:
                    seen.add(pid)
                    all_posts.append(p)
                    # Warm single-post cache for fetch_images.py
                    single_key = f"posts/{pid}?_fields=id%2Cdate%2Cslug%2Ctitle%2Ccontent"
                    if self.cache.get(single_key) is None:
                        self.cache.set(single_key, p)
            if len(batch) < 50:
                break
        return all_posts

    def get_post_images(self, post_id: int) -> tuple[dict[str, Any] | None, list[str]]:
        try:
            post = self._wp_get(
                f"posts/{post_id}",
                {"_fields": "id,date,slug,title,content"},
            )
        except (urllib.error.URLError, TimeoutError, OSError):
            return None, []
        return post, self.extract_full_images_from_post(post)

    @staticmethod
    def extract_full_images_from_post(post: dict[str, Any]) -> list[str]:
        body = post.get("content", {}).get("rendered", "") or ""
        urls = list(dict.fromkeys(SOOMPI_IMG_RE.findall(body)))
        return [u for u in urls if not WP_THUMB_SUFFIX_RE.search(u)]

    @staticmethod
    def extract_era_title(post_title: str) -> str | None:
        cleaned = html.unescape(post_title).strip()
        lower = cleaned.lower()
        if any(bad in lower for bad in SOOMPI_EXCLUDE_TITLE_WORDS):
            return None
        # Soompi comeback articles consistently quote the track/album title in “...” or "..."
        quoted = re.findall(r"[“\"]([^”\"]{2,44})[”\"]", cleaned)
        if not quoted:
            return None
        # Ignore generic quotes like "1st" or "D-1"
        for q in quoted:
            cand = q.strip(" .,!?;:-")
            if len(cand) >= 2 and cand.lower() not in {"d-1", "mv", "teaser", "1st", "2nd", "3rd"}:
                return cand
        return None

    @staticmethod
    def match_solo_photos_in_post(
        post: dict[str, Any],
        active_members: Sequence[str],
    ) -> dict[str, list[SoompiPhotoMatch]]:
        """Strictly matches solo member HD concept photos inside a Soompi post."""
        urls = SoompiClient.extract_full_images_from_post(post)
        post_id = int(post["id"])
        post_slug = str(post.get("slug", ""))
        post_title = html.unescape(str(post.get("title", {}).get("rendered", post_slug)))
        post_date = str(post.get("date", ""))[:10]

        by_member: dict[str, list[SoompiPhotoMatch]] = {m: [] for m in active_members}
        for url in urls:
            filename = url.rsplit("/", 1)[-1]
            stem = filename.rsplit(".", 1)[0]
            # Strip trailing 6-char Soompi hash like Karina_26ebf0 -> Karina
            stem_no_hash = re.sub(r"_[0-9a-f]{6}$", "", stem, flags=re.IGNORECASE)
            toks = _tokens(stem_no_hash)
            if not toks:
                continue
            if any(bad in toks for bad in ("banner", "soompi", "tracklist", "schedule", "scheduler", "cover", "all", "group", "unit", "members", "logo")):
                continue

            matched = [m for m in active_members if _matches_member(toks, m)]
            if len(matched) != 1:
                continue

            member = matched[0]
            score = 100.0
            # Prefer clean member-named portrait photos over numbered multi-shot derivatives
            if len(toks) <= 3:
                score += 12.0
            if toks and toks[-1] == "1":
                score += 6.0
            elif toks and toks[-1] == "2":
                score += 3.0
            if filename.lower().endswith((".jpeg", ".jpg")):
                score += 4.0

            by_member[member].append(
                SoompiPhotoMatch(
                    url=url,
                    filename=filename,
                    post_id=post_id,
                    post_slug=post_slug,
                    post_title=post_title,
                    post_date=post_date,
                    score=score,
                )
            )

        for m in by_member:
            by_member[m].sort(key=lambda x: x.score, reverse=True)
        return by_member

    def find_comeback_photos_by_member(
        self,
        *,
        soompi_post_id: int,
        active_members: Sequence[str],
    ) -> dict[str, list[SoompiPhotoMatch]]:
        post, _ = self.get_post_images(int(soompi_post_id))
        if not post:
            return {m: [] for m in active_members}
        return self.match_solo_photos_in_post(post, active_members)
