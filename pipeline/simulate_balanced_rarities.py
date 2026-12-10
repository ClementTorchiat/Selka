#!/usr/bin/env python3
"""Selka — Dry-Run Simulator for Balanced Multi-Era Rarities (3 Levers).

Combines:
  - Lever 3: Real per-comeback Wikimedia Pageviews (resolves each comeback's en.wikipedia article)
  - Lever 2: Transparent Hybrid Score: S_final = 0.72 * S_global + 0.28 * R_group (intra-group rank)
  - Lever 1: Signature Caps (max 1 Mythic/idol, max 2 Mythics/group, max 2 Legendaries/idol, max 7 Legendaries/group)

Read-only test: NEVER modifies catalog_v1_scores.json or the database.
Outputs a detailed breakdown in stdout and pipeline/data/output/rarity_simulation.json.
"""

from __future__ import annotations

import json
import math
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

PIPELINE_ROOT = Path(__file__).resolve().parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from selka_pipeline.clients.cache import FileCache
from selka_pipeline.clients.wikimedia import WikimediaClient
from selka_pipeline.config import get_pipeline_env
from selka_pipeline.formula import compute_score_i

WIKI_ACTION_API = "https://en.wikipedia.org/w/api.php"


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def resolve_comeback_wiki_slug(
    group_name: str,
    comeback_title: str,
    user_agent: str,
    cache: FileCache,
) -> str | None:
    cache_key = f"cb_slug_v2:{group_name}::{comeback_title}"
    cached = cache.get(cache_key)
    if cached is not None:
        return cached or None

    primary_title = comeback_title.split("/")[0].strip()
    primary_title = re.sub(r"\s*\([^)]*\)\s*", " ", primary_title).strip()
    query = f"{primary_title} {group_name}"
    params = {
        "action": "query",
        "list": "search",
        "srsearch": query,
        "srlimit": 6,
        "format": "json",
    }
    url = f"{WIKI_ACTION_API}?{urllib.parse.urlencode(params)}"
    best_title: str | None = None
    try:
        req = urllib.request.Request(
            url, headers={"User-Agent": user_agent, "Accept": "application/json"}
        )
        with urllib.request.urlopen(req, timeout=12.0) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        results = data.get("query", {}).get("search", [])
        target_toks = [t for t in _norm(primary_title).split() if len(t) >= 2]
        group_norm = _norm(group_name)
        group_first = group_norm.split()[0] if group_norm else ""

        for r in results:
            title = str(r.get("title", ""))
            snippet = _norm(str(r.get("snippet", "")))
            t_norm = _norm(title)
            # Exclude the group's main page, discography, tour, or list articles
            if (
                t_norm == group_norm
                or "discography" in t_norm
                or "tour" in t_norm
                or "list of" in t_norm
                or "filmography" in t_norm
            ):
                continue
            # Must mention the group in title or snippet (prevents wrong song/movie!)
            if group_first and group_first not in t_norm and group_first not in snippet:
                continue
            # Must match primary title tokens in article title
            t_words = set(t_norm.split())
            if target_toks and all(tok in t_words for tok in target_toks[:2]):
                best_title = title.replace(" ", "_")
                break
        time.sleep(0.06)
    except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError):
        best_title = None

    cache.set(cache_key, best_title or "")
    return best_title


def score_comeback_wiki_views(views: int | None) -> float:
    """Log-scales comeback article annual Wikipedia views to [0, 100].
    Reference band: 2,000 -> 12, 20,000 -> 48, 100,000 -> 72, 600,000+ -> 100.
    """
    if views is None or views <= 0:
        return 25.0
    v = max(1000.0, float(views))
    raw = ((math.log10(v) - 3.0) / 2.8) * 100.0
    return max(0.0, min(100.0, raw))


def main() -> int:
    env = get_pipeline_env()
    scores_path = PIPELINE_ROOT / "data" / "output" / "catalog_v1_scores.json"
    scores_data = json.loads(scores_path.read_text(encoding="utf-8"))
    cards: list[dict[str, Any]] = scores_data["cards"]

    wiki_cache = FileCache("wikimedia", enabled=True)
    slug_cache = FileCache("comeback_wiki", enabled=True)
    wiki_client = WikimediaClient(user_agent=env.wikimedia_user_agent, cache=wiki_cache)

    # 1. Resolve unique (group_name, comeback_title) pairs -> Wikipedia annual views
    unique_cbs = sorted({(c["group_name"], c["comeback_title"]) for c in cards})
    print(f"Résolution Wikipédia pour {len(unique_cbs)} comebacks (cache activé)...")

    cb_views: dict[tuple[str, str], tuple[str | None, int | None]] = {}

    def _resolve_one(pair: tuple[str, str]) -> tuple[tuple[str, str], str | None, int | None]:
        g_name, cb_title = pair
        slug = resolve_comeback_wiki_slug(g_name, cb_title, env.wikimedia_user_agent, slug_cache)
        if not slug:
            return pair, None, None
        try:
            res = wiki_client.get_annualized_views(wiki_en_slug=slug, wiki_ko_slug=None)
            return pair, slug, int(round(res.annualized_views)) if res else None
        except Exception:
            return pair, slug, None

    with ThreadPoolExecutor(max_workers=3) as pool:
        futures = [pool.submit(_resolve_one, pair) for pair in unique_cbs]
        done = 0
        for fut in as_completed(futures):
            pair, slug, views = fut.result()
            cb_views[pair] = (slug, views)
            done += 1
            if done % 80 == 0 or done == len(unique_cbs):
                print(f"  [{done:03d}/{len(unique_cbs):03d}] résolus...")

    wiki_hits = sum(1 for _, (_, v) in cb_views.items() if v is not None and v > 0)
    print(f"Comebacks avec vues Wikipédia réelles : {wiki_hits}/{len(unique_cbs)}\n")

    # 2. Compute S_global (using real comeback Wiki views blended with age-adjusted baseline)
    #    and R_group (intra-group percentile rank 0..100)
    enriched: list[dict[str, Any]] = []
    for c in cards:
        snap = c["score_snapshot"]
        score_i = float(snap["wiki"]["score_i"])
        old_c = float(snap["comeback"]["score_c"])
        score_b = float(snap["kprofiles"]["score_b"])

        cb_slug, cb_v = cb_views[(c["group_name"], c["comeback_title"])]
        # Remove artificial recency distortion from unverified fallback MV views
        raw_mv_base = math.log10(max(1_000_000, float(snap["comeback"]["mv_views"])))
        # 10M -> 40, 100M -> 65, 500M -> 82, 1B -> 90
        group_mv_baseline = max(25.0, min(90.0, (raw_mv_base - 5.4) * 25.0))
        if cb_v is not None and cb_v > 0:
            # Real Wikipedia comeback notoriety drives era ranking (75% real Wiki + 25% group MV scale)
            c_wiki_score = score_comeback_wiki_views(cb_v)
            score_c_real = 0.75 * c_wiki_score + 0.25 * group_mv_baseline
        else:
            # Eras without a dedicated Wikipedia article stay below documented iconic eras
            score_c_real = min(42.0, group_mv_baseline * 0.52)

        s_global = 0.55 * score_i + 0.35 * score_c_real + 0.10 * score_b
        enriched.append(
            {
                "group_slug": c["group_slug"],
                "group_name": c["group_name"],
                "comeback_title": c["comeback_title"],
                "release_date": str(c.get("release_date", "")),
                "stage_name": c["stage_name"],
                "old_rarity": c["rarity"],
                "old_score": float(c["score_total"]),
                "wiki_idol_views": snap["wiki"]["views_annual"],
                "cb_wiki_slug": cb_slug,
                "cb_wiki_views": cb_v,
                "score_i": round(score_i, 2),
                "score_c_real": round(score_c_real, 2),
                "s_global": round(s_global, 2),
            }
        )

    # Compute intra-group percentile rank R_group (0..100)
    by_group: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in enriched:
        by_group[row["group_slug"]].append(row)

    for g_slug, items in by_group.items():
        # Sort ascending so highest gets 100
        items.sort(key=lambda x: (x["s_global"], x["score_c_real"], x["release_date"]))
        n = len(items)
        for idx, item in enumerate(items):
            r_group = 100.0 if n <= 1 else (idx / (n - 1)) * 100.0
            item["r_group"] = round(r_group, 2)
            # Lever 2: Hybrid Score = 72% Global + 28% Group-Relative Ace/Era Rank
            item["s_final"] = round(0.72 * item["s_global"] + 0.28 * r_group, 2)

    # 3. Lever 1: Assign Rarities with Transparent Signature Caps
    # Target counts matching GDD (2% / 6% / 12% / 20% / 30% / 30%)
    total = len(enriched)
    target_mythic = round(total * 0.02)      # ~48
    target_legendary = round(total * 0.06)   # ~145
    target_epic = round(total * 0.12)        # ~291
    target_rare = round(total * 0.20)        # ~485
    target_uncommon = round(total * 0.30)    # ~727

    MAX_MYTHIC_PER_IDOL = 1
    MAX_MYTHIC_PER_GROUP = 2
    MAX_LEGENDARY_PER_IDOL = 2
    MAX_LEGENDARY_PER_GROUP = 7
    MAX_EPIC_PER_IDOL = 4

    ranked = sorted(
        enriched,
        key=lambda x: (x["s_final"], x["s_global"], x["cb_wiki_views"] or 0),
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

        if (
            counts["mythic"] < target_mythic
            and mythic_idol[ikey] < MAX_MYTHIC_PER_IDOL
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

    # Print Report!
    print("=== RÉPARTITION SIMULÉE (N =", total, ") ===")
    for r in ("mythic", "legendary", "epic", "rare", "uncommon", "common"):
        print(f"  {r:<10}: {counts[r]:>4} ({counts[r]/total*100:.1f}%)")

    mythics = [x for x in ranked if x["new_rarity"] == "mythic"]
    m_groups = Counter(x["group_name"] for x in mythics)
    print(f"\n=== LES {len(mythics)} CARTES MYTHIQUES ({len(m_groups)} groupes représentés !) ===")
    for idx, x in enumerate(mythics, 1):
        cb_v_str = f"{(x['cb_wiki_views'] or 0)/1000:.0f}k" if x["cb_wiki_views"] else "base"
        print(
            f"  {idx:02d}. {x['group_name']:<14} | {x['stage_name']:<12} | {x['comeback_title']:<28} "
            f"| S={x['s_final']:>5.1f} (Glob {x['s_global']:>4.1f}, Grp {x['r_group']:>5.1f}, cbWiki {cb_v_str})"
        )

    legs = [x for x in ranked if x["new_rarity"] == "legendary"]
    l_groups = Counter(x["group_name"] for x in legs)
    print(f"\n=== RÉPARTITION DES {len(legs)} LÉGENDAIRES ({len(l_groups)} groupes représentés !) ===")
    for g, cnt in l_groups.most_common():
        print(f"  {g:<16}: {cnt}")

    # Zoom LE SSERAFIM & aespa
    for slug in ("le-sserafim", "aespa"):
        sub = [x for x in ranked if x["group_slug"] == slug]
        print(f"\n=== ZOOM {sub[0]['group_name']} ({len(sub)} cartes) ===")
        rc = Counter(x["new_rarity"] for x in sub)
        print("  Tiers:", dict(rc))
        for x in sub[:12]:
            cb_v_str = f"{(x['cb_wiki_views'] or 0)/1000:.0f}k" if x["cb_wiki_views"] else "base"
            print(
                f"    {x['new_rarity']:<10} | {x['stage_name']:<10} | {x['comeback_title']:<26} "
                f"| S={x['s_final']:>5.1f} (cbWiki {cb_v_str})"
            )

    out_path = PIPELINE_ROOT / "data" / "output" / "rarity_simulation.json"
    out_path.write_text(
        json.dumps(
            {
                "counts": dict(counts),
                "mythic_groups": len(m_groups),
                "legendary_groups": len(l_groups),
                "mythics": mythics,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
