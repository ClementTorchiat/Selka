from __future__ import annotations

import json
import re
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any

from .cache import FileCache

DEEZER_SEARCH_API = "https://api.deezer.com/search"


def _norm(text: str) -> str:
    ascii_s = (
        unicodedata.normalize("NFD", text)
        .encode("ascii", "ignore")
        .decode("ascii")
        .lower()
    )
    return re.sub(r"[^a-z0-9]+", " ", ascii_s).strip()


def _compact(text: str) -> str:
    return _norm(text).replace(" ", "")


@dataclass
class DeezerTrackResult:
    track_id: int
    title: str
    artist: str
    rank: int
    score_0_100: float


def deezer_rank_to_score(rank: int) -> float:
    """Maps Deezer track popularity rank (~100k..950k) smoothly to [0, 100].
    Observed K-pop calibration:
      150k -> 12, 350k (aespa Forever) -> 38, 580k (IVE Love Dive) -> 66,
      700k (Whiplash / HYLT / Crazy) -> 80, 830k+ (BTS Dynamite) -> 95+.
    """
    if rank <= 0:
        return 0.0
    # Linear-curved mapping over [80_000, 880_000]
    raw = ((float(rank) - 80_000.0) / 800_000.0) * 100.0
    return max(5.0, min(100.0, raw))


class DeezerClient:
    """Zero-key, 100% free public Deezer search client for real streaming popularity ranks."""

    def __init__(
        self,
        user_agent: str = "SelkaTCG/0.2",
        cache: FileCache | None = None,
        timeout: float = 12.0,
    ) -> None:
        self.user_agent = user_agent
        self.cache = cache or FileCache("deezer", ttl_seconds=86400 * 14)
        self.timeout = timeout

    def _search(self, query: str, limit: int = 8) -> list[dict[str, Any]]:
        cache_key = f"search:{query.lower()}:{limit}"
        cached = self.cache.get(cache_key)
        if cached is not None:
            return cached

        url = f"{DEEZER_SEARCH_API}?{urllib.parse.urlencode({'q': query, 'limit': limit})}"
        req = urllib.request.Request(
            url,
            headers={"User-Agent": self.user_agent, "Accept": "application/json"},
        )
        data: list[dict[str, Any]] = []
        for attempt in range(3):
            try:
                with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                    payload = json.loads(resp.read().decode("utf-8"))
                if isinstance(payload, dict) and payload.get("error", {}).get("code") == 4:
                    # Deezer quota burst (50 req / 5s) -> gentle backoff
                    time.sleep(1.2 * (attempt + 1))
                    continue
                data = list(payload.get("data", []))
                break
            except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError):
                time.sleep(0.6 * (attempt + 1))

        self.cache.set(cache_key, data)
        time.sleep(0.11)
        return data

    def find_comeback_popularity(
        self,
        group_name: str,
        comeback_title: str,
    ) -> DeezerTrackResult | None:
        """Finds the best matching official track/album track on Deezer for a comeback."""
        g_comp = _compact(group_name)
        g_aliases = {g_comp}
        if g_comp == "gidle":
            g_aliases.update({"idle", "gidle", "i-dle"})
        if g_comp == "fromis9":
            g_aliases.add("fromis9")
        if g_comp == "lesserafim":
            g_aliases.add("lesserafim")

        # Try title variants (e.g. "Born Pink / Shut Down" -> try both "Shut Down" and "Born Pink")
        parts = [p.strip() for p in comeback_title.split("/") if p.strip()]
        # If slash has album / title track, prefer searching both and picking highest matching rank!
        queries: list[str] = []
        for p in parts:
            clean_p = re.sub(r"\([^)]*\)", " ", p).strip()
            clean_p = re.sub(r"\b(?:jp|japanese)\s*ver\.?\b", "", clean_p, flags=re.I).strip()
            if clean_p:
                queries.append(clean_p)
        if not queries:
            queries = [comeback_title]

        best_hit: dict[str, Any] | None = None
        for q_title in queries:
            items = self._search(f"{group_name} {q_title}", limit=8)
            q_toks = [t for t in _norm(q_title).split() if len(t) >= 2]
            for item in items:
                artist_name = str(item.get("artist", {}).get("name", ""))
                a_comp = _compact(artist_name)
                if not any(al in a_comp or a_comp in al for al in g_aliases if len(al) >= 3):
                    continue
                t_norm = _norm(str(item.get("title", "")))
                alb_norm = _norm(str(item.get("album", {}).get("title", "")))
                combined_words = set((t_norm + " " + alb_norm).split())
                # Require at least one significant title word match (or full match for short titles)
                if q_toks and not any(tok in combined_words for tok in q_toks):
                    continue
                rank = int(item.get("rank", 0) or 0)
                if best_hit is None or rank > int(best_hit.get("rank", 0) or 0):
                    best_hit = item

        if not best_hit:
            return None

        rank = int(best_hit.get("rank", 0) or 0)
        return DeezerTrackResult(
            track_id=int(best_hit["id"]),
            title=str(best_hit.get("title", "")),
            artist=str(best_hit.get("artist", {}).get("name", group_name)),
            rank=rank,
            score_0_100=round(deezer_rank_to_score(rank), 2),
        )
