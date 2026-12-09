from __future__ import annotations

import json
import urllib.parse
import urllib.request
from dataclasses import dataclass

from .cache import FileCache

LASTFM_API_URL = "https://ws.audioscrobbler.com/2.0/"


@dataclass
class LastFmTrackStats:
    artist: str
    track: str
    listeners: int
    playcount: int
    source: str = "lastfm_api"


class LastFmClient:
    """Fetches track listener counts from Last.fm for anti-ad YouTube blending (GDD 4.2.2)."""

    def __init__(
        self,
        api_key: str,
        cache: FileCache | None = None,
        timeout: float = 12.0,
    ) -> None:
        self.api_key = api_key.strip()
        self.cache = cache or FileCache("lastfm", ttl_seconds=86400 * 3)
        self.timeout = timeout

    @property
    def is_configured(self) -> bool:
        return bool(self.api_key)

    def get_track_stats(self, artist: str, track: str) -> LastFmTrackStats | None:
        if not self.is_configured:
            return None

        cache_key = f"{artist.lower()}::{track.lower()}"
        cached = self.cache.get(cache_key)
        if cached is not None:
            if not cached.get("found"):
                return None
            return LastFmTrackStats(
                artist=artist,
                track=track,
                listeners=int(cached["listeners"]),
                playcount=int(cached.get("playcount", 0)),
            )

        params = urllib.parse.urlencode(
            {
                "method": "track.getInfo",
                "artist": artist,
                "track": track,
                "autocorrect": "1",
                "api_key": self.api_key,
                "format": "json",
            }
        )
        url = f"{LASTFM_API_URL}?{params}"
        req = urllib.request.Request(url, headers={"Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=self.timeout) as resp:
            payload = json.loads(resp.read().decode("utf-8"))

        track_data = payload.get("track")
        if not track_data or "listeners" not in track_data:
            self.cache.set(cache_key, {"found": False})
            return None

        listeners = int(track_data["listeners"])
        playcount = int(track_data.get("playcount", 0))
        self.cache.set(
            cache_key,
            {"found": True, "listeners": listeners, "playcount": playcount},
        )
        return LastFmTrackStats(
            artist=artist,
            track=track,
            listeners=listeners,
            playcount=playcount,
        )
