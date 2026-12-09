#!/usr/bin/env python3
"""Publishes a single raw card image to 2:3 WebP (500x750 + 250x375 thumb)
with a customizable vertical top_anchor (0.0 = top, 0.5 = center, 1.0 = bottom).
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from PIL import Image

PIPELINE_ROOT = Path(__file__).resolve().parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from publish_cards import CARD_SIZE, THUMB_SIZE, portrait_crop_2_3


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--src", type=Path, required=True)
    parser.add_argument("--out-full", type=Path, required=True)
    parser.add_argument("--out-thumb", type=Path, required=True)
    parser.add_argument("--top-anchor", type=float, default=0.16)
    parser.add_argument("--quality", type=int, default=84)
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    anchor = max(0.0, min(1.0, args.top_anchor))

    args.out_full.parent.mkdir(parents=True, exist_ok=True)
    args.out_thumb.parent.mkdir(parents=True, exist_ok=True)

    with Image.open(args.src) as im:
        cropped = portrait_crop_2_3(im, top_anchor=anchor)
        full_img = cropped.resize(CARD_SIZE, Image.Resampling.LANCZOS)
        thumb_img = cropped.resize(THUMB_SIZE, Image.Resampling.LANCZOS)
        full_img.save(args.out_full, format="WEBP", quality=args.quality, method=6)
        thumb_img.save(args.out_thumb, format="WEBP", quality=80, method=6)

    result = {
        "ok": True,
        "fullBytes": args.out_full.stat().st_size,
        "thumbBytes": args.out_thumb.stat().st_size,
        "topAnchor": anchor,
    }
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
