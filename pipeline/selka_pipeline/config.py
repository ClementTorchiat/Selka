from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = PIPELINE_DIR.parent
DEFAULT_DATA_FILE = PIPELINE_DIR / "data" / "sample_groups.json"
DEFAULT_CACHE_DIR = PIPELINE_DIR / "data" / "cache"
DEFAULT_OUTPUT_DIR = PIPELINE_DIR / "data" / "output"

FORMULA_VERSION = "v1.2-balanced"

# GDD Section 4.1 — Weights (Chemin 2: 1 Idol x 1 Comeback)
WEIGHT_I = 0.55
WEIGHT_C = 0.35
WEIGHT_B = 0.10

# Option B balanced hybrid weights: 80% global prestige + 20% intra-group rank
BALANCE_WEIGHT_GLOBAL = 0.80
BALANCE_WEIGHT_GROUP = 0.20

# Option B rarity distribution guardrails
MYTHIC_GLOBAL_FLOOR = 48.0
MYTHIC_MEGA_ICON_THRESHOLD = 68.0
MAX_MYTHIC_PER_GROUP = 6
MAX_MYTHIC_PER_COMEBACK = 2
MAX_LEGENDARY_PER_GROUP = 8
MAX_LEGENDARY_PER_IDOL = 2
MAX_EPIC_PER_IDOL = 4

# GDD Section 4.2 — Normalization bounds
WIKI_LOG_MIN = 4.0      # 10^4 views -> 0 pt
WIKI_LOG_SPAN = 3.0     # 10^7 views -> 100 pts
WIKI_FALLBACK_FACTOR = 0.25

MV_AGE_FLOOR_YEARS = 1.0
MV_AGE_EXPONENT = 0.25  # Fourth-root age dampening: fair to both classics & recent hits
MV_LOG_MIN = 5.0        # 10^5 adjusted views -> 0 pt
MV_LOG_SPAN = 4.0       # 10^9 adjusted views -> 100 pts

# Last.fm listeners logarithmic bounds (calibrated during Step 1 / V1 import)
# 10^3 listeners -> 0 pt, 10^6 listeners -> 100 pts
LASTFM_LOG_MIN = 3.0
LASTFM_LOG_SPAN = 3.0

# GDD Section 3.1 — Target percentile cutoffs (upper tail -> percentile rank)
# Mythic: Top 2% (>= p98), Legendary: Top 8% (>= p92), Epic: Top 20% (>= p80),
# Rare: Top 40% (>= p60), Uncommon: Top 70% (>= p30), Common: < p30
RARITY_ORDER = ("mythic", "legendary", "epic", "rare", "uncommon", "common")
TARGET_PERCENTILES = {
    "mythic": 98.0,
    "legendary": 92.0,
    "epic": 80.0,
    "rare": 60.0,
    "uncommon": 30.0,
}

TARGET_TIER_SHARE = {
    "mythic": "1-2%",
    "legendary": "6% (2-8%)",
    "epic": "12% (8-20%)",
    "rare": "20% (20-40%)",
    "uncommon": "30% (40-70%)",
    "common": "30% (70-100%)",
}


@dataclass(frozen=True)
class RarityThresholds:
    """The 5 frozen numeric cutoffs separating the 6 calculated rarities."""

    mythic: float = 84.0
    legendary: float = 70.0
    epic: float = 58.0
    rare: float = 46.0
    uncommon: float = 32.0

    def to_dict(self) -> dict[str, float]:
        return {
            "mythic": round(self.mythic, 2),
            "legendary": round(self.legendary, 2),
            "epic": round(self.epic, 2),
            "rare": round(self.rare, 2),
            "uncommon": round(self.uncommon, 2),
        }

    @classmethod
    def from_dict(cls, data: dict[str, float]) -> "RarityThresholds":
        return cls(
            mythic=float(data["mythic"]),
            legendary=float(data["legendary"]),
            epic=float(data["epic"]),
            rare=float(data["rare"]),
            uncommon=float(data["uncommon"]),
        )


INDICATIVE_THRESHOLDS = RarityThresholds()


@dataclass(frozen=True)
class PipelineEnv:
    wikimedia_user_agent: str
    youtube_api_key: str
    lastfm_api_key: str


def load_dotenv(env_path: Path | None = None) -> None:
    """Minimal .env loader (no external dependency required)."""
    path = env_path or (REPO_ROOT / ".env")
    if not path.is_file():
        return
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


def get_pipeline_env() -> PipelineEnv:
    load_dotenv()
    return PipelineEnv(
        wikimedia_user_agent=os.environ.get(
            "WIKIMEDIA_USER_AGENT",
            "SelkaTCG/0.1 (https://github.com/selka-tcg; contact@selka.local)",
        ),
        youtube_api_key=os.environ.get("YOUTUBE_API_KEY", "").strip(),
        lastfm_api_key=os.environ.get("LASTFM_API_KEY", "").strip(),
    )
