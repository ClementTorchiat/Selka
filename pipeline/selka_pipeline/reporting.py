from __future__ import annotations

import csv
import json
from collections import Counter
from pathlib import Path
from typing import Sequence

from .config import RARITY_ORDER, TARGET_TIER_SHARE, RarityThresholds
from .formula import CardScoreResult, assign_rarity


def format_compact(value: float | None) -> str:
    if value is None:
        return "-"
    if value >= 1_000_000_000:
        return f"{value / 1_000_000_000:.2f}B"
    if value >= 1_000_000:
        return f"{value / 1_000_000:.2f}M"
    if value >= 1_000:
        return f"{value / 1_000:.1f}k"
    return f"{int(round(value))}"


def print_results_table(
    results: Sequence[CardScoreResult],
    percentile_thresholds: RarityThresholds | None = None,
) -> None:
    ordered = sorted(results, key=lambda r: r.score_total, reverse=True)
    show_pct = percentile_thresholds is not None

    header = (
        f"{'Group':<14} {'Comeback':<12} {'Idol':<10} "
        f"{'Wiki/yr':>8} {'I':>6} {'C':>6} {'B':>6} {'S':>6} {'Rarity':<10}"
    )
    if show_pct:
        header += f" {'PctRarity':<10}"
    print(header)
    print("-" * len(header))

    for r in ordered:
        wiki_info = r.score_snapshot["wiki"]
        wiki_label = format_compact(wiki_info["views_annual"])
        if wiki_info["used_group_fallback"]:
            wiki_label += "*"
        row = (
            f"{r.group_name:<14.14} {r.comeback_title:<12.12} {r.stage_name:<10.10} "
            f"{wiki_label:>8} {r.score_i:>6.1f} {r.score_c:>6.1f} "
            f"{r.score_b:>6.1f} {r.score_total:>6.1f} {r.rarity:<10}"
        )
        if show_pct and percentile_thresholds is not None:
            pct_rarity = assign_rarity(r.score_total, percentile_thresholds)
            row += f" {pct_rarity:<10}"
        print(row)

    print("\n* = estimation via page Wikipédia du groupe (mécanisme de secours GDD 4.2.1)")


def print_distribution_summary(
    results: Sequence[CardScoreResult],
    label: str,
    thresholds: RarityThresholds,
) -> None:
    total = len(results)
    if total == 0:
        return
    counts = Counter(assign_rarity(r.score_total, thresholds) for r in results)
    print(f"\n=== Distribution ({label}) — N={total} cartes ===")
    print(
        f"Seuils : Mythic>={thresholds.mythic:.2f} | Legendary>={thresholds.legendary:.2f} "
        f"| Epic>={thresholds.epic:.2f} | Rare>={thresholds.rare:.2f} | Uncommon>={thresholds.uncommon:.2f}"
    )
    print(f"{'Rareté':<12} {'Cartes':>7} {'Part':>8}  {'Cible GDD':<14}")
    print("-" * 46)
    for tier in RARITY_ORDER:
        count = counts.get(tier, 0)
        pct = (count / total) * 100.0
        print(f"{tier:<12} {count:>7} {pct:>7.1f}%  {TARGET_TIER_SHARE[tier]:<14}")


def export_json(
    results: Sequence[CardScoreResult],
    output_path: Path,
    thresholds_indicative: RarityThresholds,
    thresholds_percentile: RarityThresholds,
) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "total_cards": len(results),
        "thresholds": {
            "indicative": thresholds_indicative.to_dict(),
            "percentile_computed": thresholds_percentile.to_dict(),
        },
        "cards": [
            {
                "group_slug": r.group_slug,
                "group_name": r.group_name,
                "comeback_title": r.comeback_title,
                "stage_name": r.stage_name,
                "score_total": round(r.score_total, 2),
                "rarity": r.rarity,
                "score_snapshot": r.score_snapshot,
            }
            for r in sorted(results, key=lambda x: x.score_total, reverse=True)
        ],
    }
    output_path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def export_csv(results: Sequence[CardScoreResult], output_path: Path) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = [
        "group_slug",
        "group_name",
        "comeback_title",
        "stage_name",
        "wiki_views_annual",
        "wiki_fallback",
        "wiki_source",
        "score_i",
        "mv_views",
        "mv_age_years",
        "adjusted_mv_views",
        "lastfm_listeners",
        "score_c_youtube",
        "score_c_lastfm",
        "score_c",
        "kprofiles_share",
        "score_b",
        "score_total",
        "rarity",
    ]
    with output_path.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=fieldnames)
        writer.writeheader()
        for r in sorted(results, key=lambda x: x.score_total, reverse=True):
            snap = r.score_snapshot
            writer.writerow(
                {
                    "group_slug": r.group_slug,
                    "group_name": r.group_name,
                    "comeback_title": r.comeback_title,
                    "stage_name": r.stage_name,
                    "wiki_views_annual": snap["wiki"]["views_annual"],
                    "wiki_fallback": snap["wiki"]["used_group_fallback"],
                    "wiki_source": snap["wiki"]["source"],
                    "score_i": snap["wiki"]["score_i"],
                    "mv_views": snap["comeback"]["mv_views"],
                    "mv_age_years": snap["comeback"]["age_years"],
                    "adjusted_mv_views": snap["comeback"]["adjusted_mv_views"],
                    "lastfm_listeners": snap["comeback"]["lastfm_listeners"],
                    "score_c_youtube": snap["comeback"]["score_c_youtube"],
                    "score_c_lastfm": snap["comeback"]["score_c_lastfm"],
                    "score_c": snap["comeback"]["score_c"],
                    "kprofiles_share": snap["kprofiles"]["share"],
                    "score_b": snap["kprofiles"]["score_b"],
                    "score_total": snap["score_total"],
                    "rarity": r.rarity,
                }
            )
