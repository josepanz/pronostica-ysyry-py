"""Adaptador ANA Brasil (Agência Nacional de Águas e Saneamento Básico): servicio web público de Telemetría/HidroWeb.

`HidroSerieHistorica` (tipoDados=1, cotas): una fila por mes y nivel de consistencia con `Cota01..Cota31` (cm).
`DadosHidrometeorologicos`: telemetría cada 15 min (cm), sin consistir. Sin clave ni login.
"""

from __future__ import annotations

import calendar
import re
from collections import defaultdict
from datetime import date

import httpx

USER_AGENT = "PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py)"
BASE_URL = "https://telemetriaws1.ana.gov.br/ServiceANA.asmx"
TIMEOUT_SECONDS = 180
MIN_TELEMETRY_READINGS = 48  # de 96 lecturas diarias (cada 15 min): menos que eso no se publica el día


def _fmt(d: date) -> str:
    return d.strftime("%d/%m/%Y")


def fetch_historical(code: str, start: date, end: date) -> str:
    resp = httpx.get(
        f"{BASE_URL}/HidroSerieHistorica",
        params={"codEstacao": code, "dataInicio": _fmt(start), "dataFim": _fmt(end), "tipoDados": 1, "nivelConsistencia": ""},
        headers={"User-Agent": USER_AGENT}, timeout=TIMEOUT_SECONDS,
    )  # fmt: skip
    resp.raise_for_status()
    return resp.text


def fetch_telemetry(code: str, start: date, end: date) -> str:
    resp = httpx.get(
        f"{BASE_URL}/DadosHidrometeorologicos",
        params={"codEstacao": code, "dataInicio": _fmt(start), "dataFim": _fmt(end)},
        headers={"User-Agent": USER_AGENT}, timeout=TIMEOUT_SECONDS,
    )  # fmt: skip
    resp.raise_for_status()
    return resp.text


def _fields(block: str) -> dict[str, str]:
    return {k: v.strip() for k, v in re.findall(r"<(\w+)>([^<]*)</\1>", block)}


def parse_historical(xml: str) -> dict[str, tuple[float, int]]:
    """{fecha ISO: (nivel en cm, nivel de consistencia 1=bruto | 2=consistido)}; gana el consistido."""
    out: dict[str, tuple[float, int]] = {}
    for block in re.findall(r"<SerieHistorica\b.*?</SerieHistorica>", xml, re.S):
        f = _fields(block)
        first = date.fromisoformat(f["DataHora"][:10])
        level = int(f["NivelConsistencia"])
        for day in range(1, calendar.monthrange(first.year, first.month)[1] + 1):
            raw = f.get(f"Cota{day:02d}", "")
            if not raw:
                continue
            iso = date(first.year, first.month, day).isoformat()
            if iso not in out or level >= out[iso][1]:
                out[iso] = (float(raw), level)
    return out


def parse_telemetry_daily(xml: str, before: date) -> dict[str, tuple[float, int]]:
    """Media diaria del nivel (cm) de la telemetría de 15 min, solo días < `before` (día completo) y con
    ≥ MIN_TELEMETRY_READINGS lecturas con dato. Devuelve {fecha: (media_cm, n_lecturas)}."""
    per_day: dict[str, list[float]] = defaultdict(list)
    for block in re.findall(r"<DadosHidrometereologicos\b.*?</DadosHidrometereologicos>", xml, re.S):
        f = _fields(block)
        if not f.get("Nivel") or not f.get("DataHora"):
            continue
        per_day[f["DataHora"][:10]].append(float(f["Nivel"]))
    return {
        d: (round(sum(v) / len(v), 1), len(v))
        for d, v in per_day.items()
        if len(v) >= MIN_TELEMETRY_READINGS and date.fromisoformat(d) < before
    }
