#!/usr/bin/env python3
"""Selka — Strict official concept-photo fetcher (dbkpop.com WordPress REST API).

Downloads ONLY strictly verified solo concept photos matching both the comeback
gallery and the exact member name into:
    assets/<group_slug>/<comeback_slug>/<idol_slug>.<ext>

Zero generic or wrong-person fallbacks: if a comeback gallery does not contain a
strictly verified solo photo for a member, the card is cleanly left pending.

Usage:
    python3 pipeline/fetch_images.py
    python3 pipeline/fetch_images.py --only-group le-sserafim
    python3 pipeline/fetch_images.py --force
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

PIPELINE_ROOT = Path(__file__).resolve().parent
REPO_ROOT = PIPELINE_ROOT.parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from selka_pipeline.clients.cache import FileCache
from selka_pipeline.clients.dbkpop import DbkpopClient
from selka_pipeline.config import (
    DEFAULT_DATA_FILE,
    DEFAULT_OUTPUT_DIR,
    get_pipeline_env,
)

DEFAULT_ASSETS_DIR = REPO_ROOT / "assets"

EVEIL_CARDS = [
    {
        "group_slug": "blackpink",
        "group_name": "BLACKPINK",
        "stage_name": "Lisa",
        "image_key": "eveil/blackpink-lisa-encore",
        "query_hint": "lalisa",
    },
    {
        "group_slug": "bts",
        "group_name": "BTS",
        "stage_name": "Jungkook",
        "image_key": "eveil/bts-jungkook-daesang",
        "query_hint": "seven",
    },
    {
        "group_slug": "aespa",
        "group_name": "aespa",
        "stage_name": "Karina",
        "image_key": "eveil/aespa-karina-daesang",
        "query_hint": "karina",
    },
]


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

    manifest_entries: list[dict[str, Any]] = []
    used_urls: set[str] = set()
    members_by_group: dict[str, list[str]] = {}
    stats = {
        "downloaded": 0,
        "skipped_existing": 0,
        "missing_visual": 0,
        "error": 0,
    }

    groups = dataset.get("groups", [])
    print("Selka Image Fetcher (dbkpop.com — mode strict solo concept photos)\n")

    for g in groups:
        g_slug = g["slug"]
        g_name = g["name"]
        all_members = [i["stage_name"] for i in g.get("idols", [])]
        members_by_group[g_slug] = all_members

        if args.only_group and g_slug != args.only_group:
            continue

        for cb in g.get("comebacks", []):
            cb_title = cb["title"]
            cb_slug = slugify(cb_title)
            active_members = cb.get("active_members") or all_members
            print(f"=== {g_name} · {cb_title} ({cb['release_date']}) ===")

            try:
                by_member = client.find_comeback_photos_by_member(
                    group_name=g_name,
                    comeback_title=cb_title,
                    release_date=cb["release_date"],
                    active_members=active_members,
                    album_hint=cb.get("dbkpop_album_hint"),
                    pinned_post_ids=cb.get("dbkpop_post_ids"),
                )
            except (urllib.error.URLError, TimeoutError, OSError) as exc:
                print(f"  [ERR] API dbkpop échouée : {exc}")
                stats["error"] += len(active_members)
                continue

            for stage_name in active_members:
                image_key = f"{g_slug}/{cb_slug}/{slugify(stage_name)}"
                existing = existing_raw_asset(args.assets_dir, image_key)
                if existing and not args.force:
                    print(f"  {stage_name:<10} -> EXISTE DÉJÀ ({existing.name})")
                    stats["skipped_existing"] += 1
                    continue

                candidates = by_member.get(stage_name, [])
                if not candidates:
                    print(
                        f"  {stage_name:<10} -> EN ATTENTE (aucune concept photo solo vérifiée sur dbkpop)"
                    )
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
                ext = infer_extension(best.url)
                dest = args.assets_dir / f"{image_key}{ext}"
                try:
                    size_bytes = download_file(best.url, dest, env.wikimedia_user_agent)
                    time.sleep(0.15)
                except (urllib.error.URLError, TimeoutError, OSError) as exc:
                    print(f"  {stage_name:<10} -> ERREUR DOWNLOAD ({exc})")
                    stats["error"] += 1
                    continue

                used_urls.add(best.url)
                stats["downloaded"] += 1
                print(
                    f"  {stage_name:<10} -> OK ({size_bytes // 1024:4d} Ko) | {best.filename}"
                )
                manifest_entries.append(
                    {
                        "group_slug": g_slug,
                        "comeback_title": cb_title,
                        "stage_name": stage_name,
                        "image_key": image_key,
                        "status": "downloaded",
                        "source": "dbkpop",
                        "raw_path": str(dest.relative_to(REPO_ROOT)),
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
                )

    print("\n=== Cartes Éveil (éditorial solo distinct) ===")
    for ev in EVEIL_CARDS:
        g_slug = ev["group_slug"]
        if args.only_group and g_slug != args.only_group:
            continue
        image_key = ev["image_key"]
        existing = existing_raw_asset(args.assets_dir, image_key)
        if existing and not args.force:
            print(f"  {ev['stage_name']:<10} -> EXISTE DÉJÀ ({existing.name})")
            stats["skipped_existing"] += 1
            continue

        candidates = client.find_eveil_photo(
            group_name=ev["group_name"],
            stage_name=ev["stage_name"],
            all_group_members=members_by_group.get(g_slug, [ev["stage_name"]]),
            exclude_urls=used_urls,
            query_hint=ev.get("query_hint"),
        )
        if not candidates:
            print(f"  {ev['stage_name']:<10} -> EN ATTENTE")
            stats["missing_visual"] += 1
            continue

        best = candidates[0]
        dest = args.assets_dir / f"{image_key}{infer_extension(best.url)}"
        try:
            size_bytes = download_file(best.url, dest, env.wikimedia_user_agent)
            time.sleep(0.15)
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            print(f"  {ev['stage_name']:<10} -> ERREUR DOWNLOAD ({exc})")
            stats["error"] += 1
            continue

        used_urls.add(best.url)
        stats["downloaded"] += 1
        print(
            f"  {ev['stage_name']:<10} -> OK ({size_bytes // 1024:4d} Ko) | {best.filename} (post {best.post_slug})"
        )
        manifest_entries.append(
            {
                "group_slug": g_slug,
                "comeback_title": None,
                "stage_name": ev["stage_name"],
                "image_key": image_key,
                "status": "downloaded",
                "source": "dbkpop_eveil",
                "raw_path": str(dest.relative_to(REPO_ROOT)),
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
