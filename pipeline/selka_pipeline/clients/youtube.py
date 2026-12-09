from __future__ import annotations

import json
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Sequence

from .cache import FileCache

YOUTUBE_VIDEOS_URL = "https://www.googleapis.com/youtube/v3/videos"
MAX_BATCH_SIZE = 50


@dataclass
class YouTubeVideoStats:
    video_id: str
    view_count: int
    published_at: str | None
    title: str | None
    source: str = "youtube_api"


class YouTubeClient:
    """Batched YouTube Data API v3 client (up to 50 MVs per request, GDD 9.2)."""

    def __init__(
        self,
        api_key: str,
        cache: FileCache | None = None,
        timeout: float = 12.0,
    ) -> None:
        self.api_key = api_key.strip()
        self.cache = cache or FileCache("youtube", ttl_seconds=86400)
        self.timeout = timeout

    @property
    def is_configured(self) -> bool:
        return bool(self.api_key)

    def fetch_videos(self, video_ids: Sequence[str]) -> dict[str, YouTubeVideoStats]:
        if not self.is_configured:
            return {}

        results: dict[str, YouTubeVideoStats] = {}
        missing: list[str] = []

        for vid in dict.fromkeys(v for v in video_ids if v):
            cached = self.cache.get(vid)
            if cached is not None:
                results[vid] = YouTubeVideoStats(
                    video_id=vid,
                    view_count=int(cached["view_count"]),
                    published_at=cached.get("published_at"),
                    title=cached.get("title"),
                )
            else:
                missing.append(vid)

        for i in range(0, len(missing), MAX_BATCH_SIZE):
            batch = missing[i : i + MAX_BATCH_SIZE]
            params = urllib.parse.urlencode(
                {
                    "part": "statistics,snippet",
                    "id": ",".join(batch),
                    "key": self.api_key,
                }
            )
            url = f"{YOUTUBE_VIDEOS_URL}?{params}"
            req = urllib.request.Request(url, headers={"Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                payload = json.loads(resp.read().decode("utf-8"))

            for item in payload.get("items", []):
                vid = item["id"]
                stats = item.get("statistics", {})
                snippet = item.get("snippet", {})
                view_count = int(stats.get("viewCount", 0))
                published_at = snippet.get("publishedAt")
                title = snippet.get("title")
                self.cache.set(
                    vid,
                    {
                        "view_count": view_count,
                        "published_at": published_at,
                        "title": title,
                    },
                )
                results[vid] = YouTubeVideoStats(
                    video_id=vid,
                    view_count=view_count,
                    published_at=published_at,
                    title=title,
                )

        return results
