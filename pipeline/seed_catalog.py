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
    "elle-",
    "bazaar",
    "cosmopolitan",
    "marie-claire",
    "w-korea",
    "dazed",
    "esquire",
    "gq-",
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
    "japanese",
    "japan-",
    "jp-",
    "ost-",
    "our-beloved-boa",
)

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


def extract_era_title(post_title: str, group_name: str) -> str:
    """Extracts a clean comeback/era title from a dbkpop post title."""
    cleaned = html.unescape(post_title).strip()
    # Strip leading "All " or "Here are all the "
    cleaned = re.sub(r"^(?:here are all the|all)\s+", "", cleaned, flags=re.IGNORECASE)
    # Strip group name prefix (case-insensitive, allowing punctuation variants)
    g_escaped = re.escape(group_name)
    cleaned = re.sub(rf"^{g_escaped}['’]?s?\s+", "", cleaned, flags=re.IGNORECASE)
    # Also strip common variant spellings
    g_simple = re.sub(r"[^a-zA-Z0-9]+", ".*", group_name.strip())
    cleaned = re.sub(rf"^{g_simple}\s+", "", cleaned, flags=re.IGNORECASE)

    # Cut at Teaser / Concept / Photo / Poster / MV
    cleaned = re.split(
        r"\b(?:teaser|concept|photo|photos|poster|posters|mv|individual|group|special|remix|profile|pictorial)\b",
        cleaned,
        maxsplit=1,
        flags=re.IGNORECASE,
    )[0]
    cleaned = re.sub(r"[\"'“”‘’]+", "", cleaned)
    cleaned = re.sub(r"[\s\-–—:|/]+$", "", cleaned)
    cleaned = re.sub(r"^[\s\-–—:|/]+", "", cleaned)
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
) -> list[dict[str, Any]]:
    """Scans a group's dbkpop posts and picks up to max_eras distinct comebacks where
    solo HD concept photos exist for the active members.
    """
    tag_id = int(group["dbkpop_tag_id"])
    group_name = group["name"]
    all_members: list[str] = list(group["active_members"])
    max_eras = int(group.get("max_eras", 3))
    min_required = (
        len(all_members)
        if len(all_members) <= 5
        else max(4, int(len(all_members) * 0.75))
    )

    posts = client.list_group_posts(tag_id, per_page=60)
    # Filter to likely comeback concept/teaser galleries
    candidates: list[dict[str, Any]] = []
    for p in posts:
        slug = str(p.get("slug", "")).lower()
        if any(bad in slug for bad in NON_COMEBACK_POST_KEYWORDS):
            continue
        if not any(
            good in slug
            for good in ("concept", "teaser", "photo", "poster")
        ):
            continue
        # Skip single-member-only posts if group has 4+ members (wait: keep multi-member posts first)
        matched_in_slug = [m for m in all_members if _matches_member(_tokens(slug), m)]
        if len(matched_in_slug) == 1:
            continue
        candidates.append(p)

    # Prefer posts with concept/teaser photos + newer eras first
    def _post_priority(p: dict[str, Any]) -> tuple[int, str]:
        slug = str(p.get("slug", "")).lower()
        score = 0
        if "concept" in slug:
            score += 3
        if "teaser" in slug:
            score += 2
        if "all" in slug or "individual" in slug:
            score += 2
        return (score, str(p.get("date", "")))

    # Sort primarily by date descending (recent iconic eras first), tie-break by concept score
    candidates.sort(key=lambda p: (str(p.get("date", ""))[:7], _post_priority(p)[0]), reverse=True)

    chosen_eras: list[dict[str, Any]] = []
    seen_era_keys: set[str] = set()

    for stub in candidates[:30]:
        if len(chosen_eras) >= max_eras:
            break

        raw_title = str(stub.get("title", {}).get("rendered", stub.get("slug", "")))
        era_title = extract_era_title(raw_title, group_name)
        era_key = _norm_key(era_title)
        if not era_key or len(era_key) < 2 or era_key in {"members", "member", "group", "new"} or era_key in seen_era_keys:
            continue
        # Prevent near-duplicate era names or multiple versions of the same album
        # (e.g. "the name chapter temptation lullaby" vs "the name chapter temptation farewell")
        era_prefix = " ".join(era_key.split()[:3])
        if any(
            era_key in prev
            or prev in era_key
            or (len(era_key.split()) >= 3 and era_prefix == " ".join(prev.split()[:3]))
            for prev in seen_era_keys
        ):
            continue

        post, urls = client.get_post_images(int(stub["id"]))
        if not post or len(urls) < min_required:
            continue

        # Strictly verify solo member coverage inside this post!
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

        seen_era_keys.add(era_key)
        rel_date = str(post.get("date", "2024-01-01"))[:10]
        # Slight realistic variation per comeback around the group's baseline MV views
        era_index = len(chosen_eras)
        mv_mult = [1.0, 0.85, 1.15][era_index % 3]
        chosen_eras.append(
            {
                "title": era_title,
                "release_date": rel_date,
                "youtube_mv_id": None,
                "lastfm_artist": group_name,
                "lastfm_track": era_title,
                "fallback_mv_views": int(group["default_mv_views"] * mv_mult),
                "fallback_lastfm_listeners": None,
                "dbkpop_post_ids": [int(post["id"])],
                "dbkpop_post_slug": str(post.get("slug", "")),
                "active_members": covered,
            }
        )

    return chosen_eras


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Génère le catalogue V1 complet (catalog_v1.json) depuis Wikidata + dbkpop.com."
    )
    parser.add_argument("--seed", type=Path, default=DEFAULT_SEED_FILE)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT_FILE)
    parser.add_argument("--max-groups", type=int, default=None)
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
        eras = discover_verified_eras_for_group(dbkpop, g)
        if not eras:
            print(f"   [SKIP] Aucune galerie complète trouvée sur dbkpop pour {name}")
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
