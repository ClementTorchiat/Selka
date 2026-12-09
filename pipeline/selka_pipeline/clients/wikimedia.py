from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from datetime import date
from typing import Any

from ..formula import annualized_wiki_views
from .cache import FileCache

WIKIMEDIA_BASE = (
    "https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article"
)


def _last_12_full_months(reference_date: date | None = None) -> tuple[str, str, list[str]]:
    """Returns (start_yyyymmdd, end_yyyymmdd, month_keys) for the 12 full calendar
    months preceding reference_date.
    """
    ref = reference_date or date.today()
    end_year = ref.year
    end_month = ref.month - 1
    if end_month == 0:
        end_month = 12
        end_year -= 1

    months: list[tuple[int, int]] = []
    y, m = end_year, end_month
    for _ in range(12):
        months.append((y, m))
        m -= 1
        if m == 0:
            m = 12
            y -= 1
    months.reverse()

    start_y, start_m = months[0]
    end_y, end_m = months[-1]
    start_str = f"{start_y:04d}{start_m:02d}01"
    if end_m in (1, 3, 5, 7, 8, 10, 12):
        end_day = 31
    elif end_m in (4, 6, 9, 11):
        end_day = 30
    else:
        is_leap = (end_y % 4 == 0 and end_y % 100 != 0) or (end_y % 400 == 0)
        end_day = 29 if is_leap else 28
    end_str = f"{end_y:04d}{end_m:02d}{end_day:02d}"
    month_keys = [f"{yy:04d}{mm:02d}" for yy, mm in months]
    return start_str, end_str, month_keys


@dataclass
class ResolvedWikiTitle:
    canonical_slug: str | None
    is_section_redirect: bool = False
    exists: bool = False


@dataclass
class WikiPageviewsResult:
    annualized_views: float
    monthly_combined: list[int]
    monthly_en: dict[str, int]
    monthly_ko: dict[str, int]
    resolved_en_slug: str | None
    resolved_ko_slug: str | None
    source: str


class WikimediaClient:
    """Fetches 12-month rolling user pageviews from en.wikipedia & ko.wikipedia,
    resolving MediaWiki redirects automatically and ignoring section/group redirects.
    """

    def __init__(
        self,
        user_agent: str,
        cache: FileCache | None = None,
        timeout: float = 12.0,
    ) -> None:
        self.user_agent = user_agent
        self.cache = cache or FileCache("wikimedia")
        self.timeout = timeout

    def resolve_title(self, project: str, slug: str | None) -> ResolvedWikiTitle:
        """Resolves redirects via MediaWiki Action API so Pageviews queries hit the
        canonical article. Detects section redirects (e.g. idol -> Group#Members).
        """
        if not slug:
            return ResolvedWikiTitle(canonical_slug=None, exists=False)

        normalized = slug.strip().replace(" ", "_")
        cache_key = f"resolve:{project}:{normalized}"
        cached = self.cache.get(cache_key)
        if cached is not None:
            return ResolvedWikiTitle(
                canonical_slug=cached.get("canonical_slug"),
                is_section_redirect=bool(cached.get("is_section_redirect", False)),
                exists=bool(cached.get("exists", False)),
            )

        params = urllib.parse.urlencode(
            {
                "action": "query",
                "titles": normalized,
                "redirects": "1",
                "format": "json",
            }
        )
        url = f"https://{project}.org/w/api.php?{params}"
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": self.user_agent,
                "Accept": "application/json",
            },
        )
        payload: dict[str, Any] = {}
        for attempt in range(3):
            try:
                with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                    payload = json.loads(resp.read().decode("utf-8"))
                time.sleep(0.18)
                break
            except urllib.error.HTTPError as exc:
                if exc.code == 429 and attempt < 2:
                    time.sleep(1.5 * (attempt + 1))
                    continue
                raise

        query = payload.get("query", {})
        redirects = query.get("redirects", [])
        is_section_redirect = any("tofragment" in r for r in redirects)

        pages = query.get("pages", {})
        canonical_slug: str | None = None
        exists = False
        for page_id, page_info in pages.items():
            if str(page_id) != "-1" and "missing" not in page_info:
                exists = True
                title = str(page_info.get("title", "")).replace(" ", "_")
                canonical_slug = title or normalized
                break

        result = ResolvedWikiTitle(
            canonical_slug=canonical_slug,
            is_section_redirect=is_section_redirect,
            exists=exists,
        )
        self.cache.set(
            cache_key,
            {
                "canonical_slug": result.canonical_slug,
                "is_section_redirect": result.is_section_redirect,
                "exists": result.exists,
            },
        )
        return result

    def _fetch_project_monthly(
        self,
        project: str,
        slug: str | None,
        start_str: str,
        end_str: str,
        exclude_slug: str | None = None,
    ) -> tuple[dict[str, int], str | None]:
        if not slug:
            return {}, None

        resolved = self.resolve_title(project, slug)
        if not resolved.exists or not resolved.canonical_slug:
            return {}, None
        # Idol page redirecting to a section (#Members) or directly to the group's page
        # means the idol has no dedicated Wikipedia page -> trigger group fallback.
        if resolved.is_section_redirect:
            return {}, None
        if exclude_slug and resolved.canonical_slug.lower() == exclude_slug.lower():
            return {}, None

        canonical = resolved.canonical_slug
        cache_key = f"views:{project}:{canonical}:{start_str}:{end_str}"
        cached = self.cache.get(cache_key)
        if cached is not None:
            return {str(k): int(v) for k, v in cached.items()}, canonical

        encoded_article = urllib.parse.quote(canonical, safe="")
        url = (
            f"{WIKIMEDIA_BASE}/{project}/all-access/user/"
            f"{encoded_article}/monthly/{start_str}/{end_str}"
        )
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": self.user_agent,
                "Accept": "application/json",
            },
        )
        data: dict[str, Any] = {}
        for attempt in range(3):
            try:
                with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                time.sleep(0.18)
                break
            except urllib.error.HTTPError as exc:
                if exc.code == 404:
                    self.cache.set(cache_key, {})
                    return {}, canonical
                if exc.code == 429 and attempt < 2:
                    time.sleep(1.5 * (attempt + 1))
                    continue
                raise

        monthly: dict[str, int] = {}
        for item in data.get("items", []):
            ts = str(item.get("timestamp", ""))[:6]
            if ts:
                monthly[ts] = int(item.get("views", 0))
        self.cache.set(cache_key, monthly)
        return monthly, canonical

    def get_annualized_views(
        self,
        wiki_en_slug: str | None,
        wiki_ko_slug: str | None,
        reference_date: date | None = None,
        exclude_en_slug: str | None = None,
        exclude_ko_slug: str | None = None,
    ) -> WikiPageviewsResult | None:
        if not wiki_en_slug and not wiki_ko_slug:
            return None

        start_str, end_str, month_keys = _last_12_full_months(reference_date)
        en_monthly, resolved_en = self._fetch_project_monthly(
            "en.wikipedia", wiki_en_slug, start_str, end_str, exclude_slug=exclude_en_slug
        )
        ko_monthly, resolved_ko = self._fetch_project_monthly(
            "ko.wikipedia", wiki_ko_slug, start_str, end_str, exclude_slug=exclude_ko_slug
        )

        if not en_monthly and not ko_monthly:
            return None

        combined = [
            en_monthly.get(mk, 0) + ko_monthly.get(mk, 0) for mk in month_keys
        ]
        annual = annualized_wiki_views(combined)
        return WikiPageviewsResult(
            annualized_views=annual,
            monthly_combined=combined,
            monthly_en=en_monthly,
            monthly_ko=ko_monthly,
            resolved_en_slug=resolved_en,
            resolved_ko_slug=resolved_ko,
            source="wikimedia_api",
        )
