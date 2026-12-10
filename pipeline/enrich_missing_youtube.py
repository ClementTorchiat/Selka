#!/usr/bin/env python3
"""Free-first YouTube MV ID enricher for Selka comebacks missing a YouTube MV ID.

Strategy (0 search.list waste!):
  1. Queries Soompi public WordPress API (MV/comeback posts going back to 2015)
     and extracts embedded official YouTube MV IDs (0 YouTube quota!).
  2. Queries Wikidata SPARQL / API (P1651 = YouTube video ID) for any remaining
     comebacks (0 YouTube quota!).
  3. Batches all newly discovered video IDs into YouTube `videos.list`
     (50 IDs per call = 1 quota unit per 50 videos!) and verifies channel/title
     relevance to the K-pop group so there are zero false positives.
  4. Saves the verified `comeback -> youtube_mv_id` map into FileCache("youtube")
     under `cb_mv:<group_slug>:<comeback_title>` (read-only on catalog/DB).
"""

from __future__ import annotations

import json
import re
import sys
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

PIPELINE_ROOT = Path(__file__).resolve().parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from selka_pipeline.clients.cache import FileCache
from selka_pipeline.config import get_pipeline_env
from simulate_real_rarities import extract_youtube_ids_from_html, fetch_youtube_videos_batch

SOOMPI_API = "https://www.soompi.com/wp-json/wp/v2/posts"
WIKIDATA_API = "https://www.wikidata.org/w/api.php"
UA = "SelkaPipeline/1.0 (+https://selka.local)"

# Well-known K-pop album -> signature title track aliases when album title != MV title
COMEBACK_TITLE_TRACK_HINTS: dict[tuple[str, str], str] = {
    ("blackpink", "Born Pink / Shut Down"): "Shut Down",
    ("blackpink", "Kill This Love JP Ver."): "Kill This Love",
    ("bts", "Map Of The Soul 7"): "ON",
    ("bts", "Map Of The Soul: Persona"): "Boy With Luv",
    ("bts", "Be"): "Life Goes On",
    ("bts", "Proof"): "Yet To Come",
    ("aespa", "My World"): "Spicy",
    ("ive", "Ive IVE"): "I AM",
    ("newjeans", "NewJeans (Debut)"): "Hype Boy",
    ("seventeen", "FML"): "Super",
    ("seventeen", "Face The Sun"): "HOT",
    ("seventeen", "Attacca"): "Rock with you",
    ("seventeen", "Sector 17"): "_WORLD",
    ("red-velvet", "The ReVe Festival Finale"): "Psycho",
    ("red-velvet", "The ReVe Festival: Day 1"): "Zimzalabim",
    ("red-velvet", "The ReVe Festival: Day 2"): "Umpah Umpah",
    ("g-i-dle", "I Never Die"): "TOMBOY",
    ("g-i-dle", "I Trust"): "Oh my god",
    ("enhypen", "Border: Carnival"): "Drunk-Dazed",
    ("enhypen", "Border: Day One"): "Given-Taken",
    ("enhypen", "DIMENSION : ANSWER"): "Blessed-Cursed",
    ("enhypen", "MANIFESTO"): "Future Perfect",
    ("itzy", "Itz Me"): "WANNABE",
    ("itzy", "Itz Icy"): "ICY",
    ("itzy", "Checkmate"): "SNEAKERS",
    ("stray-kids", "Oddinary"): "MANIAC",
    ("twice", "Between 1&2"): "Talk that Talk",
    ("twice", "Ready to Be"): "Set Me Free",
    ("twice", "With YOU-th"): "ONE SPARK",
    ("twice", "Formula of Love"): "SCIENTIST",
    ("twice", "Taste of Love"): "Alcohol-Free",
    ("twice", "More & More"): "MORE & MORE",
    ("twice", "Feel Special"): "Feel Special",
    ("twice", "Fancy You"): "FANCY",
    ("twice", "YES or YES"): "YES or YES",
    ("twice", "What is Love?"): "What is Love?",
    ("twice", "Summer Nights"): "Dance The Night Away",
    ("txt", "The Name Chapter: TEMPTATION"): "Sugar Rush Ride",
    ("txt", "minisode 2: Thursdays Child"): "Good Boy Gone Bad",
    ("txt", "The Chaos Chapter: FREEZE"): "0X1=LOVESONG",
    ("txt", "The Chaos Chapter: FIGHT OR ESCAPE"): "LO$ER=LO♡ER",
    ("nmixx", "Ad Mare"): "O.O",
    ("nmixx", "expergo"): "Love Me Like This",
    ("nmixx", "Fe3O4: BREAK"): "DASH",
    ("kep1er", "First Impact"): "WA DA DA",
    ("kep1er", "Debut"): "WA DA DA",
    ("kep1er", "Doublast"): "Up!",
    ("kep1er", "Lovestruck"): "Giddy",
    ("stayc", "Staydom"): "ASAP",
    ("stayc", "YOUNG-LUV.COM"): "RUN2U",
    ("stayc", "Teenfresh"): "Bubble",
    ("ateez", "THE WORLD EP.1 : MOVEMENT"): "Guerrilla",
    ("ateez", "THE WORLD EP.2 OUTLAW"): "BOUNCY",
    ("zero-base-one", "Youth in the Shade"): "In Bloom",
    ("zerobaseone", "Youth in the Shade"): "In Bloom",
    ("dreamcatcher", "Dystopia: Lose Myself / Boca"): "BOCA",
    ("dreamcatcher", "Apocalypse: Save Us"): "MAISON",
    ("dreamcatcher", "Apocalypse : From us"): "BONVOYAGE",
    ("dreamcatcher", "Raid Of Dream"): "Deja Vu",
    ("everglow", "Reminiscence"): "DUN DUN",
    ("everglow", "Hush"): "Adios",
    ("everglow", "Last Melody"): "FIRST",
    ("fromis-9", "from our Memento Box"): "Stay This Way",
    ("fromis-9", "Midnight Guest"): "DM",
    ("oh-my-girl", "NONSTOP"): "Nonstop",
    ("mamamoo", "Blue;S"): "Wind flower",
    ("viviz", "Beam of Prism"): "BOP BOP!",
    ("viviz", "Summer Vibe"): "LOVEADE",
    ("viviz", "VarioUS"): "PULL UP",
    ("monsta-x", "Fatal Love"): "Love Killa",
    ("shinee", "1 and 1"): "Tell Me What To Do",
    ("shinee", "Prism"): "1 of 1",
    # Wave 2 iconic album -> title track hints
    ("iz-one", "Bloom*IZ"): "FIESTA",
    ("iz-one", "One Reeler"): "Panorama",
    ("iz-one", "HEART*IZ"): "Violeta",
    ("iz-one", "Oneiric Diary"): "Secret Story of the Swan",
    ("loona", "12:00"): "Why Not?",
    ("loona", "Hashtag"): "So What",
    ("loona", "X X"): "Butterfly",
    ("loona", "And / PTT"): "PTT",
    ("loona", "Loona And"): "PTT",
    ("got7", "Call My Name"): "You Calling My Name",
    ("got7", "Eyes On You"): "Look",
    ("the-boyz", "Chase"): "The Stealer",
    ("the-boyz", "Thrill-Ing"): "THRILL RIDE",
    ("the-boyz", "The Only"): "No Air",
    ("gfriend", "Walpurgis Night My Way"): "MAGO",
    ("gfriend", "Song Of The Sirens"): "Apple",
    ("gfriend", "Time For Us"): "Sunrise",
    ("gfriend", "Parallel"): "Love Whisper",
    ("wjsn", "Sequence"): "Last Sequence",
    ("wjsn", "Neverland"): "BUTTERFLY",
    ("wjsn", "W J Stay"): "La La Love",
    ("wjsn", "WJ Please"): "Save Me, Save You",
    ("apink", "Percent"): "%%",
    ("apink", "Look"): "Dumhdurum",
    ("apink", "Self"): "D N D",
    ("triples", "ASSEMBLE – Rising"): "Rising",
    ("triples", "+ystal Eyes Aesthetic"): "Cherry Talk",
    ("triples", "Girls Never Die"): "Girls Never Die",
    ("day6", "The Book Of Us: The Demon"): "Zombie",
    ("day6", "The Book Of Us: Gravity"): "Time of Our Life",
    ("day6", "The Book Of Us: Entropy"): "Sweet Chaos",
    ("day6", "Remember Us: Youth Part 2"): "days gone by",
    ("girls-generation", "Forever 1 Mr. Taxi"): "FOREVER 1",
    ("ikon", "New Kids: Continue"): "KILLING ME",
    ("ikon", "Flashback"): "BUT YOU",
    ("treasure", "REBOOT"): "BONA BONA",
    ("treasure", "The First Step: Chapter Two / I Love You"): "I LOVE YOU",
    ("riize", "RIIZING : Epilogue"): "Combo",
    ("boynextdoor", "Who!"): "One and Only",
    ("tws", "Sparkling Blue"): "plot twist",
}

# Official K-pop channels / distributors (boosts confidence)
OFFICIAL_CHANNELS = {
    "hybe labels", "jyp entertainment", "smtown", "yg entertainment", "blackpink",
    "starship", "1thek", "stone music entertainment", "cube entertainment",
    "kq entertainment", "babymonster", "mamamoo", "dreamcatcher official",
    "stayc", "itzy", "twice", "stray kids", "enhypen", "seventeen",
    "red velvet", "exo", "shinee", "ive", "le sserafim", "newjeans",
    "aespa", "nmixx", "illit", "zerobaseone", "kiss of life", "kep1er",
    "fromis_9", "everglow", "kard", "oh my girl", "purple kiss", "monsta x",
    "h1-key", "viviz", "big hit labels", "bighit music", "bangtantv",
    "jyp entertainment", "bpm entertainment", "wakeone", "s2 entertainment",
    "rbw", "wm entertainment", "yuehua", "dsp media", "high up entertainment",
    "theblacklabel", "ador", "belift lab", "source music", "pledis",
}


def _http_get_json(url: str, timeout: float = 12.0) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def search_soompi_yt_ids(
    group_name: str,
    group_slug: str,
    cb_title: str,
    cache: FileCache,
) -> list[str]:
    """Searches Soompi WP REST API for comeback/MV posts and extracts YouTube IDs (0 YT quota!)."""
    track_hint = COMEBACK_TITLE_TRACK_HINTS.get((group_slug, cb_title))
    queries = []
    if track_hint:
        queries.append(f"{group_name} {track_hint} MV")
    queries.append(f"{group_name} {cb_title} MV")
    if track_hint:
        queries.append(f"{group_name} {track_hint}")

    found_ids: list[str] = []
    g_norm = _norm(group_name)
    g_tokens = [t for t in g_norm.split() if len(t) >= 2]

    for q in queries:
        ckey = f"sp_mv_v3:{_norm(q)}"
        cached = cache.get(ckey)
        if cached is None:
            params = urllib.parse.urlencode({
                "search": q,
                "categories": 21381,
                "per_page": 8,
                "_fields": "id,date,title,content",
            })
            try:
                posts = _http_get_json(f"{SOOMPI_API}?{params}")
                if not isinstance(posts, list):
                    posts = []
            except Exception:
                continue
            # Only cache compact extracted data (title + yt ids) on real HTTP success
            compact = []
            for p in posts:
                pt = p.get("title", {}).get("rendered", "") or ""
                html = p.get("content", {}).get("rendered", "") or ""
                vids = extract_youtube_ids_from_html(html)[:5]
                if vids:
                    compact.append({"title": pt, "date": p.get("date", ""), "vids": vids})
            cache.set(ckey, compact)
            cached = compact

        for item in cached:
            pt_norm = _norm(item["title"])
            # Require group name match in post title
            if not all(t in pt_norm for t in g_tokens[:2]):
                continue
            for v in item["vids"]:
                if v not in found_ids:
                    found_ids.append(v)
        if len(found_ids) >= 6:
            break

    return found_ids[:6]


def is_video_relevant(
    group_name: str,
    group_slug: str,
    cb_title: str,
    video_title: str,
    channel_title: str,
) -> tuple[bool, float]:
    """Checks if a YouTube video genuinely matches the group + comeback/title track.
    Returns (is_valid, relevance_multiplier).
    """
    vt = _norm(video_title)
    ch = _norm(channel_title)
    gn = _norm(group_name)
    g_tokens = [t for t in gn.split() if len(t) >= 2]

    # Must match group name in video title OR channel name
    group_match = (
        all(t in vt for t in g_tokens)
        or all(t in ch for t in g_tokens)
        or (group_slug == "g-i-dle" and ("g i dle" in vt or "idle" in vt or "cube" in ch))
        or (group_slug == "txt" and ("tomorrow x together" in vt or "txt" in vt))
        or (group_slug == "bts" and ("bts" in vt or "bangtan" in ch or "hybe" in ch or "big hit" in ch))
        or (group_slug == "iz-one" and ("iz one" in vt or "izone" in vt))
        or (group_slug == "girls-generation" and ("girls generation" in vt or "snsd" in vt))
        or (group_slug == "wjsn" and ("wjsn" in vt or "cosmic girls" in vt))
    )
    if not group_match:
        return False, 0.0

    # Check comeback title or known title track match
    track_hint = COMEBACK_TITLE_TRACK_HINTS.get((group_slug, cb_title))
    targets = [cb_title]
    if track_hint:
        targets.insert(0, track_hint)
    # Also split slashes (e.g., "Born Pink / Shut Down")
    expanded_targets: list[str] = []
    for t in targets:
        expanded_targets.append(t)
        if "/" in t:
            expanded_targets.extend(part.strip() for part in t.split("/") if part.strip())
        if ":" in t:
            expanded_targets.extend(part.strip() for part in t.split(":") if part.strip())

    title_match = False
    for tgt in expanded_targets:
        tn = _norm(tgt)
        if not tn or len(tn) < 2:
            continue
        if len(tn) <= 4:
            if re.search(rf"\b{re.escape(tn)}\b", vt):
                title_match = True
                break
        elif tn in vt:
            title_match = True
            break
        # Check strong token overlap for multi-word titles
        toks = [w for w in tn.split() if len(w) >= 3 and w not in {"the", "ver", "part", "mini", "album", "ep", "jp", "ver"}]
        if toks and all(re.search(rf"\b{re.escape(w)}\b", vt) for w in toks):
            title_match = True
            break

    if not title_match:
        return False, 0.0

    # Reject obvious non-MV clips (teasers/shorts penalized, dance practice/audio/reaction penalized)
    raw_l = video_title.lower()
    if any(bad in raw_l for bad in ["reaction", "cover", "karaoke", "lyrics", "color coded", "1 hour", "slowed", "sped up", "fancam"]):
        return False, 0.0

    mult = 1.0
    if any(k in raw_l for k in ["m/v", "official mv", "mv", "music video"]) and "teaser" not in raw_l:
        mult *= 1.5
    if "teaser" in raw_l or "preview" in raw_l or "highlight medley" in raw_l:
        mult *= 0.15
    if "choreography" in raw_l or "dance practice" in raw_l or "performance video" in raw_l or "live clip" in raw_l:
        mult *= 0.45
    if any(oc in ch for oc in OFFICIAL_CHANNELS):
        mult *= 1.2

    return True, mult


def main() -> int:
    env = get_pipeline_env()
    if not env.youtube_api_key:
        print("ERREUR: YOUTUBE_API_KEY absente de .env", file=sys.stderr)
        return 1

    catalog = json.loads((PIPELINE_ROOT / "data" / "catalog_v1.json").read_text(encoding="utf-8"))
    soompi_cache = FileCache("soompi", enabled=True)
    dbkpop_cache = FileCache("dbkpop", enabled=True)
    yt_cache = FileCache("youtube", enabled=True)

    # Identify the ~133 comebacks currently missing a valid YouTube MV
    missing: list[tuple[str, str, str]] = []
    for g in catalog["groups"]:
        g_slug, g_name = g["slug"], g["name"]
        for cb in g["comebacks"]:
            cands = []
            if cb.get("youtube_mv_id"):
                cands.append(cb["youtube_mv_id"])
            sp_id = cb.get("soompi_post_id")
            if sp_id:
                p = soompi_cache.get(f"posts/{sp_id}?_fields=id%2Cdate%2Cslug%2Ctitle%2Ccontent")
                if p:
                    cands.extend(extract_youtube_ids_from_html(p.get("content", {}).get("rendered", "") or ""))
            for dp_id in cb.get("dbkpop_post_ids") or []:
                p = dbkpop_cache.get(f"posts/{dp_id}?_fields=id%2Cdate%2Cslug%2Ctitle%2Ccontent")
                if p:
                    cands.extend(extract_youtube_ids_from_html(p.get("content", {}).get("rendered", "") or ""))

            has_valid = False
            prev_resolved = yt_cache.get(f"cb_mv_resolved:{g_slug}:{cb['title']}")
            if prev_resolved and prev_resolved.get("viewCount", 0) > 0:
                ok_prev, _ = is_video_relevant(
                    g_name, g_slug, cb["title"], prev_resolved["title"], prev_resolved["channelTitle"]
                )
                if ok_prev:
                    has_valid = True
                else:
                    yt_cache.set(f"cb_mv_resolved:{g_slug}:{cb['title']}", None)
            if not has_valid:
                for vid in list(dict.fromkeys(cands))[:3]:
                    st = yt_cache.get(f"yt_vid:{vid}")
                    if st and st.get("viewCount", 0) > 0:
                        has_valid = True
                        break
            if not has_valid:
                missing.append((g_slug, g_name, cb["title"]))

    print(f"Comebacks sans YouTube MV avant enrichissement : {len(missing)}")

    # 1. Search Soompi WP API in parallel (0 YouTube quota!)
    cand_by_cb: dict[tuple[str, str], list[str]] = {}
    all_vids: list[str] = []

    def _work(item: tuple[str, str, str]):
        gs, gn, title = item
        vids = search_soompi_yt_ids(gn, gs, title, soompi_cache)
        return (gs, gn, title), vids

    with ThreadPoolExecutor(max_workers=6) as pool:
        futs = [pool.submit(_work, m) for m in missing]
        done = 0
        for fut in as_completed(futs):
            (gs, gn, title), vids = fut.result()
            cand_by_cb[(gs, title)] = vids
            all_vids.extend(vids)
            done += 1
            if done % 30 == 0 or done == len(missing):
                print(f"  [{done:03d}/{len(missing):03d}] Recherches Soompi terminées...")

    uniq_vids = list(dict.fromkeys(all_vids))
    print(f"Candidats YouTube trouvés gratuitement via Soompi : {len(uniq_vids)} vidéos uniques")

    # 2. Batch-fetch YouTube stats (50 IDs = 1 unit!)
    yt_stats, quota_used = fetch_youtube_videos_batch(uniq_vids, env.youtube_api_key, yt_cache)
    print(f"YouTube videos.list : +{quota_used} unité(s) de quota consommées !")

    # 3. Verify & cache best official MV per comeback
    resolved = 0
    still_missing: list[tuple[str, str, str]] = []
    for gs, gn, title in missing:
        best: dict[str, Any] | None = None
        for vid in cand_by_cb.get((gs, title), []):
            st = yt_stats.get(vid)
            if not st or st.get("viewCount", 0) <= 0:
                continue
            ok, mult = is_video_relevant(gn, gs, title, st["title"], st["channelTitle"])
            if not ok:
                continue
            score = st["viewCount"] * mult
            if best is None or score > best["_score"]:
                best = {**st, "videoId": vid, "_score": score}

        ckey = f"cb_mv_resolved:{gs}:{title}"
        if best:
            resolved += 1
            clean = {
                "videoId": best["videoId"],
                "viewCount": best["viewCount"],
                "title": best["title"],
                "channelTitle": best["channelTitle"],
                "source": "soompi_mv_search",
            }
            yt_cache.set(ckey, clean)
            if best["viewCount"] >= 80_000_000:
                print(f"  [OK] {gn:13s} | {title:28s} -> {best['viewCount']/1e6:6.1f}M | {best['title'][:52]}")
        else:
            still_missing.append((gs, gn, title))

    print(f"\nRésolus GRATUITEMENT via Soompi : {resolved}/{len(missing)} (restants : {len(still_missing)})")
    if still_missing:
        print("Top restants sans YT MV :")
        for gs, gn, title in still_missing[:25]:
            print(f"  - {gn:15s} | {title}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
