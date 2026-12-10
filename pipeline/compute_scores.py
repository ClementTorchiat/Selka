#!/usr/bin/env python3
"""Selka — Step 1 Prototype: compute_scores.py

Computes factual rarity scores (I, C, B, S) and public JSONB score_snapshots
for K-pop cards (1 Idol x 1 Comeback) according to GDD v1.1.

Examples:
    python3 pipeline/compute_scores.py --offline
    python3 pipeline/compute_scores.py
    python3 pipeline/compute_scores.py --export-json pipeline/data/output/scores.json
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from datetime import date
from pathlib import Path
from typing import Any

# Allow running directly as `python3 pipeline/compute_scores.py` from repo root
PIPELINE_ROOT = Path(__file__).resolve().parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from selka_pipeline.clients.cache import FileCache
from selka_pipeline.clients.deezer import DeezerClient
from selka_pipeline.clients.kprofiles import (
    load_manual_kprofiles_csv,
    resolve_kprofiles_shares,
)
from selka_pipeline.clients.lastfm import LastFmClient
from selka_pipeline.clients.wikimedia import WikimediaClient
from selka_pipeline.clients.youtube import YouTubeClient
from selka_pipeline.config import (
    DEFAULT_DATA_FILE,
    INDICATIVE_THRESHOLDS,
    RarityThresholds,
    get_pipeline_env,
)
from selka_pipeline.formula import (
    CardScoreResult,
    apply_balanced_rarities,
    assign_rarity,
    compute_age_years,
    compute_percentile_thresholds,
    score_card,
)
from selka_pipeline.reporting import (
    export_csv,
    export_json,
    print_distribution_summary,
    print_results_table,
)

YOUTUBE_VIDEOS_API = "https://www.googleapis.com/youtube/v3/videos"
YT_ID_PATTERNS = [
    re.compile(r"youtube\.com/embed/([A-Za-z0-9_-]{11})"),
    re.compile(r"youtube-nocookie\.com/embed/([A-Za-z0-9_-]{11})"),
    re.compile(r"youtube\.com/watch\?v=([A-Za-z0-9_-]{11})"),
    re.compile(r"youtu\.be/([A-Za-z0-9_-]{11})"),
]
JP_EDITION_RE = re.compile(r"\b(jp|japanese)\b", re.IGNORECASE)


def _extract_youtube_ids_from_html(html_text: str) -> list[str]:
    found: list[str] = []
    for pat in YT_ID_PATTERNS:
        for m in pat.finditer(html_text):
            vid = m.group(1)
            if vid not in found:
                found.append(vid)
    return found


def _is_jp_reprint_mismatch(cb_title: str, video_title: str) -> bool:
    """Prevents Japanese-edition reprints (e.g. 'Kill This Love JP Ver.') from inheriting
    the original Korean MV's massive view count unless the video itself is the JP MV.
    """
    if not JP_EDITION_RE.search(cb_title):
        return False
    vt = video_title.lower()
    return not (
        JP_EDITION_RE.search(vt)
        or "jp ver" in vt
        or "japanese" in vt
        or "日本語" in video_title
    )


def _batch_fetch_yt_raw(
    video_ids: list[str],
    api_key: str,
    cache: FileCache,
) -> dict[str, dict[str, Any]]:
    results: dict[str, dict[str, Any]] = {}
    missing: list[str] = []
    for vid in dict.fromkeys(video_ids):
        cached = cache.get(f"yt_vid:{vid}")
        if cached is not None:
            results[vid] = cached
        else:
            missing.append(vid)

    if api_key and missing:
        for i in range(0, len(missing), 50):
            chunk = missing[i : i + 50]
            params = urllib.parse.urlencode(
                {"part": "statistics,snippet", "id": ",".join(chunk), "key": api_key}
            )
            req = urllib.request.Request(
                f"{YOUTUBE_VIDEOS_API}?{params}",
                headers={"Accept": "application/json"},
            )
            try:
                with urllib.request.urlopen(req, timeout=15.0) as resp:
                    payload = json.loads(resp.read().decode("utf-8"))
            except (urllib.error.URLError, TimeoutError, OSError) as exc:
                print(f"[WARN] YouTube videos.list lot échoué ({exc}).")
                continue
            seen: set[str] = set()
            for item in payload.get("items", []):
                vid = str(item["id"])
                seen.add(vid)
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
                if vid not in seen:
                    empty = {"viewCount": 0, "title": "", "channelTitle": ""}
                    cache.set(f"yt_vid:{vid}", empty)
                    results[vid] = empty
    return results


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Calcule les scores de rareté Selka (I, C, B, S) sur un lot de groupes."
    )
    parser.add_argument(
        "--input",
        type=Path,
        default=DEFAULT_DATA_FILE,
        help=f"Fichier JSON des groupes/comebacks (défaut: {DEFAULT_DATA_FILE})",
    )
    parser.add_argument(
        "--kprofiles-csv",
        type=Path,
        default=None,
        help="CSV optionnel de secours KProfiles (group_slug,stage_name,votes_or_share)",
    )
    parser.add_argument(
        "--thresholds-file",
        type=Path,
        default=None,
        help="Fichier JSON de seuils figés à utiliser au lieu des seuils indicatifs",
    )
    parser.add_argument(
        "--offline",
        action="store_true",
        help="Mode hors-ligne : utilise uniquement les données de fallback du fichier JSON",
    )
    parser.add_argument(
        "--no-cache",
        action="store_true",
        help="Désactive la lecture/écriture du cache local API",
    )
    parser.add_argument(
        "--reference-date",
        type=str,
        default=None,
        help="Date de référence YYYY-MM-DD pour l'âge des MV (défaut: date du JSON ou aujourd'hui)",
    )
    parser.add_argument(
        "--export-json",
        type=Path,
        default=None,
        help="Chemin d'export JSON (incluant score_snapshot complet)",
    )
    parser.add_argument(
        "--export-csv",
        type=Path,
        default=None,
        help="Chemin d'export CSV pour analyse dans un tableur",
    )
    parser.add_argument(
        "--save-thresholds",
        type=Path,
        default=None,
        help="Enregistre les 5 seuils calculés par percentiles dans un fichier JSON",
    )
    parser.add_argument(
        "--use-percentiles",
        action="store_true",
        help="Applique la répartition équilibrée Option B (ou percentiles bruts avec --no-balanced)",
    )
    parser.add_argument(
        "--no-balanced",
        action="store_true",
        help="Désactive l'équilibrage Option B (80% global + 20% rang groupe + plafonds Mythique/era)",
    )
    return parser.parse_args()


def load_thresholds(path: Path | None) -> RarityThresholds:
    if path is None:
        return INDICATIVE_THRESHOLDS
    data = json.loads(path.read_text(encoding="utf-8"))
    return RarityThresholds.from_dict(data)


def run_pipeline(args: argparse.Namespace) -> list[CardScoreResult]:
    dataset: dict[str, Any] = json.loads(args.input.read_text(encoding="utf-8"))
    groups: list[dict[str, Any]] = dataset.get("groups", [])

    if args.reference_date:
        ref_date = date.fromisoformat(args.reference_date)
    elif dataset.get("reference_date"):
        ref_date = date.fromisoformat(dataset["reference_date"])
    else:
        ref_date = date.today()

    env = get_pipeline_env()
    use_cache = not args.no_cache
    thresholds = load_thresholds(args.thresholds_file)

    wiki_client = WikimediaClient(
        user_agent=env.wikimedia_user_agent,
        cache=FileCache("wikimedia", enabled=use_cache),
    )
    yt_cache = FileCache("youtube", enabled=use_cache)
    soompi_cache = FileCache("soompi", enabled=use_cache)
    dbkpop_cache = FileCache("dbkpop", enabled=use_cache)
    yt_client = YouTubeClient(
        api_key=env.youtube_api_key,
        cache=yt_cache,
    )
    deezer_client = DeezerClient(
        user_agent=env.wikimedia_user_agent,
        cache=FileCache("deezer", enabled=use_cache),
    )
    lfm_client = LastFmClient(
        api_key=env.lastfm_api_key,
        cache=FileCache("lastfm", enabled=use_cache),
    )

    manual_kprofiles = (
        load_manual_kprofiles_csv(args.kprofiles_csv) if args.kprofiles_csv else {}
    )

    mode_label = "OFFLINE (fallback)" if args.offline else "LIVE"
    print(f"Selka Scoring Pipeline — Mode: {mode_label} | Date réf: {ref_date.isoformat()}")
    if not args.offline:
        print(
            f"  APIs actives : Wikimedia=ON | "
            f"YouTube={'ON' if yt_client.is_configured else 'CACHE/FALLBACK'} | "
            f"Deezer=ON (public) | "
            f"Last.fm={'ON' if lfm_client.is_configured else 'OFF'}"
        )
    print()

    # Resolve real YouTube MV stats from:
    #   1) Verified `cb_mv_resolved:<group_slug>:<comeback_title>` cache entries
    #   2) Embedded official YouTube MV IDs in cached Soompi/dbkpop posts + `youtube_mv_id`
    # Batched at 50 IDs/call via `videos.list` (0 extra quota when cached!).
    cb_candidates: dict[tuple[str, str], list[str]] = {}
    all_video_ids: list[str] = []
    best_yt_by_cb: dict[tuple[str, str], dict[str, Any]] = {}

    if not args.offline:
        for g in groups:
            g_slug = g["slug"]
            for cb in g.get("comebacks", []):
                cb_title = cb["title"]
                key = (g_slug, cb_title)
                resolved = yt_cache.get(f"cb_mv_resolved:{g_slug}:{cb_title}")
                if (
                    isinstance(resolved, dict)
                    and (resolved.get("viewCount") or 0) > 0
                    and not _is_jp_reprint_mismatch(cb_title, str(resolved.get("title", "")))
                ):
                    best_yt_by_cb[key] = resolved
                    continue

                cands: list[str] = []
                if cb.get("youtube_mv_id"):
                    cands.append(str(cb["youtube_mv_id"]))
                sp_id = cb.get("soompi_post_id")
                if sp_id:
                    p = soompi_cache.get(
                        f"posts/{sp_id}?_fields=id%2Cdate%2Cslug%2Ctitle%2Ccontent"
                    )
                    if p:
                        for vid in _extract_youtube_ids_from_html(
                            p.get("content", {}).get("rendered", "") or ""
                        ):
                            if vid not in cands:
                                cands.append(vid)
                for dp_id in cb.get("dbkpop_post_ids") or []:
                    p = dbkpop_cache.get(
                        f"posts/{dp_id}?_fields=id%2Cdate%2Cslug%2Ctitle%2Ccontent"
                    )
                    if p:
                        for vid in _extract_youtube_ids_from_html(
                            p.get("content", {}).get("rendered", "") or ""
                        ):
                            if vid not in cands:
                                cands.append(vid)
                cands = cands[:3]
                cb_candidates[key] = cands
                all_video_ids.extend(cands)

        yt_raw_stats = _batch_fetch_yt_raw(
            all_video_ids,
            env.youtube_api_key if yt_client.is_configured else "",
            yt_cache,
        )
        for (g_slug, cb_title), vids in cb_candidates.items():
            best: dict[str, Any] | None = None
            for vid in vids:
                st = yt_raw_stats.get(vid)
                if not st or (st.get("viewCount") or 0) <= 0:
                    continue
                if _is_jp_reprint_mismatch(cb_title, str(st.get("title", ""))):
                    continue
                tl = str(st.get("title", "")).lower()
                is_teaser = "teaser" in tl and "mv" not in tl.replace("mv teaser", "")
                eff = st["viewCount"] * (0.25 if is_teaser else 1.0)
                if best is None or eff > best["_eff"]:
                    best = {
                        **st,
                        "videoId": vid,
                        "source": "youtube_api",
                        "_eff": eff,
                    }
            if best:
                best_yt_by_cb[(g_slug, cb_title)] = best

    results: list[CardScoreResult] = []

    for group in groups:
        group_slug = group["slug"]
        group_name = group["name"]
        idols_by_name = {idol["stage_name"]: idol for idol in group.get("idols", [])}

        # 1. Group Wikipedia views (for fallback calculation on idols without dedicated pages)
        group_wiki_views: float | None = group.get("fallback_group_wiki_views")
        group_wiki_source = "dataset_fallback"
        group_en_canonical: str | None = group.get("wiki_en_slug")
        group_ko_canonical: str | None = group.get("wiki_ko_slug")
        if not args.offline:
            try:
                gw = wiki_client.get_annualized_views(
                    group.get("wiki_en_slug"),
                    group.get("wiki_ko_slug"),
                    reference_date=ref_date,
                )
                if gw is not None and gw.annualized_views > 0:
                    group_wiki_views = gw.annualized_views
                    group_wiki_source = gw.source
                    group_en_canonical = gw.resolved_en_slug or group_en_canonical
                    group_ko_canonical = gw.resolved_ko_slug or group_ko_canonical
            except (urllib.error.URLError, TimeoutError, OSError) as exc:
                print(
                    f"[WARN] Wikimedia groupe {group_name} échoué ({exc}), fallback utilisé."
                )

        # 2. Fetch individual idol Wikipedia views once per idol
        idol_wiki_map: dict[str, tuple[float | None, str]] = {}
        for stage_name, idol in idols_by_name.items():
            views: float | None = idol.get("fallback_wiki_views")
            source = "dataset_fallback" if views is not None else f"group_fallback:{group_wiki_source}"
            if not args.offline and (idol.get("wiki_en_slug") or idol.get("wiki_ko_slug")):
                try:
                    iw = wiki_client.get_annualized_views(
                        idol.get("wiki_en_slug"),
                        idol.get("wiki_ko_slug"),
                        reference_date=ref_date,
                        exclude_en_slug=group_en_canonical,
                        exclude_ko_slug=group_ko_canonical,
                    )
                    if iw is not None and iw.annualized_views > 0:
                        views = iw.annualized_views
                        source = iw.source
                    else:
                        views = None
                        source = f"group_fallback:{group_wiki_source}"
                except (urllib.error.URLError, TimeoutError, OSError) as exc:
                    print(
                        f"[WARN] Wikimedia idol {stage_name} ({group_name}) échoué ({exc}), fallback utilisé."
                    )
            idol_wiki_map[stage_name] = (views, source)

        # 3. Raw KProfiles votes/shares from dataset
        dataset_votes = {
            idol["stage_name"]: float(idol["kprofiles_votes"])
            for idol in group.get("idols", [])
            if idol.get("kprofiles_votes") is not None
        }

        # 4. Score each comeback x active member
        for comeback in group.get("comebacks", []):
            cb_title = comeback["title"]
            active_members: list[str] = comeback.get("active_members") or list(
                idols_by_name.keys()
            )
            release_dt = date.fromisoformat(comeback["release_date"])
            age_years = compute_age_years(release_dt, reference_date=ref_date)

            # Real YouTube MV views (from verified Soompi/dbkpop/API cache)
            yt_info = best_yt_by_cb.get((group_slug, cb_title))
            if yt_info and (yt_info.get("viewCount") or 0) > 0:
                mv_views = float(yt_info["viewCount"])
                yt_source = str(yt_info.get("source") or "youtube_api")
                yt_mv_id = yt_info.get("videoId") or comeback.get("youtube_mv_id")
                yt_mv_title = str(yt_info.get("title") or "") or None
            else:
                mv_views = float(comeback.get("fallback_mv_views") or 0)
                yt_source = "dataset_fallback"
                yt_mv_id = comeback.get("youtube_mv_id")
                yt_mv_title = None

            # Real Deezer public streaming rank (0 API key, cached)
            deezer_rank: int | None = None
            deezer_score: float | None = None
            deezer_source = "unavailable"
            deezer_track_title: str | None = None
            if not args.offline and not JP_EDITION_RE.search(cb_title):
                try:
                    dz = deezer_client.find_comeback_popularity(group_name, cb_title)
                    if dz is not None and dz.rank > 0:
                        deezer_rank = int(dz.rank)
                        deezer_score = float(dz.score_0_100)
                        deezer_source = "deezer_api"
                        deezer_track_title = dz.title
                except (urllib.error.URLError, TimeoutError, OSError):
                    pass

            # Last.fm listeners (optional legacy blend if key is set)
            lastfm_listeners: float | None = comeback.get("fallback_lastfm_listeners")
            lastfm_source = "dataset_fallback" if lastfm_listeners is not None else "unavailable"
            if not args.offline and lfm_client.is_configured:
                try:
                    lfm = lfm_client.get_track_stats(
                        comeback.get("lastfm_artist") or group_name,
                        comeback.get("lastfm_track") or cb_title,
                    )
                    if lfm is not None and lfm.listeners > 0:
                        lastfm_listeners = float(lfm.listeners)
                        lastfm_source = lfm.source
                except (urllib.error.URLError, TimeoutError, OSError) as exc:
                    print(
                        f"[WARN] Last.fm {group_name} - {cb_title} échoué ({exc})."
                    )

            # KProfiles shares strictly normalized across active comeback members
            shares, kp_source = resolve_kprofiles_shares(
                group_slug=group_slug,
                active_members=active_members,
                dataset_votes_or_shares=dataset_votes,
                manual_csv_overrides=manual_kprofiles,
            )

            for stage_name in active_members:
                idol_views, wiki_src = idol_wiki_map.get(
                    stage_name, (None, f"group_fallback:{group_wiki_source}")
                )
                card_res = score_card(
                    group_slug=group_slug,
                    group_name=group_name,
                    comeback_title=cb_title,
                    stage_name=stage_name,
                    active_member_count=len(active_members),
                    kprofiles_share=shares[stage_name],
                    kprofiles_source=kp_source,
                    idol_wiki_views_annual=idol_views,
                    group_wiki_views_annual=group_wiki_views,
                    wiki_source=wiki_src,
                    mv_views=mv_views,
                    mv_age_years=age_years,
                    youtube_source=yt_source,
                    youtube_mv_id=yt_mv_id,
                    youtube_mv_title=yt_mv_title,
                    deezer_rank=deezer_rank,
                    deezer_score=deezer_score,
                    deezer_source=deezer_source,
                    deezer_track_title=deezer_track_title,
                    lastfm_listeners=lastfm_listeners,
                    lastfm_source=lastfm_source,
                    thresholds=thresholds,
                )
                results.append(card_res)

    if args.use_percentiles and not args.no_balanced:
        percentile_thresholds = apply_balanced_rarities(results)
    else:
        percentile_thresholds = compute_percentile_thresholds(
            [r.score_total for r in results]
        )
        if args.use_percentiles:
            for r in results:
                frozen_rarity = assign_rarity(r.score_total, percentile_thresholds)
                r.rarity = frozen_rarity
                r.score_snapshot["rarity"] = frozen_rarity
                r.score_snapshot["thresholds_frozen"] = percentile_thresholds.to_dict()

    mythic_groups = Counter(r.group_name for r in results if r.rarity == "mythic")
    legendary_groups = Counter(r.group_name for r in results if r.rarity == "legendary")
    print(
        f"Répartition finale ({len(results)} cartes) — "
        f"Mythiques : {sum(mythic_groups.values())} ({len(mythic_groups)} groupes) | "
        f"Légendaires : {sum(legendary_groups.values())} ({len(legendary_groups)} groupes)"
    )
    print(f"  Groupes Mythiques : {dict(mythic_groups.most_common())}\n")

    print_results_table(results, percentile_thresholds=percentile_thresholds)
    print_distribution_summary(results, "Seuils indicatifs GDD", thresholds)
    print_distribution_summary(
        results, "Seuils percentiles figés V1", percentile_thresholds
    )

    if args.export_json:
        export_json(results, args.export_json, thresholds, percentile_thresholds)
        print(f"\nExport JSON écrit dans : {args.export_json}")

    if args.export_csv:
        export_csv(results, args.export_csv)
        print(f"Export CSV écrit dans  : {args.export_csv}")

    if args.save_thresholds:
        args.save_thresholds.parent.mkdir(parents=True, exist_ok=True)
        args.save_thresholds.write_text(
            json.dumps(percentile_thresholds.to_dict(), indent=2), encoding="utf-8"
        )
        print(f"Seuils figés enregistrés dans : {args.save_thresholds}")

    return results


def main() -> int:
    args = parse_args()
    run_pipeline(args)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
