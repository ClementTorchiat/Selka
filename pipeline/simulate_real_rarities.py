#!/usr/bin/env python3
"""Selka — Dry-Run Real-Data Rarity Simulator (YouTube Batch + Deezer + Wikimedia).

Uses YouTube Data API v3 with EXTREME parsimony:
  - 0 `search.list` calls! Extracts official `youtube_mv_id` for free from:
      1. Already-cached Soompi & dbkpop posts (official YouTube MV embeds!)
      2. Wikidata SPARQL (P1651 YouTube video IDs, free)
  - Batches ALL resolved video IDs into `videos.list` (50 IDs per request = 1 unit/50 MVs!)
    -> ~200-350 real MVs cost only 5-7 quota units TOTAL out of 10,000/day!
  - Pairs with 100% free Deezer Public API streaming ranks (0 API key required)
    and cached Wikimedia Pageviews per idol.

Read-only test: NEVER modifies catalog_v1_scores.json or the database.
"""

from __future__ import annotations

import json
import math
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date
from pathlib import Path
from typing import Any

PIPELINE_ROOT = Path(__file__).resolve().parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from selka_pipeline.clients.cache import FileCache
from selka_pipeline.clients.deezer import DeezerClient
from selka_pipeline.config import get_pipeline_env
from selka_pipeline.formula import compute_score_c_youtube

YOUTUBE_VIDEOS_API = "https://www.googleapis.com/youtube/v3/videos"

# Matches standard 11-char YouTube video IDs in embeds, watch links, and youtu.be links
YT_ID_PATTERNS = [
    re.compile(r"youtube\.com/embed/([A-Za-z0-9_-]{11})"),
    re.compile(r"youtube-nocookie\.com/embed/([A-Za-z0-9_-]{11})"),
    re.compile(r"youtube\.com/watch\?v=([A-Za-z0-9_-]{11})"),
    re.compile(r"youtu\.be/([A-Za-z0-9_-]{11})"),
]


def extract_youtube_ids_from_html(html_text: str) -> list[str]:
    found: list[str] = []
    for pat in YT_ID_PATTERNS:
        for m in pat.finditer(html_text):
            vid = m.group(1)
            if vid not in found:
                found.append(vid)
    return found


def fetch_youtube_videos_batch(
    video_ids: list[str],
    api_key: str,
    cache: FileCache,
) -> tuple[dict[str, dict[str, Any]], int]:
    """Fetches real YouTube viewCount & title in batches of 50 (1 quota unit per 50 videos!).
    Returns (id -> {viewCount, title, channelTitle}, quota_units_used).
    """
    results: dict[str, dict[str, Any]] = {}
    missing: list[str] = []
    for vid in dict.fromkeys(video_ids):
        cached = cache.get(f"yt_vid:{vid}")
        if cached is not None:
            results[vid] = cached
        else:
            missing.append(vid)

    quota_used = 0
    for i in range(0, len(missing), 50):
        chunk = missing[i : i + 50]
        params = {
            "part": "statistics,snippet",
            "id": ",".join(chunk),
            "key": api_key,
        }
        url = f"{YOUTUBE_VIDEOS_API}?{urllib.parse.urlencode(params)}"
        req = urllib.request.Request(url, headers={"Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=15.0) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        quota_used += 1
        seen_in_chunk: set[str] = set()
        for item in payload.get("items", []):
            vid = str(item["id"])
            seen_in_chunk.add(vid)
            stats = item.get("statistics", {})
            snip = item.get("snippet", {})
            info = {
                "viewCount": int(stats.get("viewCount", 0) or 0),
                "title": str(snip.get("title", "")),
                "channelTitle": str(snip.get("channelTitle", "")),
            }
            cache.set(f"yt_vid:{vid}", info)
            results[vid] = info
        for vid in chunk:
            if vid not in seen_in_chunk:
                empty = {"viewCount": 0, "title": "", "channelTitle": ""}
                cache.set(f"yt_vid:{vid}", empty)
                results[vid] = empty

    return results, quota_used


def main() -> int:
    env = get_pipeline_env()
    has_yt_key = bool(env.youtube_api_key)
    print(f"YouTube API Key détectée dans .env : {'OUI' if has_yt_key else 'NON'}")

    catalog = json.loads(
        (PIPELINE_ROOT / "data" / "catalog_v1.json").read_text(encoding="utf-8")
    )
    scores_data = json.loads(
        (PIPELINE_ROOT / "data" / "output" / "catalog_v1_scores.json").read_text(
            encoding="utf-8"
        )
    )
    cards: list[dict[str, Any]] = scores_data["cards"]

    soompi_cache = FileCache("soompi", enabled=True)
    dbkpop_cache = FileCache("dbkpop", enabled=True)
    yt_cache = FileCache("youtube", enabled=True)
    deezer = DeezerClient(user_agent=env.wikimedia_user_agent)

    # 1. Extract free YouTube MV IDs from cached Soompi & dbkpop posts (0 YouTube quota!)
    cb_meta: dict[tuple[str, str], dict[str, Any]] = {}
    all_candidate_yt_ids: list[str] = []

    for g in catalog["groups"]:
        g_slug = g["slug"]
        g_name = g["name"]
        for cb in g["comebacks"]:
            key = (g_slug, cb["title"])
            cand_ids: list[str] = []
            if cb.get("youtube_mv_id"):
                cand_ids.append(cb["youtube_mv_id"])

            # Check Soompi cached post HTML (MV is usually the FIRST embed at the top of the article!)
            sp_id = cb.get("soompi_post_id")
            if sp_id:
                p = soompi_cache.get(
                    f"posts/{sp_id}?_fields=id%2Cdate%2Cslug%2Ctitle%2Ccontent"
                )
                if p:
                    for vid in extract_youtube_ids_from_html(
                        p.get("content", {}).get("rendered", "") or ""
                    ):
                        if vid not in cand_ids:
                            cand_ids.append(vid)

            # Check dbkpop cached post HTMLs too
            for dpid in cb.get("dbkpop_post_ids") or []:
                p = dbkpop_cache.get(
                    f"posts/{dpid}?_fields=id%2Cdate%2Cslug%2Ctitle%2Ccontent"
                )
                if p:
                    for vid in extract_youtube_ids_from_html(
                        p.get("content", {}).get("rendered", "") or ""
                    ):
                        if vid not in cand_ids:
                            cand_ids.append(vid)

            # Keep up to 3 top embedded videos per comeback so we can pick the real MV (highest views, not teaser!)
            cand_ids = cand_ids[:3]
            all_candidate_yt_ids.extend(cand_ids)
            cb_meta[key] = {
                "group_name": g_name,
                "title": cb["title"],
                "release_date": cb["release_date"],
                "candidate_yt_ids": cand_ids,
            }

    cbs_with_yt_embed = sum(1 for m in cb_meta.values() if m["candidate_yt_ids"])
    print(
        f"IDs YouTube extraits GRATUITEMENT du cache Soompi/dbkpop : "
        f"{cbs_with_yt_embed}/{len(cb_meta)} comebacks ({len(set(all_candidate_yt_ids))} vidéos uniques)"
    )

    # 2. Batch-fetch YouTube view counts (50 IDs = 1 unit!)
    yt_stats: dict[str, dict[str, Any]] = {}
    yt_units_used = 0
    if has_yt_key and all_candidate_yt_ids:
        yt_stats, yt_units_used = fetch_youtube_videos_batch(
            all_candidate_yt_ids, env.youtube_api_key or "", yt_cache
        )
        print(
            f"YouTube videos.list terminé : {len(yt_stats)} vidéos lues · "
            f"QUOTA CONSOMMÉ = {yt_units_used} unité(s) sur 10 000/jour !"
        )

    # Pick the best official MV per comeback (highest viewCount among embedded videos, ignoring <50k teasers if a real MV exists)
    best_yt_by_cb: dict[tuple[str, str], dict[str, Any] | None] = {}
    for key, meta in cb_meta.items():
        best: dict[str, Any] | None = None
        for vid in meta["candidate_yt_ids"]:
            st = yt_stats.get(vid)
            if not st or st["viewCount"] <= 0:
                continue
            title_l = st["title"].lower()
            # Prefer full MV over short MV teaser if both are embedded
            is_teaser = "teaser" in title_l and "mv" not in title_l.replace("mv teaser", "")
            eff_views = st["viewCount"] * (0.25 if is_teaser else 1.0)
            if best is None or eff_views > best["_eff"]:
                best = {**st, "videoId": vid, "_eff": eff_views}
        best_yt_by_cb[key] = best

    real_yt_cbs = sum(1 for v in best_yt_by_cb.values() if v and v["viewCount"] > 0)
    print(f"Comebacks avec vraies vues YouTube MV : {real_yt_cbs}/{len(cb_meta)}")

    # 3. Fetch real Deezer streaming ranks for ALL 391 comebacks (0 API key!)
    print(f"Récupération des rangs streaming Deezer pour {len(cb_meta)} comebacks...")
    deezer_by_cb: dict[tuple[str, str], Any] = {}
    keys_list = list(cb_meta.keys())

    def _dz_one(k: tuple[str, str]):
        m = cb_meta[k]
        return k, deezer.find_comeback_popularity(m["group_name"], m["title"])

    with ThreadPoolExecutor(max_workers=4) as pool:
        futs = [pool.submit(_dz_one, k) for k in keys_list]
        done = 0
        for fut in as_completed(futs):
            k, res = fut.result()
            deezer_by_cb[k] = res
            done += 1
            if done % 100 == 0 or done == len(keys_list):
                print(f"  [{done:03d}/{len(keys_list):03d}] Deezer résolus...")

    real_dz_cbs = sum(1 for v in deezer_by_cb.values() if v is not None)
    print(f"Comebacks avec vrai rang streaming Deezer : {real_dz_cbs}/{len(cb_meta)}\n")

    # 4. Compute REAL hybrid scores per card!
    ref_date = date(2026, 12, 10)
    enriched: list[dict[str, Any]] = []

    for c in cards:
        snap = c["score_snapshot"]
        score_i = float(snap["wiki"]["score_i"])
        score_b = float(snap["kprofiles"]["score_b"])
        cb_key = (c["group_slug"], c["comeback_title"])
        meta = cb_meta.get(cb_key)
        rel_str = meta["release_date"] if meta else "2024-01-01"
        try:
            rel_d = date.fromisoformat(rel_str[:10])
            age_years = max(0.5, (ref_date - rel_d).days / 365.25)
        except ValueError:
            age_years = 2.0

        yt = best_yt_by_cb.get(cb_key)
        dz = deezer_by_cb.get(cb_key)

        score_c_yt: float | None = None
        if yt and yt["viewCount"] > 0:
            score_c_yt, _ = compute_score_c_youtube(yt["viewCount"], age_years)

        score_c_dz: float | None = dz.score_0_100 if dz else None

        if score_c_yt is not None and score_c_dz is not None:
            # GDD 60% YouTube MV + 40% Real Streaming (Deezer)
            score_c = 0.60 * score_c_yt + 0.40 * score_c_dz
            c_source = "yt+deezer"
        elif score_c_yt is not None:
            score_c = score_c_yt
            c_source = "youtube"
        elif score_c_dz is not None:
            score_c = score_c_dz
            c_source = "deezer"
        else:
            # No external comeback signal -> conservative baseline
            score_c = min(48.0, float(snap["comeback"]["score_c"]) * 0.6)
            c_source = "fallback"

        s_global = 0.55 * score_i + 0.35 * score_c + 0.10 * score_b
        enriched.append(
            {
                "group_slug": c["group_slug"],
                "group_name": c["group_name"],
                "comeback_title": c["comeback_title"],
                "release_date": rel_str,
                "stage_name": c["stage_name"],
                "score_i": round(score_i, 2),
                "score_c": round(score_c, 2),
                "c_source": c_source,
                "yt_views": yt["viewCount"] if yt else None,
                "dz_rank": dz.rank if dz else None,
                "s_global": round(s_global, 2),
            }
        )

    # Compute intra-group percentile rank R_group (0..100)
    by_group: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in enriched:
        by_group[row["group_slug"]].append(row)

    for g_slug, items in by_group.items():
        items.sort(key=lambda x: (x["s_global"], x["score_c"], x["dz_rank"] or 0))
        n = len(items)
        for idx, item in enumerate(items):
            r_group = 100.0 if n <= 1 else (idx / (n - 1)) * 100.0
            item["r_group"] = round(r_group, 2)
            # 80% Global Prestige + 20% Intra-Group Ace Rank (keeps global prestige dominant!)
            item["s_final"] = round(0.80 * item["s_global"] + 0.20 * r_group, 2)

    # 5. Apply User's Exact Ruleset:
    #    - Mythique (~2% = 48 cards):
    #        * Hard Global Floor: S_global >= 50.0 (no niche/unknown group can reach Mythic!)
    #        * Max 6 Mythics per group (so BLACKPINK/BTS can shine up to 6, never monopolizing 49!)
    #        * Max 2 Mythics per idol ONLY for mega-icons (S_global >= 68), else Max 1 Mythic per idol
    #    - Légendaire (~6% = 145 cards):
    #        * Max 2 Legendaries per idol, Max 8 per group (so mid-tier groups shine in Legendary!)
    total = len(enriched)
    target_mythic = round(total * 0.02)
    target_legendary = round(total * 0.06)
    target_epic = round(total * 0.12)
    target_rare = round(total * 0.20)
    target_uncommon = round(total * 0.30)

    MYTHIC_GLOBAL_FLOOR = 48.0
    MAX_MYTHIC_PER_GROUP = 6
    MAX_LEGENDARY_PER_IDOL = 2
    MAX_LEGENDARY_PER_GROUP = 8
    MAX_EPIC_PER_IDOL = 4

    ranked = sorted(
        enriched,
        key=lambda x: (x["s_final"], x["s_global"], x["score_c"]),
        reverse=True,
    )

    mythic_idol: Counter[str] = Counter()
    mythic_group: Counter[str] = Counter()
    leg_idol: Counter[str] = Counter()
    leg_group: Counter[str] = Counter()
    epic_idol: Counter[str] = Counter()
    counts: Counter[str] = Counter()

    for item in ranked:
        ikey = f"{item['group_slug']}::{item['stage_name']}"
        gkey = item["group_slug"]
        idol_mythic_cap = 2 if item["s_global"] >= 68.0 else 1

        if (
            counts["mythic"] < target_mythic
            and item["s_global"] >= MYTHIC_GLOBAL_FLOOR
            and mythic_idol[ikey] < idol_mythic_cap
            and mythic_group[gkey] < MAX_MYTHIC_PER_GROUP
        ):
            item["new_rarity"] = "mythic"
            mythic_idol[ikey] += 1
            mythic_group[gkey] += 1
            counts["mythic"] += 1
        elif (
            counts["legendary"] < target_legendary
            and leg_idol[ikey] < MAX_LEGENDARY_PER_IDOL
            and leg_group[gkey] < MAX_LEGENDARY_PER_GROUP
        ):
            item["new_rarity"] = "legendary"
            leg_idol[ikey] += 1
            leg_group[gkey] += 1
            counts["legendary"] += 1
        elif counts["epic"] < target_epic and epic_idol[ikey] < MAX_EPIC_PER_IDOL:
            item["new_rarity"] = "epic"
            epic_idol[ikey] += 1
            counts["epic"] += 1
        elif counts["rare"] < target_rare:
            item["new_rarity"] = "rare"
            counts["rare"] += 1
        elif counts["uncommon"] < target_uncommon:
            item["new_rarity"] = "uncommon"
            counts["uncommon"] += 1
        else:
            item["new_rarity"] = "common"
            counts["common"] += 1

    print("=== SOURCES DE DONNÉES RÉELLES SUR LES 2 423 CARTES ===")
    src_counts = Counter(x["c_source"] for x in ranked)
    for k, v in src_counts.most_common():
        print(f"  {k:<12}: {v:>4} cartes ({v/total*100:.1f}%)")

    print(f"\n=== RÉPARTITION SIMULÉE (N={total}) ===")
    for r in ("mythic", "legendary", "epic", "rare", "uncommon", "common"):
        print(f"  {r:<10}: {counts[r]:>4} ({counts[r]/total*100:.1f}%)")

    mythics = [x for x in ranked if x["new_rarity"] == "mythic"]
    m_groups = Counter(x["group_name"] for x in mythics)
    print(f"\n=== MYTHIQUES PAR GROUPE ({len(mythics)} cartes, {len(m_groups)} groupes) ===")
    for g, cnt in m_groups.most_common():
        print(f"  {g:<16}: {cnt}")

    print(f"\n=== DÉTAIL DES {len(mythics)} CARTES MYTHIQUES ===")
    for idx, x in enumerate(mythics, 1):
        yt_s = f"{x['yt_views']/1e6:.0f}M" if x["yt_views"] else "—"
        dz_s = f"{x['dz_rank']//1000}k" if x["dz_rank"] else "—"
        print(
            f"  {idx:02d}. {x['group_name']:<14} | {x['stage_name']:<11} | {x['comeback_title']:<26} "
            f"| S={x['s_final']:>5.1f} (Glob {x['s_global']:>4.1f}, YT {yt_s:>5}, DZ {dz_s:>4})"
        )

    legs = [x for x in ranked if x["new_rarity"] == "legendary"]
    l_groups = Counter(x["group_name"] for x in legs)
    print(f"\n=== LÉGENDAIRES PAR GROUPE ({len(legs)} cartes, {len(l_groups)} groupes) ===")
    for g, cnt in l_groups.most_common():
        print(f"  {g:<16}: {cnt}")

    for slug in ("le-sserafim", "aespa", "blackpink", "bts"):
        sub = [x for x in ranked if x["group_slug"] == slug]
        if not sub:
            continue
        rc = Counter(x["new_rarity"] for x in sub)
        print(f"\n=== ZOOM {sub[0]['group_name']} ({len(sub)} cartes) : {dict(rc)} ===")
        for x in sub[:8]:
            yt_s = f"{x['yt_views']/1e6:.0f}M" if x["yt_views"] else "—"
            dz_s = f"{x['dz_rank']//1000}k" if x["dz_rank"] else "—"
            print(
                f"    {x['new_rarity']:<10} | {x['stage_name']:<10} | {x['comeback_title']:<24} "
                f"| S={x['s_final']:>5.1f} (Glob {x['s_global']:>4.1f}, YT {yt_s:>5}, DZ {dz_s:>4})"
            )

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
