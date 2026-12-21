"""Adaptador Open-Meteo Flood API (GloFAS v4, ~5 km, caudal diario en m³/s). Sin clave; uso no comercial, CC BY 4.0.

Modelos: `consolidated_v4` = reanálisis (1997–≈ hace 1,5 años en los puntos usados), `forecast_v4` = archivo operativo
(desde 2023-06) y pronóstico (ensamble de 50 miembros a ~7 meses). Los días sin dato vienen como `null`
y se descartan: nunca se rellenan.
"""

from __future__ import annotations

import statistics
from datetime import date

import httpx

USER_AGENT = "PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py)"
BASE_URL = "https://flood-api.open-meteo.com/v1/flood"
TIMEOUT_SECONDS = 90
REANALYSIS_MODEL = "consolidated_v4"
OPERATIONAL_MODEL = "forecast_v4"
FORECAST_DAYS = 210
QUANTILES = (0.10, 0.25, 0.50, 0.75, 0.90)


def _get(params: dict) -> dict:
    resp = httpx.get(BASE_URL, params=params, headers={"User-Agent": USER_AGENT}, timeout=TIMEOUT_SECONDS)
    resp.raise_for_status()
    return resp.json()


def fetch_series(lat: float, lon: float, model: str, start: date, end: date) -> dict:
    return _get({
        "latitude": lat, "longitude": lon, "daily": "river_discharge", "models": model,
        "start_date": start.isoformat(), "end_date": end.isoformat(),
    })  # fmt: skip


def fetch_ensemble(lat: float, lon: float, past_days: int = 3, forecast_days: int = FORECAST_DAYS) -> dict:
    return _get({
        "latitude": lat, "longitude": lon, "daily": "river_discharge", "models": OPERATIONAL_MODEL,
        "ensemble": "true", "past_days": past_days, "forecast_days": forecast_days,
    })  # fmt: skip


def parse_series(doc: dict) -> tuple[tuple[float, float], list[list]]:
    """(lat, lon de la celda, [[fecha, m³/s], …] sin los días nulos)."""
    d = doc["daily"]
    rows = [[t, round(float(v), 2)] for t, v in zip(d["time"], d["river_discharge"], strict=True) if v is not None]
    return (doc["latitude"], doc["longitude"]), rows


def quantile(sorted_vals: list[float], q: float) -> float:
    """Cuantil empírico con interpolación lineal (método 7)."""
    k = (len(sorted_vals) - 1) * q
    lo = int(k)
    hi = min(lo + 1, len(sorted_vals) - 1)
    return sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * (k - lo)


def parse_ensemble(doc: dict, from_date: date) -> tuple[int, list[list]]:
    """(n.º de miembros, filas [fecha, control, media, p10, p25, p50, p75, p90, mín, máx]) desde `from_date`."""
    d = doc["daily"]
    keys = [k for k in d if k.startswith("river_discharge_member")]
    ctrl = d.get("river_discharge")
    rows = []
    for i, t in enumerate(d["time"]):
        if date.fromisoformat(t) < from_date:
            continue
        vals = sorted(float(d[k][i]) for k in keys if d[k][i] is not None)
        if not vals:
            continue
        qs = [round(quantile(vals, q), 1) for q in QUANTILES]
        c = ctrl[i] if ctrl else None
        rows.append([t, None if c is None else round(float(c), 1), round(statistics.fmean(vals), 1), *qs,
                     round(vals[0], 1), round(vals[-1], 1)])  # fmt: skip
    return len(keys), rows
