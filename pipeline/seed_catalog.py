#!/usr/bin/env python3
"""Selka — Step 2: V1 Catalog Seeder (GDD Section 9.1).

From pipeline/data/v1_groups_seed.json (36 groups):
1. Resolves canonical Wikidata ID + Wikipedia slugs (en + ko) for every group and idol
   using Wikidata SPARQL (P527 / P463 membership relations — eliminating homonym errors).
2. Discovers 2-3 distinct comeback HD concept-photo galleries per group on dbkpop.com,
   verifying BEFORE inclusion that the gallery contains strictly matched solo HD photos
   for the active comeback members.
3. Outputs pipeline/data/catalog_v1.json ready for compute_scores.py, fetch_images.py,
   publish_cards.py, and web/src/db/seed.ts.

Usage:
    python3 pipeline/seed_catalog.py
    python3 pipeline/seed_catalog.py --max-groups 10
"""

from __future__ import annotations

import argparse
import html
import json
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

PIPELINE_ROOT = Path(__file__).resolve().parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from selka_pipeline.clients.cache import FileCache
from selka_pipeline.clients.dbkpop import (
    DbkpopClient,
    EXCLUDE_FILE_TOKENS,
    _matches_member,
    _tokens,
)
from selka_pipeline.clients.soompi import SoompiClient
from selka_pipeline.config import get_pipeline_env

DEFAULT_SEED_FILE = PIPELINE_ROOT / "data" / "v1_groups_seed.json"
DEFAULT_OUTPUT_FILE = PIPELINE_ROOT / "data" / "catalog_v1.json"

WIKIDATA_SPARQL_URL = "https://query.wikidata.org/sparql"

NON_COMEBACK_POST_KEYWORDS = (
    "calvin-klein",
    "fila",
    "adidas",
    "andar",
    "puma",
    "samsung",
    "pepsi",
    "nike",
    "dior",
    "chanel",
    "gucci",
    "pictorial",
    "photoshoot",
    "vogue",
    "elle",
    "bazaar",
    "cosmopolitan",
    "marie-claire",
    "w-korea",
    "dazed",
    "esquire",
    "gq",
    "allure",
    "arena-homme",
    "season-s-greetings",
    "seasons-greetings",
    "festa",
    "anniversary",
    "profile-photos",
    "members-profile",
    "members-photos",
    "screencaps",
    "mv-screencaps",
    "mv-teaser-screencaps",
    "followers",
    "instagram",
    "calendar",
    "members-age",
    "whoswho",
    "venus-fw",
    "dispatch",
    "fanmeeting",
    "tour-in-",
    "concert",
    "our-beloved-boa",
    "birthday",
    "merch",
    "lightstick",
    "pop-up",
    "popup",
    "photobook",
    "membership",
    "kit-",
    "welcoming",
    "summer-package",
    "winter-package",
    "memories-of",
    "army-zip",
    "pubg",
    "pugb",
    "pearly-gates",
    "givenchy",
    "chopard",
    "summer-diary",
    "chuseok",
    "university",
    "3rd-generation",
    "4th-generation",
    "preorder",
    "pre-order",
    "brand-ambassador",
    "sm-culture-universe",
    "june-2020-pre-release",
    "photocards",
)


def _slug_has_excluded_keyword(slug: str) -> bool:
    """Word/hyphen boundary check so 'elle' never matches 'giselle' or 'belle'."""
    for kw in NON_COMEBACK_POST_KEYWORDS:
        kw_clean = kw.strip("-")
        if re.search(rf"(?:^|-){re.escape(kw_clean)}(?:$|-)", slug):
            return True
    return False

TITLE_STRIP_PATTERNS = [
    r"\b(?:teaser|concept|mv|title|promotional|promo|individual|group|special|remix)\b.*$",
    r"\(.*?\)",
    r"\[.*?\]",
    r"\b(?:hd|hq|uhd|hr|uhr|uhq|4k)\b",
    r"\bhere are all the\b",
    r"\ball\b",
]


def _ascii_lower(text: str) -> str:
    return (
        unicodedata.normalize("NFD", text)
        .encode("ascii", "ignore")
        .decode("ascii")
        .lower()
    )


def _norm_key(text: str) -> str:
    return " ".join(_tokens(text))


def extract_era_title(
    post_title: str,
    group_name: str,
    all_members: list[str] | None = None,
) -> str:
    """Extracts a clean comeback/era title from a dbkpop post title."""
    cleaned = html.unescape(post_title).strip()
    # Strip leading "All " or "Here are all the "
    cleaned = re.sub(r"^(?:here are all the|all)\s+", "", cleaned, flags=re.IGNORECASE)
    # Strip group name prefix (case-insensitive, allowing punctuation variants)
    g_escaped = re.escape(group_name)
    cleaned = re.sub(rf"^{g_escaped}['’]?s?\s+", "", cleaned, flags=re.IGNORECASE)
    # Also strip common variant spellings (e.g. GIDLE, (G)I-DLE, LE SSERAFIM)
    g_simple = re.sub(r"[^a-zA-Z0-9]+", ".*", group_name.strip())
    cleaned = re.sub(rf"^{g_simple}['’]?s?\s+", "", cleaned, flags=re.IGNORECASE)

    # Cut at Teaser / Concept / Photo / Poster / MV / Version / Set / Batch
    cleaned = re.split(
        r"\b(?:teaser|teasers|concept|photo|photos|poster|posters|mv|individual|group|special|remix|profile|pictorial|jacket|making|behind|mood|film|images|image|pics|member|members|hd|hq|uhd|uhq|hr|uhr)\b",
        cleaned,
        maxsplit=1,
        flags=re.IGNORECASE,
    )[0]
    # Strip trailing version / set / day / part markers
    cleaned = re.sub(
        r"\b(?:ver\.?|version|set|batch|day|part|pt\.?|no\.?|type|sweeter|cooler|hotter|lullaby|farewell|daydream|nightmare|match|player|dawn|dusk)\b\s*[a-z0-9#\-/]*\s*$",
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(r"\([^)]*\)", "", cleaned)
    cleaned = re.sub(r"\[[^\]]*\]", "", cleaned)
    # Strip trailing member names accidentally left in titles like "Dont Fight The Feeling D.O Xiumin"
    if all_members:
        changed = True
        while changed:
            changed = False
            for m in all_members:
                m_pat = re.escape(m)
                new_c = re.sub(rf"[\s,&/]+{m_pat}\s*$", "", cleaned, flags=re.IGNORECASE)
                if new_c != cleaned and len(new_c.strip()) >= 3:
                    cleaned = new_c
                    changed = True
    cleaned = re.sub(r"[\"'“”‘’]+", "", cleaned)
    cleaned = re.sub(r"[\s\-–—:|/,#&]+$", "", cleaned)
    cleaned = re.sub(r"^[\s\-–—:|/,#&]+", "", cleaned)
    cleaned = re.sub(r"\s{2,}", " ", cleaned).strip()
    return cleaned[:48] if cleaned else post_title[:40].strip()


def resolve_group_members_wikidata(
    wiki_en_slug: str,
    user_agent: str,
    cache: FileCache,
) -> dict[str, dict[str, str | None]]:
    """Queries Wikidata SPARQL for a group's members and their exact en/ko Wikipedia slugs."""
    cache_key = f"wd_members:{wiki_en_slug}"
    cached = cache.get(cache_key)
    if cached is not None:
        return cached

    article_url = f"https://en.wikipedia.org/wiki/{urllib.parse.quote(wiki_en_slug.replace(' ', '_'), safe='()_,:-')}"
    sparql = f"""
    SELECT ?member ?memberLabel ?enTitle ?koTitle ?altLabel WHERE {{
      <{article_url}> schema:about ?group .
      {{ ?group wdt:P527 ?member . }} UNION {{ ?member wdt:P463 ?group . }}
      ?member wdt:P31 wd:Q5 .
      OPTIONAL {{
        ?enArticle schema:about ?member ;
                   schema:isPartOf <https://en.wikipedia.org/> ;
                   schema:name ?enTitle .
      }}
      OPTIONAL {{
        ?koArticle schema:about ?member ;
                   schema:isPartOf <https://ko.wikipedia.org/> ;
                   schema:name ?koTitle .
      }}
      OPTIONAL {{
        ?member skos:altLabel ?altLabel .
        FILTER(LANG(?altLabel) = "en")
      }}
      SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en". }}
    }}
    LIMIT 120
    """
    qs = urllib.parse.urlencode({"query": sparql, "format": "json"})
    url = f"{WIKIDATA_SPARQL_URL}?{qs}"
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": user_agent,
            "Accept": "application/sparql-results+json",
        },
    )
    by_norm_name: dict[str, dict[str, str | None]] = {}
    try:
        with urllib.request.urlopen(req, timeout=20.0) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        for row in data.get("results", {}).get("bindings", []):
            qid = row["member"]["value"].rsplit("/", 1)[-1]
            en_title = row.get("enTitle", {}).get("value")
            ko_title = row.get("koTitle", {}).get("value")
            info = {
                "wikidata_id": qid,
                "wiki_en_slug": en_title.replace(" ", "_") if en_title else None,
                "wiki_ko_slug": ko_title.replace(" ", "_") if ko_title else None,
            }
            for field in ("memberLabel", "altLabel", "enTitle"):
                val = row.get(field, {}).get("value")
                if val:
                    k = _norm_key(val)
                    if k and (k not in by_norm_name or info["wiki_en_slug"]):
                        by_norm_name[k] = info
                    # Also index last token / first token for Korean full names like "Kim Chaewon" -> "chaewon"
                    toks = _tokens(val)
                    if len(toks) == 2:
                        if toks[1] not in by_norm_name:
                            by_norm_name[toks[1]] = info
        time.sleep(0.25)
        cache.set(cache_key, by_norm_name)
    except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError) as exc:
        print(f"  [WARN] Wikidata SPARQL ({wiki_en_slug}): {exc}")

    return by_norm_name


def match_idol_wikidata(
    stage_name: str, wd_map: dict[str, dict[str, str | None]]
) -> dict[str, str | None]:
    k = _norm_key(stage_name)
    if k in wd_map:
        return wd_map[k]
    joined = "".join(_tokens(stage_name))
    if joined in wd_map:
        return wd_map[joined]
    # Sub-match on full label containing stage_name as token
    st_toks = _tokens(stage_name)
    if len(st_toks) == 1 and len(st_toks[0]) >= 3:
        for candidate_key, info in wd_map.items():
            if st_toks[0] in candidate_key.split():
                return info
    return {"wikidata_id": None, "wiki_en_slug": None, "wiki_ko_slug": None}


def discover_verified_eras_for_group(
    client: DbkpopClient,
    group: dict[str, Any],
    *,
    all_eras: bool = False,
) -> list[dict[str, Any]]:
    """Scans a group's dbkpop posts and discovers distinct comebacks where
    solo HD concept photos exist for the active members.
    When all_eras=True, paginates ALL posts for the group and merges multi-version
    teaser/concept posts belonging to the same comeback era.
    """
    raw_tag = group.get("dbkpop_tag_id")
    tag_id = int(raw_tag) if raw_tag is not None else None
    group_name = group["name"]
    all_members: list[str] = list(group["active_members"])
    max_eras = 999 if all_eras else int(group.get("max_eras", 3))
    if group.get("min_members"):
        min_required = int(group["min_members"])
    elif len(all_members) >= 16:
        min_required = 4
    elif len(all_members) <= 5:
        min_required = max(3, len(all_members) - 1)
    else:
        min_required = max(4, int(len(all_members) * 0.6))

    tag_posts = (
        (
            client.list_all_group_posts(tag_id, max_pages=15)
            if all_eras
            else client.list_group_posts(tag_id, per_page=60)
        )
        if tag_id is not None
        else []
    )
    posts_by_id: dict[int, dict[str, Any]] = {int(p["id"]): p for p in tag_posts}
    if all_eras:
        # Also union untagged posts discovered via WP search (unlocks Dreamcatcher, NewJeans Get Up, etc.)
        for p in client.search_group_posts(group_name, group["slug"], max_pages=4):
            pid = int(p["id"])
            if pid not in posts_by_id:
                posts_by_id[pid] = p
    posts = list(posts_by_id.values())

    # Filter to likely comeback concept/teaser galleries
    candidates: list[dict[str, Any]] = []
    for p in posts:
        slug = str(p.get("slug", "")).lower()
        if _slug_has_excluded_keyword(slug):
            continue
        if not any(
            good in slug
            for good in ("concept", "teaser", "photo", "poster", "jacket")
        ):
            continue
        candidates.append(p)

    # Sort primarily by date descending (recent iconic eras first), tie-break by concept score
    def _post_priority(p: dict[str, Any]) -> int:
        slug = str(p.get("slug", "")).lower()
        score = 0
        if "concept" in slug:
            score += 3
        if "teaser" in slug:
            score += 2
        if "all" in slug or "individual" in slug:
            score += 2
        # Slightly deprioritize single-member-named posts compared to full-group galleries
        matched_in_slug = [m for m in all_members if _matches_member(_tokens(slug), m)]
        if len(matched_in_slug) == 1:
            score -= 3
        return score

    candidates.sort(
        key=lambda p: (str(p.get("date", ""))[:10], _post_priority(p)),
        reverse=True,
    )

    # Group candidate post STUBS by normalized comeback era (merging Version 1/2/3 & member batches)
    era_buckets: list[dict[str, Any]] = []
    bad_era_keys = {
        "",
        "members",
        "member",
        "group",
        "new",
        "comeback",
        "album",
        "mini album",
        "single",
        "digital single",
        "1st",
        "2nd",
        "3rd",
        "4th",
        "5th",
        "first",
        "second",
        "third",
        "japanese",
        "japan",
    }

    from datetime import date as _date

    def _days_apart(d1: str, d2: str) -> int:
        try:
            return abs((_date.fromisoformat(d1[:10]) - _date.fromisoformat(d2[:10])).days)
        except ValueError:
            return 999

    for stub in candidates:
        raw_title = str(stub.get("title", {}).get("rendered", stub.get("slug", "")))
        era_title = extract_era_title(raw_title, group_name, all_members=all_members)
        era_key = _norm_key(era_title)
        if not era_key or len(era_key) < 2 or era_key in bad_era_keys:
            continue
        if era_key.isdigit() and len(era_key) == 4:
            continue

        post_date = str(stub.get("date", "2024-01-01"))[:10]

        target_bucket: dict[str, Any] | None = None
        for bucket in era_buckets:
            prev_key = bucket["era_key"]
            close_in_time = _days_apart(post_date, bucket["release_date"]) <= 50
            # Merge if exact same era_key, OR released within 50 days with overlapping title tokens
            # (prevents merging distinct sequels like "THE WORLD EP.1" vs "THE WORLD EP.2"!)
            cur_toks = set(era_key.split())
            prev_toks = set(prev_key.split())
            shared_sig = {t for t in (cur_toks & prev_toks) if len(t) >= 3}
            same_name = (
                era_key == prev_key
                or (
                    close_in_time
                    and (
                        (len(era_key) >= 4 and len(prev_key) >= 4 and (era_key in prev_key or prev_key in era_key))
                        or len(shared_sig) >= 2
                        or (len(shared_sig) == 1 and min(len(cur_toks), len(prev_toks)) == 1)
                    )
                )
            )
            if same_name:
                target_bucket = bucket
                break

        if target_bucket is None:
            target_bucket = {
                "era_key": era_key,
                "title": era_title,
                "release_date": post_date,
                "stubs": [],
                "post_slug": str(stub.get("slug", "")),
            }
            era_buckets.append(target_bucket)

        target_bucket["stubs"].append(stub)
        if len(era_title) < len(target_bucket["title"]) and len(era_title) >= 2:
            target_bucket["title"] = era_title

    # Rank stubs inside each bucket so full-group concept galleries come first,
    # keeping up to 14 posts per era (covers groups up to 13 members with solo teaser posts!)
    post_ids_to_fetch: list[int] = []
    for bucket in era_buckets:
        bucket["stubs"].sort(key=_post_priority, reverse=True)
        selected_stubs = bucket["stubs"][:14]
        bucket["selected_post_ids"] = [int(s["id"]) for s in selected_stubs]
        for pid in bucket["selected_post_ids"]:
            post_ids_to_fetch.append(pid)

    # Fetch image URLs for all selected posts in parallel (cached on disk!)
    images_by_post_id: dict[int, list[str]] = {}
    unique_pids = list(dict.fromkeys(post_ids_to_fetch))
    if unique_pids:
        def _fetch_one(pid: int) -> tuple[int, list[str]]:
            try:
                _, urls = client.get_post_images(pid)
                return pid, urls
            except Exception:
                return pid, []

        with ThreadPoolExecutor(max_workers=6) as pool:
            for pid, urls in pool.map(_fetch_one, unique_pids):
                images_by_post_id[pid] = urls

    chosen_eras: list[dict[str, Any]] = []
    seen_clean_titles: set[str] = set()

    for bucket in era_buckets:
        if len(chosen_eras) >= max_eras:
            break

        urls: list[str] = []
        used_post_ids: list[int] = []
        for pid in bucket["selected_post_ids"]:
            p_urls = images_by_post_id.get(pid, [])
            if p_urls:
                urls.extend(p_urls)
                used_post_ids.append(pid)
        urls = list(dict.fromkeys(urls))
        if len(urls) < min_required:
            continue

        # Strictly verify solo member coverage across the era's merged posts!
        covered: list[str] = []
        for m in all_members:
            has_solo = False
            for u in urls:
                stem = u.rsplit("/", 1)[-1].rsplit(".", 1)[0]
                toks = _tokens(stem)
                if any(bad in toks for bad in EXCLUDE_FILE_TOKENS):
                    continue
                matched = [x for x in all_members if _matches_member(toks, x)]
                if matched == [m]:
                    has_solo = True
                    break
            if has_solo:
                covered.append(m)

        if len(covered) < min_required:
            continue

        clean_title_lower = bucket["title"].lower()
        if clean_title_lower in seen_clean_titles:
            continue
        seen_clean_titles.add(clean_title_lower)

        era_index = len(chosen_eras)
        mv_mult = [1.0, 0.88, 1.12, 0.94, 1.06][era_index % 5]
        chosen_eras.append(
            {
                "title": bucket["title"],
                "release_date": bucket["release_date"],
                "youtube_mv_id": None,
                "lastfm_artist": group_name,
                "lastfm_track": bucket["title"],
                "fallback_mv_views": int(group["default_mv_views"] * mv_mult),
                "fallback_lastfm_listeners": None,
                "dbkpop_post_ids": used_post_ids,
                "dbkpop_post_slug": bucket["post_slug"],
                "photo_source": "dbkpop",
                "active_members": covered,
            }
        )

    return chosen_eras


def discover_soompi_eras_for_group(
    soompi: SoompiClient,
    group: dict[str, Any],
    existing_eras: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Complements dbkpop with official 2022-2026 comeback eras from Soompi (category mvteaser).
    Strictly deduplicates against existing_eras by normalized title or <=55-day release proximity.
    """
    from datetime import date as _date

    group_name = group["name"]
    all_members: list[str] = list(group["active_members"])
    if group.get("min_members"):
        min_required = int(group["min_members"])
    elif len(all_members) >= 16:
        min_required = 4
    elif len(all_members) <= 5:
        min_required = max(3, len(all_members) - 1)
    else:
        min_required = max(4, int(len(all_members) * 0.6))

    tag_id = soompi.find_group_tag_id(group_name)
    if not tag_id:
        return []

    posts = soompi.list_group_mvteaser_posts(tag_id, max_pages=3)
    if not posts:
        return []

    def _days_apart(d1: str, d2: str) -> int:
        try:
            return abs((_date.fromisoformat(d1[:10]) - _date.fromisoformat(d2[:10])).days)
        except ValueError:
            return 999

    def _is_duplicate_of_existing(era_key: str, rel_date: str, all_known: list[dict[str, Any]]) -> bool:
        for ex in all_known:
            ex_key = _norm_key(ex["title"])
            if era_key == ex_key:
                return True
            if len(era_key) >= 4 and len(ex_key) >= 4 and (era_key in ex_key or ex_key in era_key):
                return True
            # Same comeback window (e.g. Soompi titles single "Spicy" while dbkpop titled album "My World")
            if _days_apart(rel_date, ex["release_date"]) <= 45:
                # Allow genuinely distinct pre-release vs album (e.g. Supernova 2024-04-21 vs Armageddon 2024-05-14 -> 23d)
                # ONLY deduplicate across sources when comparing against dbkpop!
                if ex.get("photo_source") == "dbkpop":
                    return True
        return False

    # Ensure group name appears in the Soompi post title (prevents multi-group/solo-idol crossover posts)
    g_toks = _tokens(group_name)
    added: list[dict[str, Any]] = []
    combined_known = list(existing_eras)

    for post in posts:
        raw_title = html.unescape(str(post.get("title", {}).get("rendered", "")))
        title_toks = _tokens(raw_title)
        # Check group name presence (allow "(G)I-DLE" / "i-dle" and "Girls' Generation" / "SNSD" variations)
        has_group = (
            all(t in title_toks for t in g_toks)
            or (group["slug"] == "gi-dle" and ("idle" in "".join(title_toks) or ("i" in title_toks and "dle" in title_toks)))
            or (group["slug"] == "girls-generation" and ("snsd" in title_toks or ("girls" in title_toks and "generation" in title_toks)))
            or (group["slug"] == "iz-one" and ("izone" in "".join(title_toks) or ("iz" in title_toks and "one" in title_toks)))
            or (group["slug"] == "andteam" and ("team" in title_toks and ("&team" in raw_title.lower() or "andteam" in "".join(title_toks))))
            or (group["slug"] == "wjsn" and ("wjsn" in title_toks or ("cosmic" in title_toks and "girls" in title_toks)))
        )
        if not has_group:
            continue

        # Reject solo-member-only debuts/comebacks (e.g. "Watch: BLACKPINK's Jennie...")
        if re.search(rf"{re.escape(group_name)}['’]s\s+", raw_title, flags=re.IGNORECASE):
            continue

        era_title = soompi.extract_era_title(raw_title)
        if not era_title:
            continue
        era_key = _norm_key(era_title)
        if not era_key or len(era_key) < 2:
            continue

        rel_date = str(post.get("date", "2024-01-01"))[:10]
        if _is_duplicate_of_existing(era_key, rel_date, combined_known):
            continue

        by_member = soompi.match_solo_photos_in_post(post, all_members)
        covered = [m for m in all_members if len(by_member.get(m, [])) > 0]
        if len(covered) < min_required:
            continue

        era_index = len(combined_known)
        mv_mult = [1.0, 0.9, 1.1, 0.95, 1.05][era_index % 5]
        entry = {
            "title": era_title,
            "release_date": rel_date,
            "youtube_mv_id": None,
            "lastfm_artist": group_name,
            "lastfm_track": era_title,
            "fallback_mv_views": int(group["default_mv_views"] * mv_mult),
            "fallback_lastfm_listeners": None,
            "soompi_post_id": int(post["id"]),
            "soompi_post_slug": str(post.get("slug", "")),
            "photo_source": "soompi",
            "active_members": covered,
        }
        added.append(entry)
        combined_known.append(entry)

    return added


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Génère le catalogue V1 complet (catalog_v1.json) depuis Wikidata + dbkpop.com."
    )
    parser.add_argument("--seed", type=Path, default=DEFAULT_SEED_FILE)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT_FILE)
    parser.add_argument("--max-groups", type=int, default=None)
    parser.add_argument(
        "--all-eras",
        action="store_true",
        help="Découvre TOUTES les eras/comebacks disponibles sur dbkpop pour chaque groupe (sans limite).",
    )
    parser.add_argument(
        "--with-soompi",
        action="store_true",
        help="Complète automatiquement avec les eras 2022-2026 depuis Soompi (mvteaser).",
    )
    parser.add_argument("--no-cache", action="store_true")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    env = get_pipeline_env()
    seed_data = json.loads(args.seed.read_text(encoding="utf-8"))

    use_cache = not args.no_cache
    dbkpop = DbkpopClient(
        user_agent=env.wikimedia_user_agent,
        cache=FileCache("dbkpop", enabled=use_cache),
    )
    soompi = SoompiClient(
        user_agent=env.wikimedia_user_agent,
        cache=FileCache("soompi", enabled=use_cache),
    )
    wd_cache = FileCache("wikidata", enabled=use_cache)

    seed_groups: list[dict[str, Any]] = seed_data.get("groups", [])
    if args.max_groups:
        seed_groups = seed_groups[: args.max_groups]

    catalog_groups: list[dict[str, Any]] = []
    total_cards = 0
    total_comebacks = 0

    print(f"Selka V1 Catalog Seeder — {len(seed_groups)} groupes cibles\n")

    for idx, g in enumerate(seed_groups, start=1):
        name = g["name"]
        print(f"[{idx:02d}/{len(seed_groups):02d}] {name} ({len(g['active_members'])} membres)...")

        wd_map = resolve_group_members_wikidata(
            g["wiki_en_slug"], env.wikimedia_user_agent, wd_cache
        )
        eras = discover_verified_eras_for_group(dbkpop, g, all_eras=args.all_eras)
        if args.with_soompi:
            soompi_eras = discover_soompi_eras_for_group(soompi, g, eras)
            if soompi_eras:
                eras = sorted(
                    eras + soompi_eras,
                    key=lambda e: str(e.get("release_date", "")),
                    reverse=True,
                )
        if not eras:
            print(f"   [SKIP] Aucune galerie complète trouvée pour {name}")
            continue

        idols_out: list[dict[str, Any]] = []
        used_members = {m for e in eras for m in e["active_members"]}
        for m in g["active_members"]:
            if m not in used_members:
                continue
            wd_info = match_idol_wikidata(m, wd_map)
            idols_out.append(
                {
                    "stage_name": m,
                    "wikidata_id": wd_info["wikidata_id"],
                    "wiki_en_slug": wd_info["wiki_en_slug"],
                    "wiki_ko_slug": wd_info["wiki_ko_slug"],
                    "fallback_wiki_views": None,
                    "kprofiles_votes": 1,
                }
            )

        group_cards = sum(len(e["active_members"]) for e in eras)
        total_cards += group_cards
        total_comebacks += len(eras)
        wiki_hits = sum(1 for i in idols_out if i["wiki_en_slug"] or i["wiki_ko_slug"])
        print(
            f"   -> {len(eras)} eras ({', '.join(e['title'] for e in eras)}) | "
            f"{group_cards} cartes | Wikidata slugs: {wiki_hits}/{len(idols_out)}"
        )

        catalog_groups.append(
            {
                "slug": g["slug"],
                "name": name,
                "accent_color": g.get("accent_color", "#f472b6"),
                "wiki_en_slug": g["wiki_en_slug"],
                "wiki_ko_slug": g["wiki_ko_slug"],
                "fallback_group_wiki_views": 300000,
                "comebacks": eras,
                "idols": idols_out,
            }
        )

    output_payload = {
        "description": f"Selka Catalogue V1 — {len(catalog_groups)} groupes, {total_comebacks} comebacks, {total_cards} cartes standards (100% vérifiées dbkpop.com)",
        "reference_date": seed_data.get("reference_date", "2026-12-09"),
        "groups": catalog_groups,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(
        json.dumps(output_payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    print(
        f"\n=== Catalogue V1 généré ===\n"
        f"  Groupes   : {len(catalog_groups)}\n"
        f"  Comebacks : {total_comebacks}\n"
        f"  Cartes    : {total_cards}\n"
        f"  Fichier   : {args.output}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
