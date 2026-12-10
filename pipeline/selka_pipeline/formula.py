from __future__ import annotations

import math
import statistics
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timezone
from typing import Any, Mapping, Sequence

from .config import (
    BALANCE_WEIGHT_GLOBAL,
    BALANCE_WEIGHT_GROUP,
    FORMULA_VERSION,
    INDICATIVE_THRESHOLDS,
    LASTFM_LOG_MIN,
    LASTFM_LOG_SPAN,
    MAX_EPIC_PER_IDOL,
    MAX_LEGENDARY_PER_GROUP,
    MAX_LEGENDARY_PER_IDOL,
    MAX_MYTHIC_PER_COMEBACK,
    MAX_MYTHIC_PER_GROUP,
    MV_AGE_EXPONENT,
    MV_AGE_FLOOR_YEARS,
    MV_LOG_MIN,
    MV_LOG_SPAN,
    MYTHIC_GLOBAL_FLOOR,
    MYTHIC_MEGA_ICON_THRESHOLD,
    TARGET_PERCENTILES,
    WEIGHT_B,
    WEIGHT_C,
    WEIGHT_I,
    WIKI_FALLBACK_FACTOR,
    WIKI_LOG_MIN,
    WIKI_LOG_SPAN,
    RarityThresholds,
)


def clamp(value: float, low: float = 0.0, high: float = 100.0) -> float:
    return max(low, min(high, value))


def annualized_wiki_views(monthly_views: Sequence[float]) -> float:
    """Anti-scandal guardrail (GDD 4.2.1): V_wiki = 12 * median(v_month_1..12)."""
    if not monthly_views:
        return 0.0
    return 12.0 * float(statistics.median(monthly_views))


def estimate_idol_wiki_views(
    group_wiki_views: float,
    active_member_count: int,
    kprofiles_share: float,
) -> float:
    """Fallback for idols without a dedicated Wikipedia page (GDD 4.2.1):
    V_estime = V_groupe * 0.25 * sqrt(N * p_k)
    """
    if group_wiki_views <= 0 or active_member_count <= 0 or kprofiles_share <= 0:
        return 0.0
    return group_wiki_views * WIKI_FALLBACK_FACTOR * math.sqrt(
        active_member_count * kprofiles_share
    )


def compute_score_i(wiki_views_annual: float) -> float:
    """Individual notoriety score I (GDD 4.2.1)."""
    if wiki_views_annual <= 0:
        return 0.0
    raw = ((math.log10(wiki_views_annual) - WIKI_LOG_MIN) / WIKI_LOG_SPAN) * 100.0
    return clamp(raw)


def compute_age_years(release_date: date, reference_date: date | None = None) -> float:
    ref = reference_date or date.today()
    days = max(0, (ref - release_date).days)
    return days / 365.25


def compute_adjusted_mv_views(mv_views: float, age_years: float) -> float:
    """Age-adjusted MV views (v1.2 balanced): V_ajuste = V_MV / max(Age_ans, 1.0)^0.25."""
    if mv_views <= 0:
        return 0.0
    effective_age = max(age_years, MV_AGE_FLOOR_YEARS)
    return mv_views / (effective_age ** MV_AGE_EXPONENT)


def compute_score_c_youtube(mv_views: float, age_years: float) -> tuple[float, float]:
    """YouTube component of comeback impact C. Returns (score, V_ajuste)."""
    adjusted = compute_adjusted_mv_views(mv_views, age_years)
    if adjusted <= 0:
        return 0.0, 0.0
    raw = ((math.log10(adjusted) - MV_LOG_MIN) / MV_LOG_SPAN) * 100.0
    return clamp(raw), adjusted


def compute_score_c_lastfm(listeners: float) -> float:
    """Last.fm anti-ad component of comeback impact C (legacy optional)."""
    if listeners <= 0:
        return 0.0
    raw = ((math.log10(listeners) - LASTFM_LOG_MIN) / LASTFM_LOG_SPAN) * 100.0
    return clamp(raw)


def compute_score_c(
    mv_views: float,
    age_years: float,
    lastfm_listeners: float | None = None,
    deezer_score: float | None = None,
    has_real_youtube: bool = True,
) -> tuple[float, float, float, float | None]:
    """Comeback impact C (v1.2):
    - When real YouTube MV + Deezer streaming rank are both present:
      70% YouTube MV (all-time iconic reach) + 30% Deezer streaming popularity.
    - When only real YouTube MV is present: 100% YouTube MV.
    - When only Deezer is present: 100% Deezer.
    - Otherwise conservative fallback baseline (capped at 45).
    Returns (score_c, adjusted_mv_views, score_c_youtube, score_c_lastfm).
    """
    c_yt, adjusted = compute_score_c_youtube(mv_views, age_years)
    c_lfm = (
        compute_score_c_lastfm(lastfm_listeners)
        if (lastfm_listeners is not None and lastfm_listeners > 0)
        else None
    )

    if has_real_youtube and mv_views > 0:
        if deezer_score is not None:
            c_final = 0.70 * c_yt + 0.30 * clamp(deezer_score)
        elif c_lfm is not None:
            c_final = 0.60 * c_yt + 0.40 * c_lfm
        else:
            c_final = c_yt
        return c_final, adjusted, c_yt, c_lfm

    if deezer_score is not None:
        return clamp(deezer_score), adjusted, 0.0, c_lfm

    if c_lfm is not None:
        return c_lfm, adjusted, 0.0, c_lfm

    # Conservative fallback when neither real YouTube MV nor Deezer exists
    return min(45.0, c_yt * 0.55), adjusted, c_yt, None


def normalize_kprofiles_shares(
    raw_votes_or_shares: Mapping[str, float],
    active_members: Sequence[str],
) -> dict[str, float]:
    """Recalculates internal KProfiles shares strictly across the N active members
    of a comeback (excluding former members like Garam in LE SSERAFIM).
    """
    n = len(active_members)
    if n == 0:
        return {}
    filtered = {
        member: max(0.0, float(raw_votes_or_shares.get(member, 0.0)))
        for member in active_members
    }
    total = sum(filtered.values())
    if total <= 0:
        uniform = 1.0 / n
        return {member: uniform for member in active_members}
    return {member: value / total for member, value in filtered.items()}


def compute_score_b(active_member_count: int, kprofiles_share: float) -> float:
    """KProfiles bias bonus B (GDD 4.2.3): clamp(0, 100, 50 * N * p_k)."""
    if active_member_count <= 0 or kprofiles_share < 0:
        return 0.0
    return clamp(50.0 * active_member_count * kprofiles_share)


def compute_score_s(score_i: float, score_c: float, score_b: float) -> float:
    """Global rarity score S (GDD 4.1 — Chemin 2)."""
    return WEIGHT_I * score_i + WEIGHT_C * score_c + WEIGHT_B * score_b


def assign_rarity(
    score_s: float,
    thresholds: RarityThresholds = INDICATIVE_THRESHOLDS,
) -> str:
    """Classifies S into one of the 6 calculated rarity tiers."""
    if score_s >= thresholds.mythic:
        return "mythic"
    if score_s >= thresholds.legendary:
        return "legendary"
    if score_s >= thresholds.epic:
        return "epic"
    if score_s >= thresholds.rare:
        return "rare"
    if score_s >= thresholds.uncommon:
        return "uncommon"
    return "common"


def _linear_percentile(sorted_values: Sequence[float], percentile: float) -> float:
    """Linear-interpolated percentile (0..100) matching numpy's default method."""
    if not sorted_values:
        return 0.0
    if len(sorted_values) == 1:
        return float(sorted_values[0])
    rank = (percentile / 100.0) * (len(sorted_values) - 1)
    lower = math.floor(rank)
    upper = math.ceil(rank)
    if lower == upper:
        return float(sorted_values[lower])
    fraction = rank - lower
    return sorted_values[lower] + fraction * (sorted_values[upper] - sorted_values[lower])


def compute_percentile_thresholds(scores: Sequence[float]) -> RarityThresholds:
    """Derives the 5 V1 rarity thresholds from the catalog's score distribution
    using GDD Section 3.1 target percentiles.
    """
    if not scores:
        return INDICATIVE_THRESHOLDS
    ordered = sorted(float(s) for s in scores)
    return RarityThresholds(
        mythic=round(_linear_percentile(ordered, TARGET_PERCENTILES["mythic"]), 2),
        legendary=round(_linear_percentile(ordered, TARGET_PERCENTILES["legendary"]), 2),
        epic=round(_linear_percentile(ordered, TARGET_PERCENTILES["epic"]), 2),
        rare=round(_linear_percentile(ordered, TARGET_PERCENTILES["rare"]), 2),
        uncommon=round(_linear_percentile(ordered, TARGET_PERCENTILES["uncommon"]), 2),
    )


@dataclass
class CardScoreResult:
    group_slug: str
    group_name: str
    comeback_title: str
    stage_name: str
    score_i: float
    score_c: float
    score_b: float
    score_total: float
    rarity: str
    score_snapshot: dict[str, Any]


def score_card(
    *,
    group_slug: str,
    group_name: str,
    comeback_title: str,
    stage_name: str,
    active_member_count: int,
    kprofiles_share: float,
    kprofiles_source: str,
    idol_wiki_views_annual: float | None,
    group_wiki_views_annual: float | None,
    wiki_source: str,
    mv_views: float,
    mv_age_years: float,
    youtube_source: str,
    youtube_mv_id: str | None = None,
    youtube_mv_title: str | None = None,
    deezer_rank: int | None = None,
    deezer_score: float | None = None,
    deezer_source: str = "unavailable",
    deezer_track_title: str | None = None,
    lastfm_listeners: float | None = None,
    lastfm_source: str = "unavailable",
    thresholds: RarityThresholds = INDICATIVE_THRESHOLDS,
    captured_at: str | None = None,
) -> CardScoreResult:
    """Computes I, C, B, S, rarity and the public JSONB score_snapshot for a card."""
    used_wiki_fallback = False
    if idol_wiki_views_annual is not None and idol_wiki_views_annual > 0:
        effective_wiki_views = float(idol_wiki_views_annual)
    else:
        used_wiki_fallback = True
        effective_wiki_views = estimate_idol_wiki_views(
            group_wiki_views=float(group_wiki_views_annual or 0.0),
            active_member_count=active_member_count,
            kprofiles_share=kprofiles_share,
        )

    score_i = compute_score_i(effective_wiki_views)
    has_real_youtube = youtube_source != "dataset_fallback" and mv_views > 0
    score_c, adjusted_mv_views, c_yt, c_lfm = compute_score_c(
        mv_views=mv_views,
        age_years=mv_age_years,
        lastfm_listeners=lastfm_listeners,
        deezer_score=deezer_score,
        has_real_youtube=has_real_youtube,
    )
    score_b = compute_score_b(active_member_count, kprofiles_share)
    score_s = compute_score_s(score_i, score_c, score_b)
    rarity = assign_rarity(score_s, thresholds)

    timestamp = captured_at or datetime.now(timezone.utc).isoformat()
    snapshot: dict[str, Any] = {
        "formula_version": FORMULA_VERSION,
        "captured_at": timestamp,
        "wiki": {
            "views_annual": round(effective_wiki_views),
            "used_group_fallback": used_wiki_fallback,
            "group_views_annual": round(group_wiki_views_annual)
            if group_wiki_views_annual is not None
            else None,
            "source": wiki_source,
            "score_i": round(score_i, 2),
        },
        "comeback": {
            "mv_views": round(mv_views) if has_real_youtube else 0,
            "age_years": round(mv_age_years, 3),
            "adjusted_mv_views": round(adjusted_mv_views) if has_real_youtube else 0,
            "youtube_source": youtube_source,
            "youtube_mv_id": youtube_mv_id,
            "youtube_mv_title": youtube_mv_title,
            "score_c_youtube": round(c_yt, 2) if has_real_youtube else None,
            "deezer_rank": int(deezer_rank) if deezer_rank is not None else None,
            "deezer_source": deezer_source,
            "deezer_track_title": deezer_track_title,
            "score_c_deezer": round(deezer_score, 2) if deezer_score is not None else None,
            "lastfm_listeners": round(lastfm_listeners)
            if lastfm_listeners is not None
            else None,
            "lastfm_source": lastfm_source,
            "score_c_lastfm": round(c_lfm, 2) if c_lfm is not None else None,
            "score_c": round(score_c, 2),
        },
        "kprofiles": {
            "active_members": active_member_count,
            "share": round(kprofiles_share, 4),
            "source": kprofiles_source,
            "score_b": round(score_b, 2),
        },
        "score_total": round(score_s, 2),
        "rarity": rarity,
    }

    return CardScoreResult(
        group_slug=group_slug,
        group_name=group_name,
        comeback_title=comeback_title,
        stage_name=stage_name,
        score_i=score_i,
        score_c=score_c,
        score_b=score_b,
        score_total=score_s,
        rarity=rarity,
        score_snapshot=snapshot,
    )


def apply_balanced_rarities(results: Sequence[CardScoreResult]) -> RarityThresholds:
    """Applies Option B balanced rarity distribution across the catalog:
    - Computes S_final = 0.80 * S_global + 0.20 * R_group (intra-group percentile).
    - Enforces global prestige floor on Mythic (S_global >= 48.0), max 6 Mythics/group,
      max 2 Mythics/comeback era, max 2/idol for mega-icons (S_global >= 68) else 1/idol.
    - Enforces max 8 Legendaries/group, max 2/idol, and max 4 Epics/idol.
    - Updates each CardScoreResult & its score_snapshot in place and returns effective thresholds.
    """
    if not results:
        return INDICATIVE_THRESHOLDS

    by_group: dict[str, list[CardScoreResult]] = defaultdict(list)
    s_global_map: dict[int, float] = {}
    for res in results:
        s_global_map[id(res)] = round(res.score_total, 2)
        by_group[res.group_slug].append(res)

    r_group_map: dict[int, float] = {}
    for items in by_group.values():
        items.sort(
            key=lambda x: (
                s_global_map[id(x)],
                x.score_c,
                int(x.score_snapshot["comeback"].get("mv_views") or 0),
                x.stage_name,
            )
        )
        n = len(items)
        for idx, item in enumerate(items):
            rg = 100.0 if n <= 1 else (idx / (n - 1)) * 100.0
            r_group_map[id(item)] = round(rg, 2)
            sg = s_global_map[id(item)]
            item.score_total = round(
                BALANCE_WEIGHT_GLOBAL * sg + BALANCE_WEIGHT_GROUP * rg, 2
            )

    total = len(results)
    target_mythic = round(total * 0.02)
    target_legendary = round(total * 0.06)
    target_epic = round(total * 0.12)
    target_rare = round(total * 0.20)
    target_uncommon = round(total * 0.30)

    ranked = sorted(
        results,
        key=lambda x: (
            x.score_total,
            s_global_map[id(x)],
            x.score_c,
            int(x.score_snapshot["comeback"].get("mv_views") or 0),
        ),
        reverse=True,
    )

    m_idol: Counter[tuple[str, str]] = Counter()
    m_group: Counter[str] = Counter()
    m_cb: Counter[tuple[str, str]] = Counter()
    l_idol: Counter[tuple[str, str]] = Counter()
    l_group: Counter[str] = Counter()
    e_idol: Counter[tuple[str, str]] = Counter()
    counts: Counter[str] = Counter()

    for item in ranked:
        sg = s_global_map[id(item)]
        rg = r_group_map[id(item)]
        ikey = (item.group_slug, item.stage_name)
        gkey = item.group_slug
        ckey = (item.group_slug, item.comeback_title)
        idol_mythic_cap = 2 if sg >= MYTHIC_MEGA_ICON_THRESHOLD else 1

        if (
            counts["mythic"] < target_mythic
            and sg >= MYTHIC_GLOBAL_FLOOR
            and m_idol[ikey] < idol_mythic_cap
            and m_group[gkey] < MAX_MYTHIC_PER_GROUP
            and m_cb[ckey] < MAX_MYTHIC_PER_COMEBACK
        ):
            tier = "mythic"
            m_idol[ikey] += 1
            m_group[gkey] += 1
            m_cb[ckey] += 1
        elif (
            counts["legendary"] < target_legendary
            and l_idol[ikey] < MAX_LEGENDARY_PER_IDOL
            and l_group[gkey] < MAX_LEGENDARY_PER_GROUP
        ):
            tier = "legendary"
            l_idol[ikey] += 1
            l_group[gkey] += 1
        elif counts["epic"] < target_epic and e_idol[ikey] < MAX_EPIC_PER_IDOL:
            tier = "epic"
            e_idol[ikey] += 1
        elif counts["rare"] < target_rare:
            tier = "rare"
        elif counts["uncommon"] < target_uncommon:
            tier = "uncommon"
        else:
            tier = "common"

        counts[tier] += 1
        item.rarity = tier
        item.score_snapshot["score_total"] = round(item.score_total, 2)
        item.score_snapshot["rarity"] = tier
        item.score_snapshot["balance"] = {
            "mode": "option_b_balanced",
            "s_global": round(sg, 2),
            "r_group": round(rg, 2),
            "s_final": round(item.score_total, 2),
            "global_weight": BALANCE_WEIGHT_GLOBAL,
            "group_weight": BALANCE_WEIGHT_GROUP,
        }

    thresholds = compute_percentile_thresholds([r.score_total for r in results])
    for item in results:
        item.score_snapshot["thresholds_frozen"] = thresholds.to_dict()
    return thresholds
