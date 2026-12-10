#!/usr/bin/env python3
"""Selka — Strict official concept-photo fetcher (dbkpop.com WordPress REST API).

Downloads ONLY strictly verified solo concept photos matching both the comeback
gallery and the exact member name into:
    assets/<group_slug>/<comeback_slug>/<idol_slug>.<ext>

Uses polite bounded concurrency (4 workers) for fast V1 bulk image downloads.

Usage:
    python3 pipeline/fetch_images.py --input pipeline/data/catalog_v1.json
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import unicodedata
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

PIPELINE_ROOT = Path(__file__).resolve().parent
REPO_ROOT = PIPELINE_ROOT.parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from selka_pipeline.clients.cache import FileCache
from selka_pipeline.clients.dbkpop import DbkpopClient
from selka_pipeline.clients.soompi import SoompiClient
from selka_pipeline.config import (
    DEFAULT_DATA_FILE,
    DEFAULT_OUTPUT_DIR,
    get_pipeline_env,
)

DEFAULT_ASSETS_DIR = REPO_ROOT / "assets"

# Note : Les cartes Iconiques sont 100 % créées sur-mesure à la main (images, GIFs,
# vidéos, designs uniques) et ne passent JAMAIS par le pipeline automatique.


def slugify(value: str) -> str:
    ascii_str = (
        unicodedata.normalize("NFD", value)
        .encode("ascii", "ignore")
        .decode("ascii")
    )
    return re.sub(r"[^a-z0-9]+", "-", ascii_str.lower()).strip("-")


def infer_extension(url: str) -> str:
    lower = url.lower().split("?")[0]
    for ext in (".jpg", ".jpeg", ".png", ".webp"):
        if lower.endswith(ext):
            return ".jpg" if ext == ".jpeg" else ext
    return ".jpg"


def download_file(url: str, dest: Path, user_agent: str) -> int:
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": user_agent,
            "Accept": "image/*,*/*;q=0.8",
        },
    )
    with urllib.request.urlopen(req, timeout=30.0) as resp:
        data = resp.read()
    dest.write_bytes(data)
    return len(data)


def existing_raw_asset(assets_dir: Path, image_key: str) -> Path | None:
    for ext in (".jpg", ".jpeg", ".png", ".webp"):
        candidate = assets_dir / f"{image_key}{ext}"
        if candidate.is_file():
            return candidate
    return None


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Télécharge les vraies concept photos HD par comeback depuis dbkpop.com."
    )
    parser.add_argument("--input", type=Path, default=DEFAULT_DATA_FILE)
    parser.add_argument("--assets-dir", type=Path, default=DEFAULT_ASSETS_DIR)
    parser.add_argument("--only-group", type=str, default=None)
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--no-cache", action="store_true")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    env = get_pipeline_env()
    dataset: dict[str, Any] = json.loads(args.input.read_text(encoding="utf-8"))

    client = DbkpopClient(
        user_agent=env.wikimedia_user_agent,
        cache=FileCache("dbkpop", enabled=not args.no_cache),
    )
    soompi_client = SoompiClient(
        user_agent=env.wikimedia_user_agent,
        cache=FileCache("soompi", enabled=not args.no_cache),
    )

    manifest_entries: list[dict[str, Any]] = []
    download_queue: list[tuple[dict[str, Any], str, Path]] = []
    used_urls: set[str] = set()
    members_by_group: dict[str, list[str]] = {}
    present_group_slugs: set[str] = set()
    stats = {
        "downloaded": 0,
        "skipped_existing": 0,
        "missing_visual": 0,
        "error": 0,
    }

    groups = dataset.get("groups", [])
    print(f"Selka Image Fetcher (dbkpop.com — {len(groups)} groupes, {args.workers} workers)\n")

    # Phase 1: Resolve all exact image URLs from dbkpop (cached)
    for g in groups:
        g_slug = g["slug"]
        g_name = g["name"]
        present_group_slugs.add(g_slug)
        all_members = [i["stage_name"] for i in g.get("idols", [])]
        members_by_group[g_slug] = all_members

        if args.only_group and g_slug != args.only_group:
            continue

        for cb in g.get("comebacks", []):
            cb_title = cb["title"]
            cb_slug = slugify(cb_title)
            active_members = cb.get("active_members") or all_members
            photo_source = cb.get("photo_source") or (
                "soompi" if cb.get("soompi_post_id") else "dbkpop"
            )

            try:
                if photo_source == "soompi" and cb.get("soompi_post_id"):
                    by_member = soompi_client.find_comeback_photos_by_member(
                        soompi_post_id=int(cb["soompi_post_id"]),
                        active_members=active_members,
                    )
                else:
                    by_member = client.find_comeback_photos_by_member(
                        group_name=g_name,
                        comeback_title=cb_title,
                        release_date=cb["release_date"],
                        active_members=active_members,
                        album_hint=cb.get("dbkpop_album_hint"),
                        pinned_post_ids=cb.get("dbkpop_post_ids"),
                    )
            except (urllib.error.URLError, TimeoutError, OSError) as exc:
                print(f"[ERR] {g_name} · {cb_title}: {exc}")
                stats["error"] += len(active_members)
                continue

            for stage_name in active_members:
                image_key = f"{g_slug}/{cb_slug}/{slugify(stage_name)}"
                candidates = by_member.get(stage_name, [])
                existing = existing_raw_asset(args.assets_dir, image_key)

                if not candidates:
                    if existing:
                        stats["skipped_existing"] += 1
                    else:
                        stats["missing_visual"] += 1
                        manifest_entries.append(
                            {
                                "group_slug": g_slug,
                                "comeback_title": cb_title,
                                "stage_name": stage_name,
                                "image_key": image_key,
                                "status": "missing_visual",
                            }
                        )
                    continue

                best = candidates[0]
                used_urls.add(best.url)
                dest = args.assets_dir / f"{image_key}{infer_extension(best.url)}"
                entry = {
                    "group_slug": g_slug,
                    "comeback_title": cb_title,
                    "stage_name": stage_name,
                    "image_key": image_key,
                    "status": "existing" if (existing and not args.force) else "queued",
                    "source": photo_source,
                    "raw_path": str((existing or dest).relative_to(REPO_ROOT)),
                    "selected": {
                        "url": best.url,
                        "filename": best.filename,
                        "post_id": best.post_id,
                        "post_slug": best.post_slug,
                    },
                    "alternatives": [
                        {"url": c.url, "filename": c.filename, "post_id": c.post_id}
                        for c in candidates[1:5]
                    ],
                }
                manifest_entries.append(entry)

                if existing and not args.force:
                    stats["skipped_existing"] += 1
                else:
                    download_queue.append((entry, best.url, dest))

    print(
        f"Résolution terminée : {len(download_queue)} téléchargements en file, "
        f"{stats['skipped_existing']} déjà présents, {stats['missing_visual']} en attente.\n"
    )

    # Phase 2: Bounded parallel download
    completed = 0
    total_dl = len(download_queue)

    def _worker(item: tuple[dict[str, Any], str, Path]) -> tuple[dict[str, Any], int | None, str | None]:
        entry, url, dest = item
        try:
            nbytes = download_file(url, dest, env.wikimedia_user_agent)
            return entry, nbytes, None
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            return entry, None, str(exc)

    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        futures = [pool.submit(_worker, item) for item in download_queue]
        for fut in as_completed(futures):
            entry, nbytes, err = fut.result()
            completed += 1
            if err is not None:
                entry["status"] = "download_error"
                entry["error"] = err
                stats["error"] += 1
                print(f"[{completed:03d}/{total_dl:03d}] ERR  {entry['image_key']} -> {err}")
            else:
                entry["status"] = "downloaded"
                stats["downloaded"] += 1
                if completed % 25 == 0 or completed == total_dl:
                    print(
                        f"[{completed:03d}/{total_dl:03d}] OK   {entry['image_key']} ({(nbytes or 0) // 1024} Ko)"
                    )

    DEFAULT_OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    manifest_path = DEFAULT_OUTPUT_DIR / "image_manifest.json"
    manifest_path.write_text(
        json.dumps({"stats": stats, "entries": manifest_entries}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    print("\n=== Résumé récupération dbkpop.com ===")
    for k, v in stats.items():
        print(f"  {k:<18}: {v}")
    print(f"Manifeste : {manifest_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
