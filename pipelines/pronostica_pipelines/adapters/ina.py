"""Adaptador INA Argentina (Sistema de Alerta Hidrológico, API pública `alerta.ina.gob.ar/a5`, sin clave).

Observaciones de altura hidrométrica (m) por `series_id`. Los instantes vienen en UTC; el día es el local de
Argentina (UTC−3). Si hay más de una lectura el mismo día se conserva la última.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

import httpx

USER_AGENT = "PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py)"
BASE_URL = "https://alerta.ina.gob.ar/a5/obs/puntual/observaciones"
TIMEOUT_SECONDS = 120
CHUNK_YEARS = 20


def fetch_observations(series_id: int, start: date, end: date) -> list[dict]:
    resp = httpx.get(
        BASE_URL,
        params={"series_id": series_id, "timestart": start.isoformat(), "timeend": end.isoformat()},
        headers={"User-Agent": USER_AGENT}, timeout=TIMEOUT_SECONDS,
    )  # fmt: skip
    resp.raise_for_status()
    return resp.json()


def parse_observations(rows: list[dict]) -> dict[str, float]:
    latest: dict[str, tuple[str, float]] = {}
    for r in rows:
        if r.get("valor") is None:
            continue
        ts = datetime.fromisoformat(r["timestart"].replace("Z", "+00:00")).astimezone(UTC)
        day = (ts - timedelta(hours=3)).date().isoformat()
        if day not in latest or r["timestart"] >= latest[day][0]:
            latest[day] = (r["timestart"], float(r["valor"]))
    return {d: v for d, (_, v) in latest.items()}
