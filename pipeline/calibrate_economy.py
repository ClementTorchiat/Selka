#!/usr/bin/env python3
"""Selka — Booster Economy Calibrator (GDD Section 7).

Simulates daily active players (Monte Carlo) against the exact V1 catalog size
N_cartes and rarity distribution to calibrate:
- cards_per_booster
- max_booster_charges & charge_regen_minutes (daily free cards)
- rarity drop weights

Target (GDD §7): Reach 60% of the standard catalog (1st Renaissance) in
4 to 6 weeks (28-42 days) of daily active play, including trades.

Usage:
    python3 pipeline/calibrate_economy.py \
      --scores pipeline/data/output/catalog_v1_scores.json \
      --output pipeline/data/output/economy_v1.json
"""

from __future__ import annotations

import argparse
import json
import random
import statistics
from collections import Counter
from pathlib import Path
from typing import Any

PIPELINE_ROOT = Path(__file__).resolve().parent
DEFAULT_SCORES = PIPELINE_ROOT / "data" / "output" / "catalog_v1_scores.json"
DEFAULT_OUTPUT = PIPELINE_ROOT / "data" / "output" / "economy_v1.json"

STANDARD_RARITIES = ("mythic", "legendary", "epic", "rare", "uncommon", "common")

# Base drop weights aligned with V1 percentile rarity shares + gentle rarity curve
BASE_DROP_WEIGHTS = {
    "iconic": 0.4,
    "mythic": 1.6,
    "legendary": 6.5,
    "epic": 13.5,
    "rare": 21.0,
    "uncommon": 28.0,
    "common": 29.0,
}


def simulate_days_to_target(
    *,
    tier_sizes: dict[str, int],
    drop_weights: dict[str, float],
    cards_per_day: int,
    target_fraction: float = 0.60,
    trade_efficiency: float = 0.35,
    trials: int = 120,
    seed: int = 42,
) -> dict[str, float]:
    """Monte Carlo simulation of days needed to reach target_fraction of standard catalog.

    trade_efficiency models the fraction of duplicate draws a player converts into
    a missing card of the same rarity tier via the smart wishlist cross-matcher.
    """
    rng = random.Random(seed)
    total_standard = sum(tier_sizes.values())
    target_unique = int(round(total_standard * target_fraction))

    active_tiers = [r for r in STANDARD_RARITIES if tier_sizes.get(r, 0) > 0]
    weights = [drop_weights[r] for r in active_tiers]
    total_w = sum(weights)
    cumulative = []
    acc = 0.0
    for w in weights:
        acc += w / total_w
        cumulative.append(acc)

    days_results: list[int] = []
    for _ in range(trials):
        owned_by_tier: dict[str, set[int]] = {r: set() for r in active_tiers}
        total_owned = 0
        day = 0

        while total_owned < target_unique and day < 365:
            day += 1
            for _ in range(cards_per_day):
                u = rng.random()
                tier = active_tiers[-1]
                for idx, cutoff in enumerate(cumulative):
                    if u <= cutoff:
                        tier = active_tiers[idx]
                        break
                size = tier_sizes[tier]
                card_idx = rng.randrange(size)
                bucket = owned_by_tier[tier]
                if card_idx not in bucket:
                    bucket.add(card_idx)
                    total_owned += 1
                elif len(bucket) < size and rng.random() < trade_efficiency:
                    # Smart wishlist trade converts a duplicate into a missing card of same tier
                    missing_idx = next(i for i in range(size) if i not in bucket)
                    bucket.add(missing_idx)
                    total_owned += 1
                if total_owned >= target_unique:
                    break
        days_results.append(day)

    days_results.sort()
    return {
        "median_days": round(float(statistics.median(days_results)), 1),
        "p25_days": round(float(days_results[int(0.25 * len(days_results))]), 1),
        "p75_days": round(float(days_results[int(0.75 * len(days_results))]), 1),
    }


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Calibre l'économie des boosters Selka V1 (cible : 60% en 4-6 semaines)."
    )
    parser.add_argument("--scores", type=Path, default=DEFAULT_SCORES)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    data: dict[str, Any] = json.loads(args.scores.read_text(encoding="utf-8"))
    cards = data.get("cards", [])
    tier_counts = Counter(c["rarity"] for c in cards if c["rarity"] != "iconic")
    n_standard = sum(tier_counts.values())

    print(f"=== Calibrage économique V1 (N_cartes = {n_standard} standards) ===")
    print("Répartition catalogue :", dict(tier_counts))
    print("Cible GDD §7 : 60 % du catalogue en 28 à 42 jours (4–6 semaines), échanges compris.\n")

    # Candidate daily booster schedules: (cards_per_booster, boosters_per_day, max_charges, regen_minutes)
    schedules = [
        (3, 4, 5, 180),  # 12 cards/day
        (3, 6, 5, 120),  # 18 cards/day
        (4, 5, 5, 120),  # 20 cards/day
        (5, 4, 5, 150),  # 20 cards/day
        (4, 6, 6, 120),  # 24 cards/day
        (5, 5, 5, 120),  # 25 cards/day
        (5, 6, 6, 90),   # 30 cards/day
        (5, 8, 6, 90),   # 40 cards/day
    ]

    best_pick: dict[str, Any] | None = None
    best_distance = 1e9
    target_center_days = 35.0  # Middle of 4-6 weeks (28-42 days)

    print(f"{'Schedule':<22} {'Cartes/j':>8} {'Solo (j)':>10} {'Échanges (j)':>14} {'Cible 28-42j'}")
    print("-" * 72)

    all_evals = []
    for cpb, bpd, max_c, regen_min in schedules:
        cpd = cpb * bpd
        solo = simulate_days_to_target(
            tier_sizes=tier_counts,
            drop_weights=BASE_DROP_WEIGHTS,
            cards_per_day=cpd,
            trade_efficiency=0.0,
        )
        traded = simulate_days_to_target(
            tier_sizes=tier_counts,
            drop_weights=BASE_DROP_WEIGHTS,
            cards_per_day=cpd,
            trade_efficiency=0.35,
        )
        in_window = 28.0 <= traded["median_days"] <= 42.0
        tag = "OK" if in_window else "-"
        label = f"{cpb} cartes × {bpd}/jour"
        print(
            f"{label:<22} {cpd:>8} {solo['median_days']:>10.1f} {traded['median_days']:>14.1f}   {tag}"
        )

        entry = {
            "cards_per_booster": cpb,
            "expected_boosters_per_day": bpd,
            "cards_per_day": cpd,
            "max_booster_charges": max_c,
            "charge_regen_minutes": regen_min,
            "solo_days": solo,
            "with_trades_days": traded,
            "in_target_window": in_window,
        }
        all_evals.append(entry)

        dist = abs(traded["median_days"] - target_center_days)
        if dist < best_distance:
            best_distance = dist
            best_pick = entry

    assert best_pick is not None
    print(
        f"\n>>> Recommandation V1 : {best_pick['cards_per_booster']} cartes/booster, "
        f"jauge {best_pick['max_booster_charges']} charges (recharge {best_pick['charge_regen_minutes']} min) "
        f"-> 60 % en ~{best_pick['with_trades_days']['median_days']} jours avec échanges "
        f"(~{best_pick['solo_days']['median_days']} jours en solo)."
    )

    output = {
        "catalog_standard_cards": n_standard,
        "tier_counts": dict(tier_counts),
        "renaissance_threshold_pct": 60,
        "drop_weights": BASE_DROP_WEIGHTS,
        "recommended": best_pick,
        "evaluated_schedules": all_evals,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(output, indent=2), encoding="utf-8")
    print(f"Calibration enregistrée : {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
