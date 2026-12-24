"""Recolector de titulares → `data/published/v1/news/latest.json` (contrato `news`).

Falla suave: una fuente caída no frena a las demás y lo ya publicado se conserva. El archivo solo se reescribe si
cambian los titulares o el estado de alguna fuente (para no generar commits vacíos).
"""

from __future__ import annotations

import re
import time
from collections.abc import Callable, Sequence
from datetime import UTC, datetime, timedelta
from difflib import SequenceMatcher
from urllib.parse import urlsplit
from urllib.robotparser import RobotFileParser

import httpx

from .adapters.news import (
    PAUSE_SECONDS,
    SOURCES,
    TIMEOUT_SECONDS,
    USER_AGENT,
    Entry,
    Source,
    fold,
    is_relevant,
    parse_feed,
)
from .io import iso, read_json, write_validated
from .paths import Paths

RETENTION_DAYS = 90
MAX_ITEMS = 200
NEAR_TITLE_RATIO = 0.9
NEAR_TITLE_DAYS = 3

Fetcher = Callable[[str], "tuple[int, bytes]"]


def fetch(url: str) -> tuple[int, bytes]:
    r = httpx.get(url, headers={"User-Agent": USER_AGENT}, timeout=TIMEOUT_SECONDS, follow_redirects=True)
    return r.status_code, r.content


def url_key(url: str) -> str:
    p = urlsplit(url)
    return f"{p.netloc.lower().removeprefix('www.')}{p.path.rstrip('/')}?{p.query}"


def _norm_title(title: str) -> str:
    return " ".join(re.sub(r"[^a-z0-9]+", " ", fold(title)).split())


def same_story(a: Entry, b: Entry) -> bool:
    """Mismo título o casi, con las mismas cifras y a pocos días (8,82 m y 8,89 m son noticias distintas)."""
    ta, tb = _norm_title(a.title), _norm_title(b.title)
    if abs((a.published - b.published).days) > NEAR_TITLE_DAYS or re.findall(r"\d+", ta) != re.findall(r"\d+", tb):
        return False
    return ta == tb or SequenceMatcher(None, ta, tb).ratio() >= NEAR_TITLE_RATIO


def dedupe(entries: Sequence[Entry]) -> list[Entry]:
    """Deja la primera aparición: hay que pasar primero lo ya publicado y después lo nuevo."""
    kept: list[Entry] = []
    keys: set[str] = set()
    for e in entries:
        key = url_key(e.url)
        if key in keys or any(same_story(e, k) for k in kept):
            continue
        keys.add(key)
        kept.append(e)
    return kept


def _allowed(source: Source, fetcher: Fetcher, cache: dict, sleep) -> bool:
    """robots.txt del host (1 pedido por host). 4xx = sin restricciones; error o 5xx = no se pide nada."""
    host = urlsplit(source.url).netloc
    if host not in cache:
        status, body = fetcher(f"https://{host}/robots.txt")
        if status >= 500:
            raise RuntimeError(f"robots.txt HTTP {status}")
        rp = RobotFileParser()
        rp.parse(body.decode("utf-8", errors="replace").splitlines() if status < 400 else [])
        cache[host] = rp
        sleep(max(PAUSE_SECONDS, float(rp.crawl_delay(USER_AGENT) or 0)))
    else:
        sleep(float(cache[host].crawl_delay(USER_AGENT) or 0))
    return cache[host].can_fetch(USER_AGENT, source.url)


def collect(
    sources: Sequence[Source], fetcher: Fetcher, sleep, log: Callable[[str], None]
) -> tuple[list[Entry], dict[str, bool]]:
    entries: list[Entry] = []
    status: dict[str, bool] = {}
    robots: dict = {}
    for i, s in enumerate(sources):
        if i:
            sleep(PAUSE_SECONDS)
        try:
            if not _allowed(s, fetcher, robots, sleep):
                raise RuntimeError("robots.txt no lo permite")
            code, body = fetcher(s.url)
            if code != 200:
                raise RuntimeError(f"HTTP {code}")
            found = parse_feed(body, s.outlet)
            if not found:
                raise RuntimeError("feed sin entradas")
        except Exception as e:  # noqa: BLE001 - falla suave: las demás fuentes siguen
            status[s.id] = False
            log(f"{s.id}: ERROR {e}")
            continue
        relevant = [e for e in found if is_relevant(e.title, e.summary, e.url)]
        status[s.id] = True
        log(f"{s.id}: {len(found)} entradas, {len(relevant)} relevantes")
        entries += relevant
    return entries, status


def build_news(
    paths: Paths,
    fetcher: Fetcher = fetch,
    sleep: Callable[[float], None] = time.sleep,
    now: datetime | None = None,
    sources: Sequence[Source] = SOURCES,
    log: Callable[[str], None] = print,
) -> dict:
    """Devuelve {"items": n, "ok": fuentes leídas, "failed": fuentes caídas, "changed": bool}."""
    now = now or datetime.now(UTC)
    path = paths.published / "news" / "latest.json"
    prev = read_json(path)
    new, status = collect(sources, fetcher, sleep, log)
    result = {"ok": sum(status.values()), "failed": len(status) - sum(status.values()), "changed": False}
    if not any(status.values()):  # nada respondió: no se toca lo publicado
        result["items"] = len(prev["items"]) if prev else 0
        return result
    old = [
        Entry(i["title"], i["outlet"], datetime.fromisoformat(i["published_at"]), i["url"], i["summary"])
        for i in (prev or {}).get("items", [])
    ]
    old = [e for e in old if is_relevant(e.title, e.summary, e.url)]  # un filtro corregido limpia lo viejo
    merged = dedupe(old + sorted(new, key=lambda e: (e.published, e.url)))
    low, high = now - timedelta(days=RETENTION_DAYS), now + timedelta(days=1)
    merged = sorted(
        (e for e in merged if low <= e.published <= high), key=lambda e: (e.published, e.url), reverse=True
    )[:MAX_ITEMS]
    doc = {
        "updated_at": iso(now),
        "retention_days": RETENTION_DAYS,
        "max_items": MAX_ITEMS,
        "sources": [{"id": s.id, "outlet": s.outlet, "feed_url": s.url, "ok": status[s.id]} for s in sources],
        "items": [
            {"title": e.title, "outlet": e.outlet, "published_at": iso(e.published), "url": e.url, "summary": e.summary}
            for e in merged
        ],
    }
    result["items"] = len(merged)
    if prev and {**prev, "updated_at": None} == {**doc, "updated_at": None}:
        return result
    result["changed"] = write_validated(path, "news", doc)
    return result
