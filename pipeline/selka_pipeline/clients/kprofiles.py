from __future__ import annotations

import csv
from pathlib import Path
from typing import Mapping, Sequence

from ..formula import normalize_kprofiles_shares


def load_manual_kprofiles_csv(csv_path: Path) -> dict[str, dict[str, float]]:
    """Loads optional manual KProfiles override CSV with columns:
    group_slug,stage_name,votes_or_share
    """
    if not csv_path.is_file():
        return {}
    by_group: dict[str, dict[str, float]] = {}
    with csv_path.open("r", encoding="utf-8", newline="") as fh:
        reader = csv.DictReader(fh)
        for row in reader:
            g = (row.get("group_slug") or "").strip()
            m = (row.get("stage_name") or "").strip()
            v = row.get("votes_or_share")
            if g and m and v is not None:
                by_group.setdefault(g, {})[m] = float(v)
    return by_group


def resolve_kprofiles_shares(
    *,
    group_slug: str,
    active_members: Sequence[str],
    dataset_votes_or_shares: Mapping[str, float] | None = None,
    manual_csv_overrides: Mapping[str, Mapping[str, float]] | None = None,
) -> tuple[dict[str, float], str]:
    """Resolves normalized KProfiles shares strictly across active comeback members.
    Priority: manual CSV override -> dataset votes/shares -> uniform 1/N neutral fallback.
    """
    if manual_csv_overrides and group_slug in manual_csv_overrides:
        shares = normalize_kprofiles_shares(
            manual_csv_overrides[group_slug], active_members
        )
        return shares, "kprofiles_manual_csv"

    if dataset_votes_or_shares:
        shares = normalize_kprofiles_shares(dataset_votes_or_shares, active_members)
        return shares, "kprofiles_dataset"

    uniform = normalize_kprofiles_shares({}, active_members)
    return uniform, "uniform_fallback"
