"""Adaptador DMH: tabla HTML de nivel del río (estaciones convencionales)."""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field
from datetime import date, datetime

import httpx
from selectolax.lexbor import LexborHTMLParser

USER_AGENT = "PronosticaPY/0.1 (+https://github.com/josepanz/pronostica-py)"
SOURCE_DATASET = "dmh-nivel-rio-convencional"
URL_TEMPLATE = "https://www.meteorologia.gov.py/nivel-rio/vermas_convencional.php?code={code}"
TIMEOUT_SECONDS = 30

_VALUE_RE = re.compile(r"^(-?\d+(?:[.,]\d+)?)\s*m$", re.IGNORECASE)


@dataclass(frozen=True)
class Reading:
    date: date
    value: float
    raw_value: str


@dataclass
class ParseResult:
    readings: list[Reading] = field(default_factory=list)
    read: int = 0
    rejected: int = 0
    sha256: str = ""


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
