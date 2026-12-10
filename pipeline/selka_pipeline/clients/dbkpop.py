from __future__ import annotations

import json
import re
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any, Sequence

from .cache import FileCache

DBKPOP_API = "https://dbkpop.com/wp-json/wp/v2"

IMAGE_URL_RE = re.compile(
    r"https://dbkpop\.com/wp-content/uploads/[^\s\"'<>]+\.(?:jpg|jpeg|png|webp)",
    re.IGNORECASE,
)
WP_THUMB_SUFFIX_RE = re.compile(r"-\d+x\d+\.(?:jpg|jpeg|png|webp)$", re.IGNORECASE)

EXCLUDE_FILE_TOKENS = {
    "all",
    "group",
    "unit",
    "members",
    "screencap",
    "screencaps",
    "cover",
    "tracklist",
    "logo",
    "banner",
    "schedule",
    "scheduler",
    "album",
}

EXCLUDE_POST_SLUG_WORDS = (
    "screencap",
    "mv-teaser-screencaps",
    "instagram",
    "followers",
    "comebacks-and-debuts",
    "profile",
    "debut-day",
)


def _ascii_lower(text: str) -> str:
    return (
        unicodedata.normalize("NFD", text)
        .encode("ascii", "ignore")
        .decode("ascii")
        .lower()
    )


def _tokens(text: str) -> list[str]:
    return [t for t in re.split(r"[^a-z0-9]+", _ascii_lower(text)) if t]


def _member_aliases(stage_name: str) -> list[list[str]]:
    """Returns acceptable token sequences for matching an idol's stage name in filenames."""
    base = _tokens(stage_name)
    aliases: list[list[str]] = [base]
    joined = "".join(base)
    if len(base) > 1:
        aliases.append([joined])
        # For Korean two-word names (e.g. "Kim Jiwoong", "Sung Hanbin", "Na Goeun"),
        # dbkpop filenames frequently use only the given name token.
        if base[0] in {
            "kim",
            "park",
            "lee",
            "choi",
            "jung",
            "sung",
            "seok",
            "han",
            "na",
            "moon",
            "huh",
            "hong",
            "zhang",
        } and len(base[1]) >= 3:
            aliases.append([base[1]])
        if base[-1] in {"moon"} and len(base[0]) >= 4:
            aliases.append([base[0]])

    # Common K-pop stage-name romanizations used on dbkpop
    specials: dict[str, list[list[str]]] = {
        "j hope": [["j", "hope"], ["jhope"]],
        "jungkook": [["jungkook"], ["jung", "kook"]],
        "chaewon": [["chaewon"], ["kim", "chaewon"]],
        "yunjin": [["yunjin"], ["huh", "yunjin"]],
        "eunchae": [["eunchae"], ["hong", "eunchae"]],
        "rose": [["rose"]],
        "s coups": [["s", "coups"], ["scoups"]],
        "d o": [["d", "o"], ["do"]],
        "i n": [["i", "n"], ["in"]],
        "i m": [["i", "m"], ["im"]],
        "e u": [["e", "u"], ["eu"]],
        "j seph": [["j", "seph"], ["jseph"]],
        "ni ki": [["ni", "ki"], ["niki"]],
        "huening kai": [["huening", "kai"], ["hueningkai"], ["kai"]],
        "huening bahiyyih": [["huening", "bahiyyih"], ["bahiyyih"]],
        "bang chan": [["bang", "chan"], ["bangchan"], ["chan"]],
        "lee know": [["lee", "know"], ["leeknow"]],
        "moon sua": [["moon", "sua"], ["moonsua"], ["sua"]],
        "chanelle moon": [["chanelle", "moon"], ["chanelle"]],
        "the8": [["the8"], ["minghao"]],
        "dk": [["dk"], ["dokyeom"]],
        "joohoney": [["joohoney"], ["jooheon"]],
        "yubin": [["yubin"], ["binnie"]],
    }
    key = " ".join(base)
    if key in specials:
        for seq in specials[key]:
            if seq not in aliases:
                aliases.append(seq)
    return aliases


def _contains_token_seq(haystack_tokens: list[str], seq: list[str]) -> bool:
    if not seq or len(seq) > len(haystack_tokens):
        return False
    n = len(seq)
    for i in range(len(haystack_tokens) - n + 1):
        if haystack_tokens[i : i + n] == seq:
            return True
    return False


def _matches_member(filename_tokens: list[str], stage_name: str) -> bool:
    for seq in _member_aliases(stage_name):
        if _contains_token_seq(filename_tokens, seq):
            return True
    return False


@dataclass
class DbkpopPhotoMatch:
    url: str
    filename: str
    post_id: int
    post_slug: str
    post_title: str
    post_date: str
    score: float


class DbkpopClient:
    """Fetches official HD comeback concept photos from dbkpop.com's public WordPress REST API.

    Applies strict solo-member filename matching (zero wrong-person photos, zero group shots).
    """

    def __init__(
        self,
        user_agent: str,
        cache: FileCache | None = None,
        timeout: float = 18.0,
    ) -> None:
        self.user_agent = user_agent
        self.cache = cache or FileCache("dbkpop", ttl_seconds=86400 * 7)
        self.timeout = timeout

    def _wp_get(self, path: str, params: dict[str, Any] | None = None) -> Any:
        params = params or {}
        qs = urllib.parse.urlencode(sorted(params.items()))
        cache_key = f"{path}?{qs}"
        cached = self.cache.get(cache_key)
        if cached is not None:
            return cached

        url = f"{DBKPOP_API}/{path}" + (f"?{qs}" if qs else "")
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
        time.sleep(0.2)
        return data

    def find_group_tag_id(self, group_name: str) -> int | None:
        tags = self._wp_get(
            "tags",
            {"search": group_name, "per_page": 10, "_fields": "id,name,slug,count"},
        )
        target_norm = " ".join(_tokens(group_name))
        best: dict[str, Any] | None = None
        for t in tags:
            name_norm = " ".join(_tokens(str(t.get("name", ""))))
            if name_norm == target_norm:
                if best is None or int(t.get("count", 0)) > int(best.get("count", 0)):
                    best = t
        if best is None and tags:
            best = max(tags, key=lambda t: int(t.get("count", 0)))
        return int(best["id"]) if best and int(best.get("count", 0)) > 0 else None

    def list_group_posts(
        self,
        tag_id: int,
        *,
        after_iso: str | None = None,
        before_iso: str | None = None,
        per_page: int = 40,
        page: int = 1,
        include_content: bool = False,
    ) -> list[dict[str, Any]]:
        fields = "id,date,slug,title,content" if include_content else "id,date,slug,title"
        params: dict[str, Any] = {
            "tags": tag_id,
            "per_page": per_page,
            "page": page,
            "_fields": fields,
        }
        if after_iso:
            params["after"] = after_iso
        if before_iso:
            params["before"] = before_iso
        try:
            return list(self._wp_get("posts", params))
        except urllib.error.HTTPError:
            return []

    def list_all_group_posts(
        self,
        tag_id: int,
        *,
        max_pages: int = 15,
    ) -> list[dict[str, Any]]:
        """Paginates through ALL dbkpop post stubs for a group tag (100/page)."""
        all_posts: list[dict[str, Any]] = []
        seen_ids: set[int] = set()
        for page_num in range(1, max_pages + 1):
            batch = self.list_group_posts(
                tag_id,
                per_page=100,
                page=page_num,
                include_content=False,
            )
            if not batch:
                break
            for p in batch:
                pid = int(p["id"])
                if pid not in seen_ids:
                    seen_ids.add(pid)
                    all_posts.append(p)
            if len(batch) < 100:
                break
        return all_posts

    def search_group_posts(
        self,
        group_name: str,
        group_slug: str,
        *,
        max_pages: int = 5,
    ) -> list[dict[str, Any]]:
        """Finds untagged posts for a group via WP search, strictly matching the group in slug/title."""
        slug_norm = group_slug.lower()
        name_toks = _tokens(group_name)
        results: list[dict[str, Any]] = []
        seen_ids: set[int] = set()
        for page_num in range(1, max_pages + 1):
            params = {
                "search": group_name,
                "per_page": 100,
                "page": page_num,
                "_fields": "id,date,slug,title",
            }
            try:
                batch = list(self._wp_get("posts", params))
            except urllib.error.HTTPError:
                break
            if not batch:
                break
            for p in batch:
                pid = int(p["id"])
                if pid in seen_ids:
                    continue
                slug = str(p.get("slug", "")).lower()
                title = str(p.get("title", {}).get("rendered", ""))
                slug_toks = _tokens(slug)
                title_toks = _tokens(title)
                if (
                    slug_norm in slug
                    or _contains_token_seq(slug_toks, name_toks)
                    or _contains_token_seq(title_toks, name_toks)
                ):
                    seen_ids.add(pid)
                    results.append(p)
            if len(batch) < 100:
                break
        return results

    @staticmethod
    def extract_full_images_from_post(post: dict[str, Any]) -> list[str]:
        html = post.get("content", {}).get("rendered", "") or ""
        urls = sorted(set(IMAGE_URL_RE.findall(html)))
        return [u for u in urls if not WP_THUMB_SUFFIX_RE.search(u)]

    def get_post_images(self, post_id: int) -> tuple[dict[str, Any] | None, list[str]]:
        try:
            post = self._wp_get(
                f"posts/{post_id}",
                {"_fields": "id,date,slug,title,content"},
            )
        except urllib.error.HTTPError:
            return None, []
        html = post.get("content", {}).get("rendered", "") or ""
        urls = sorted(set(IMAGE_URL_RE.findall(html)))
        full_urls = [u for u in urls if not WP_THUMB_SUFFIX_RE.search(u)]
        return post, full_urls

    def _rank_comeback_posts(
        self,
        posts: list[dict[str, Any]],
        comeback_title: str,
        album_hint: str | None = None,
    ) -> list[dict[str, Any]]:
        cb_tokens = _tokens(comeback_title)
        hint_tokens = _tokens(album_hint) if album_hint else []

        scored: list[tuple[float, dict[str, Any]]] = []
        for p in posts:
            slug = str(p.get("slug", "")).lower()
            if any(bad in slug for bad in EXCLUDE_POST_SLUG_WORDS):
                continue
            slug_toks = _tokens(slug)

            score = 0.0
            matched_era = False
            if cb_tokens and _contains_token_seq(slug_toks, cb_tokens):
                score += 100.0
                matched_era = True
            if hint_tokens and _contains_token_seq(slug_toks, hint_tokens):
                score += 95.0
                matched_era = True
            if not matched_era:
                continue

            if "concept" in slug_toks:
                score += 35.0
            if "teaser" in slug_toks:
                score += 25.0
            if "photos" in slug_toks or "photo" in slug_toks:
                score += 20.0
            if "poster" in slug_toks or "posters" in slug_toks:
                score += 15.0
            if "individual" in slug_toks or "all" in slug_toks:
                score += 15.0
            if "uhd" in slug_toks or "hd" in slug_toks or "hq" in slug_toks:
                score += 10.0
            if "group-teaser" in slug:
                score -= 10.0

            scored.append((score, p))

        scored.sort(key=lambda x: x[0], reverse=True)
        return [p for _, p in scored]

    def find_comeback_photos_by_member(
        self,
        *,
        group_name: str,
        comeback_title: str,
        release_date: str,
        active_members: Sequence[str],
        album_hint: str | None = None,
        pinned_post_ids: Sequence[int] | None = None,
    ) -> dict[str, list[DbkpopPhotoMatch]]:
        """Finds strictly verified solo concept photos for each active member of a comeback."""
        candidate_posts: list[dict[str, Any]] = []

        if pinned_post_ids:
            for pid in pinned_post_ids:
                candidate_posts.append({"id": int(pid), "slug": f"pinned-{pid}", "date": release_date})
        else:
            tag_id = self.find_group_tag_id(group_name)
            if not tag_id:
                return {}
            rel = date.fromisoformat(release_date)
            after_iso = f"{(rel - timedelta(days=75)).isoformat()}T00:00:00"
            before_iso = f"{(rel + timedelta(days=45)).isoformat()}T23:59:59"
            window_posts = self.list_group_posts(
                tag_id, after_iso=after_iso, before_iso=before_iso, per_page=30
            )
            candidate_posts = self._rank_comeback_posts(
                window_posts, comeback_title, album_hint=album_hint
            )
            # If narrow date window missed, broaden to top 50 posts for the group
            if not candidate_posts:
                all_posts = self.list_group_posts(tag_id, per_page=50)
                candidate_posts = self._rank_comeback_posts(
                    all_posts, comeback_title, album_hint=album_hint
                )

        matches_by_member: dict[str, list[DbkpopPhotoMatch]] = {
            m: [] for m in active_members
        }

        for post_stub in candidate_posts[:14]:
            post, urls = self.get_post_images(int(post_stub["id"]))
            if not post or not urls:
                continue

            post_slug = str(post.get("slug", ""))
            post_title = str(post.get("title", {}).get("rendered", post_slug))
            post_date = str(post.get("date", ""))[:10]

            for url in urls:
                filename = url.rsplit("/", 1)[-1]
                stem = filename.rsplit(".", 1)[0]
                toks = _tokens(stem)

                # Reject group/unit/cover/screencap files immediately
                if any(bad in toks for bad in EXCLUDE_FILE_TOKENS):
                    continue

                # Determine which active members appear in this filename
                matched_members = [
                    m for m in active_members if _matches_member(toks, m)
                ]
                # STRICT solo rule: must match EXACTLY 1 member of the group!
                if len(matched_members) != 1:
                    continue

                member = matched_members[0]
                score = 100.0
                if "concept" in toks:
                    score += 20.0
                if "hq" in toks or "hd" in toks or "uhd" in toks:
                    score += 10.0
                if toks and toks[-1] == "1":
                    score += 8.0
                elif toks and toks[-1] == "2":
                    score += 4.0

                matches_by_member[member].append(
                    DbkpopPhotoMatch(
                        url=url,
                        filename=filename,
                        post_id=int(post["id"]),
                        post_slug=post_slug,
                        post_title=post_title,
                        post_date=post_date,
                        score=score,
                    )
                )

            # Stop once every active member has at least 1 strictly verified photo
            if all(len(v) > 0 for v in matches_by_member.values()):
                break

        for m in matches_by_member:
            matches_by_member[m].sort(key=lambda x: x.score, reverse=True)
        return matches_by_member

    def find_eveil_photo(
        self,
        *,
        group_name: str,
        stage_name: str,
        all_group_members: Sequence[str],
        exclude_urls: set[str],
        query_hint: str | None = None,
    ) -> list[DbkpopPhotoMatch]:
        """Finds a distinct solo editorial/pictorial/solo-era HD photo on dbkpop for an Éveil card."""
        tag_id = self.find_group_tag_id(group_name)
        if not tag_id:
            return []

        posts = self.list_group_posts(tag_id, per_page=40)
        stage_toks = _tokens(stage_name)
        hint_toks = _tokens(query_hint) if query_hint else []

        ranked: list[tuple[float, dict[str, Any]]] = []
        for p in posts:
            slug = str(p.get("slug", "")).lower()
            if any(bad in slug for bad in EXCLUDE_POST_SLUG_WORDS):
                continue
            toks = _tokens(slug)
            s = 0.0
            if hint_toks and _contains_token_seq(toks, hint_toks):
                s += 80.0
            if _contains_token_seq(toks, stage_toks):
                s += 60.0
            if any(k in toks for k in ("pictorial", "solo", "concept", "teaser", "poster")):
                s += 25.0
            if s > 0:
                ranked.append((s, p))

        ranked.sort(key=lambda x: x[0], reverse=True)
        found: list[DbkpopPhotoMatch] = []

        for _, stub in ranked[:6]:
            post, urls = self.get_post_images(int(stub["id"]))
            if not post or not urls:
                continue
            post_slug = str(post.get("slug", ""))
            post_title = str(post.get("title", {}).get("rendered", post_slug))
            post_date = str(post.get("date", ""))[:10]

            for url in urls:
                if url in exclude_urls:
                    continue
                filename = url.rsplit("/", 1)[-1]
                toks = _tokens(filename.rsplit(".", 1)[0])
                if any(bad in toks for bad in EXCLUDE_FILE_TOKENS):
                    continue
                matched = [m for m in all_group_members if _matches_member(toks, m)]
                if matched != [stage_name]:
                    continue
                found.append(
                    DbkpopPhotoMatch(
                        url=url,
                        filename=filename,
                        post_id=int(post["id"]),
                        post_slug=post_slug,
                        post_title=post_title,
                        post_date=post_date,
                        score=100.0 + (8.0 if toks and toks[-1] == "1" else 0.0),
                    )
                )
            if len(found) >= 5:
                break

        found.sort(key=lambda x: x.score, reverse=True)
        return found[:5]
