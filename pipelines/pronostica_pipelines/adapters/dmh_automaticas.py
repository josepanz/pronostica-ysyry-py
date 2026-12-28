"""Adaptador DMH: tabla HTML de las estaciones automáticas de nivel (`indexautomatica.php`).

Cada fila es la última lectura de una estación.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from datetime import date, datetime

import httpx
from selectolax.lexbor import LexborHTMLParser

from .dmh import TIMEOUT_SECONDS, USER_AGENT

URL = "https://www.meteorologia.gov.py/nivel-rio/indexautomatica.php"
_NUM_RE = re.compile(r"^(-?\d+(?:[.,]\d+)?)\s*(?:m|cm)?$", re.IGNORECASE)


@dataclass(frozen=True)
class AutoRow:
    name: str
    date: date | None
    value: float | None
    change_cm: float | None
    status: str  # "ok" | "maintenance" | "no_data"


def decode(content: bytes) -> str:
    """La página declara UTF-8 pero llega en latin-1: se intenta UTF-8 y, si no, latin-1."""
    try:
        return content.decode("utf-8")
    except UnicodeDecodeError:
        return content.decode("latin-1")


def fetch() -> str:
    """1 request."""
    resp = httpx.get(URL, headers={"User-Agent": USER_AGENT}, timeout=TIMEOUT_SECONDS, follow_redirects=True)
    resp.raise_for_status()
    return decode(resp.content)


def normalize(name: str) -> str:
    plain = unicodedata.normalize("NFD", name).encode("ascii", "ignore").decode()
    return " ".join(plain.lower().split())


def _number(text: str) -> float | None:
    m = _NUM_RE.match(text.strip())
    return float(m.group(1).replace(",", ".")) if m else None


def _date(text: str) -> date | None:
    try:
        return datetime.strptime(text.strip(), "%d-%m-%Y").date()
    except ValueError:
        return None


def parse(html: str) -> list[AutoRow]:
    """Filas de 4 columnas (estación, fecha, nivel, variación). «MANTENIMIENTO» y «S/D» quedan sin número."""
    out = []
    for tr in LexborHTMLParser(html).css("table tr"):
        cells = [" ".join(td.text().split()) for td in tr.css("td")]
        if len(cells) != 4 or not cells[0]:
            continue
        name, day, value, change = cells
        d, v = _date(day), _number(value)
        if d is not None and v is not None:
            status = "ok"
        else:
            status = "maintenance" if "MANTENIMIENTO" in (day + value).upper() else "no_data"
        out.append(AutoRow(name, d, v, _number(change), status))
    return out
