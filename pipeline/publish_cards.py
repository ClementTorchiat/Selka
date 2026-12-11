#!/usr/bin/env python3
"""Selka — Card Image Publisher (GDD Section 8.1 & 9.3).

Converts raw images in assets/<image_key>.<ext> into portrait-cropped 2:3 WebP
photocards (500x750) + thumbnails (250x375), using concurrent workers for fast
V1 bulk publishing.

Usage:
    pipeline/.venv/bin/python3 pipeline/publish_cards.py
"""

from __future__ import annotations

import argparse
import json
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

from PIL import Image, ImageFile, ImageOps

ImageFile.LOAD_TRUNCATED_IMAGES = True

PIPELINE_ROOT = Path(__file__).resolve().parent
REPO_ROOT = PIPELINE_ROOT.parent
DEFAULT_ASSETS_DIR = REPO_ROOT / "assets"
DEFAULT_PUBLIC_CARDS_DIR = REPO_ROOT / "web" / "public" / "cards"

CARD_SIZE = (500, 750)       # Exact 2:3 ratio (GDD 8.1)
THUMB_SIZE = (250, 375)      # Miniature 2:3
TARGET_RATIO = CARD_SIZE[0] / CARD_SIZE[1]
VALID_EXTS = {".jpg", ".jpeg", ".png", ".webp"}


def portrait_crop_2_3(img: Image.Image, top_anchor: float = 0.16) -> Image.Image:
    """Crops an image to exact 2:3 aspect ratio.
    - Landscape / wider images: centered horizontally, full height preserved.
    - Taller portrait images: anchored near the top (top_anchor=0.16) so idol
      faces and heads are never clipped.
    """
    img = ImageOps.exif_transpose(img).convert("RGB")
    w, h = img.size
    current_ratio = w / h

    if abs(current_ratio - TARGET_RATIO) < 0.005:
        return img

    if current_ratio > TARGET_RATIO:
        new_w = int(round(h * TARGET_RATIO))
        left = max(0, (w - new_w) // 2)
        return img.crop((left, 0, left + new_w, h))

    new_h = int(round(w / TARGET_RATIO))
    excess = max(0, h - new_h)
    top = int(round(excess * top_anchor))
    return img.crop((0, top, w, top + new_h))


def publish_image(
    src: Path,
    dest_full: Path,
    dest_thumb: Path,
    quality: int = 84,
) -> tuple[int, int]:
    dest_full.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(src) as im:
        cropped = portrait_crop_2_3(im)
        full_img = cropped.resize(CARD_SIZE, Image.Resampling.LANCZOS)
        thumb_img = cropped.resize(THUMB_SIZE, Image.Resampling.LANCZOS)

        full_img.save(dest_full, format="WEBP", quality=quality, method=6)
        thumb_img.save(dest_thumb, format="WEBP", quality=80, method=6)

    return dest_full.stat().st_size, dest_thumb.stat().st_size


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Convertit assets/ en cartes WebP 2:3 (500x750 + miniature 250x375)."
    )
    parser.add_argument("--assets-dir", type=Path, default=DEFAULT_ASSETS_DIR)
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_PUBLIC_CARDS_DIR)
    parser.add_argument("--quality", type=int, default=84)
    parser.add_argument("--workers", type=int, default=6)
    parser.add_argument("--force", action="store_true")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    if not args.assets_dir.is_dir():
        print(f"Dossier assets introuvable : {args.assets_dir}", file=sys.stderr)
        return 1

    raw_files = sorted(
        p for p in args.assets_dir.rglob("*") if p.is_file() and p.suffix.lower() in VALID_EXTS
    )
    if not raw_files:
        print("Aucune image brute trouvée dans assets/. Lance d'abord fetch_images.py.")
        return 0

    published: list[str] = []
    total_full_bytes = 0
    total_thumb_bytes = 0
    skipped = 0
    errors = 0

    tasks: list[tuple[str, Path, Path, Path]] = []
    for src in raw_files:
        rel = src.relative_to(args.assets_dir)
        image_key = str(rel.with_suffix("")).replace("\\", "/")
        dest_full = args.out_dir / f"{image_key}.webp"
        dest_thumb = args.out_dir / f"{image_key}_thumb.webp"
        if not args.force and dest_full.is_file() and dest_thumb.is_file():
            published.append(image_key)
            total_full_bytes += dest_full.stat().st_size
            total_thumb_bytes += dest_thumb.stat().st_size
            skipped += 1
            continue
        tasks.append((image_key, src, dest_full, dest_thumb))

    print(
        f"Selka WebP Publisher — {len(tasks)} à convertir, {skipped} déjà à jour ({args.workers} workers)"
    )

    def _job(item: tuple[str, Path, Path, Path]) -> tuple[str, int, int, str | None]:
        key, src, full_p, thumb_p = item
        try:
            fb, tb = publish_image(src, full_p, thumb_p, quality=args.quality)
            return key, fb, tb, None
        except Exception as exc:
            return key, 0, 0, str(exc)

    done = 0
    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        futures = [pool.submit(_job, t) for t in tasks]
        for fut in as_completed(futures):
            key, fb, tb, err = fut.result()
            done += 1
            if err:
                errors += 1
                print(f"[ERR] {key}: {err}")
            else:
                published.append(key)
                total_full_bytes += fb
                total_thumb_bytes += tb
                if done % 40 == 0 or done == len(tasks):
                    print(f"[{done:03d}/{len(tasks):03d}] OK {key} ({fb / 1024:.1f} Ko)")

    published.sort()
    args.out_dir.mkdir(parents=True, exist_ok=True)
    index_path = args.out_dir / "_published.json"
    index_path.write_text(
        json.dumps({"count": len(published), "keys": published}, indent=2),
        encoding="utf-8",
    )

    avg_kb = (total_full_bytes / max(1, len(published))) / 1024
    print(
        f"\nPublié : {len(published)} cartes WebP 500x750 "
        f"(moyenne {avg_kb:.1f} Ko/carte, total {(total_full_bytes + total_thumb_bytes) / (1024 * 1024):.1f} Mo, erreurs={errors})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
