from __future__ import annotations

import hashlib
import json
import time
from pathlib import Path
from typing import Any

from ..config import DEFAULT_CACHE_DIR


class FileCache:
    """Simple JSON file cache with TTL to avoid hammering public APIs."""

    def __init__(
        self,
        namespace: str,
        cache_dir: Path = DEFAULT_CACHE_DIR,
        ttl_seconds: int = 86400 * 7,
        enabled: bool = True,
    ) -> None:
        self.namespace = namespace
        self.cache_dir = cache_dir
        self.ttl_seconds = ttl_seconds
        self.enabled = enabled
        if self.enabled:
            self.cache_dir.mkdir(parents=True, exist_ok=True)

    def _path_for(self, key: str) -> Path:
        digest = hashlib.sha256(key.encode("utf-8")).hexdigest()[:16]
        safe_prefix = "".join(c if c.isalnum() or c in "-_" else "_" for c in key)[:40]
        return self.cache_dir / f"{self.namespace}__{safe_prefix}__{digest}.json"

    def get(self, key: str) -> Any | None:
        if not self.enabled:
            return None
        path = self._path_for(key)
        if not path.is_file():
            return None
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None
        cached_at = float(payload.get("cached_at", 0))
        if time.time() - cached_at > self.ttl_seconds:
            return None
        return payload.get("data")

    def set(self, key: str, data: Any) -> None:
        if not self.enabled:
            return
        path = self._path_for(key)
        payload = {"cached_at": time.time(), "key": key, "data": data}
        path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
