"""Adaptador DMH: tabla HTML de nivel del río (estaciones convencionales)."""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field
from datetime import date, datetime

import httpx
from selectolax.lexbor import LexborHTMLParser

USER_AGENT = "PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py)"
SOURCE_DATASET = "dmh-nivel-rio-convencional"  # `source_dataset` de las observaciones (todas las estaciones)
RUN_DATASET_PREFIX = "dmh-convencional-"
URL_TEMPLATE = "https://www.meteorologia.gov.py/nivel-rio/vermas_convencional.php?code={code}"
TIMEOUT_SECONDS = 30

_VALUE_RE = re.compile(r"^(-?\d+(?:[.,]\d+)?)\s*m$", re.IGNORECASE)


@dataclass(frozen=True)
class Reading:
    date: date
    value: float
    raw_value: str
    quality: str = "raw"  # "estimated" solo para correcciones documentadas (curated/corrections.yml)


@dataclass
class ParseResult:
    readings: list[Reading] = field(default_factory=list)
    read: int = 0
    rejected: int = 0
    sha256: str = ""


def run_dataset(code: str) -> str:
    """`dataset` del run de ingesta de una estación (distingue las corridas por estación)."""
    return f"{RUN_DATASET_PREFIX}{code}"


def fetch(code: str) -> str:
    resp = httpx.get(
        URL_TEMPLATE.format(code=code),
        headers={"User-Agent": USER_AGENT},
        timeout=TIMEOUT_SECONDS,
        follow_redirects=True,
    )
    resp.raise_for_status()
    return resp.text


def _parse_row(date_text: str, value_text: str) -> Reading | None:
    try:
        day = datetime.strptime(date_text.strip(), "%d-%m-%Y").date()
    except ValueError:
        return None
    m = _VALUE_RE.match(value_text.strip())
    if not m:
        return None
    return Reading(day, float(m.group(1).replace(",", ".")), value_text.strip())


def parse(html: str) -> ParseResult:
    """Extrae lecturas de `#theDataTable`. Filas inválidas o con fecha repetida se cuentan como rechazadas."""
    result = ParseResult(sha256=hashlib.sha256(html.encode("utf-8")).hexdigest())
    table = LexborHTMLParser(html).css_first("#theDataTable")
    if table is None:
        return result
    seen: set[date] = set()
    for tr in table.css("tr"):
        tds = tr.css("td")
        if not tds:  # fila de encabezado (th)
            continue
        result.read += 1
        reading = _parse_row(tds[0].text(), tds[1].text()) if len(tds) == 2 else None
        if reading is None or reading.date in seen:
            result.rejected += 1
            continue
        seen.add(reading.date)
        result.readings.append(reading)
    return result


# ---- índice de estaciones convencionales (indexconvencional.php) ----

INDEX_URL = "https://www.meteorologia.gov.py/nivel-rio/indexconvencional.php"
_EXTREME_RE = re.compile(r"^(-?\d+(?:[.,]\d+)?)\s*m\s*-->\s*(\d{2}-\d{2}-\d{4})$", re.IGNORECASE)
_CODE_RE = re.compile(r"code=(\d+)")


@dataclass(frozen=True)
class IndexRow:
    code: str
    name: str
    river: str  # tal cual el encabezado de la página, p.ej. "RIO PARAGUAY"
    min_value: float | None
    min_date: date | None
    max_value: float | None
    max_date: date | None


def fetch_index() -> str:
    """1 request: tabla de todas las estaciones convencionales."""
    resp = httpx.get(
        INDEX_URL, headers={"User-Agent": USER_AGENT}, timeout=TIMEOUT_SECONDS, follow_redirects=True
    )
    resp.raise_for_status()
    return resp.content.decode("utf-8", errors="replace")


def _extreme(text: str) -> tuple[float | None, date | None]:
    m = _EXTREME_RE.match(" ".join(text.split()))
    if not m:
        return None, None
    return float(m.group(1).replace(",", ".")), datetime.strptime(m.group(2), "%d-%m-%Y").date()


def parse_index(html: str) -> list[IndexRow]:
    """Filas de `indexconvencional.php` en orden de página, con el río del `<h3>` que las precede."""
    rows: list[IndexRow] = []
    river = ""
    for node in LexborHTMLParser(html).css("h3, tr"):
        if node.tag == "h3":
            river = " ".join(node.text().split())
            continue
        tds = node.css("td")
        link = node.css_first("a[href*='vermas_convencional']")
        if len(tds) < 6 or link is None:
            continue
        code = _CODE_RE.search(link.attributes.get("href") or "")
        if not code:
            continue
        min_v, min_d = _extreme(tds[4].text())
        max_v, max_d = _extreme(tds[5].text())
        rows.append(
            IndexRow(code.group(1), " ".join(tds[0].text().split()), river, min_v, min_d, max_v, max_d)
        )
    return rows
