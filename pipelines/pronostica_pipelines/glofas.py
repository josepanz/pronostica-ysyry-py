"""Ingesta GloFAS v4 vía Open-Meteo Flood API: reanálisis (incremental), archivo operativo y pronóstico de ensamble.

Todo lo que se publica acá es MODELADO (`kind: modelado`), no observado. La celda de ~5 km puede caer en otro
cauce: los puntos de `config/glofas_points.yml` se eligieron comparando el caudal medio de las celdas vecinas
(ver docs/data-sources/glofas.md) y cada archivo publicado trae `mean_discharge_m3s` como control de cordura.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from datetime import UTC, date, datetime

import yaml

from .adapters import openmeteo_flood as om
from .catalog import new_run, record_run
from .io import iso, read_json, write_validated
from .paths import CONFIG_DIR, Paths

SOURCE_ID = "glofas-openmeteo"
REANALYSIS_START = date(1984, 1, 1)  # pedido; la API devuelve desde donde el producto tiene dato
OPERATIONAL_START = date(2023, 6, 1)  # primer día del archivo forecast_v4 en Open-Meteo
PAUSE_SECONDS = 1.5
ATTRIBUTION = (
    "Datos GloFAS v4 (Copernicus Emergency Management Service, JRC/ECMWF) servidos por Open-Meteo.com "
    "(CC BY 4.0) - https://open-meteo.com/ - Uso no comercial."
)
LIMITATIONS = [
    "MODELADO, no observado: caudal simulado por GloFAS v4 (celda de ~5 km), no una medición del río.",
    "La celda puede no coincidir con el cauce exacto de la estación: el caudal es indicativo y no equivale al de la sección de la estación.",  # noqa: E501
    "La reanálisis (`consolidated_v4`) se publica con ~1,5 años de retraso; los días posteriores vienen del archivo operativo (`forecast_v4`, desde 2023-06), que no es la misma corrida y puede diferir.",  # noqa: E501
    "Los puntos aguas arriba del Paraguay reflejan el Pantanal: caudal amortiguado y con retraso de semanas respecto de las lluvias.",  # noqa: E501
]
FORECAST_LIMITATIONS = [
    "PERSPECTIVA experimental: ensamble de 50 miembros de GloFAS v4; la dispersión crece con el plazo y no es una probabilidad calibrada.",  # noqa: E501
    "Es caudal modelado (m³/s), no nivel en la regla: no usar como nivel hasta ajustar la relación caudal-nivel (ver glofas-fit/*.json).",  # noqa: E501
    "Estimación informativa, no constituye una alerta oficial ni sustituye indicaciones de las autoridades.",
]


def load_points() -> list[dict]:
    return yaml.safe_load((CONFIG_DIR / "glofas_points.yml").read_text("utf-8"))["points"]


def _merge(old: list[list], new: list[list]) -> list[list]:
    m = {r[0]: r[1] for r in old}
    m.update({r[0]: r[1] for r in new})
    return [[d, m[d]] for d in sorted(m)]


def _mean(rows: list[list]) -> float | None:
    return round(sum(r[1] for r in rows) / len(rows), 1) if rows else None


def _ingest_point(paths: Paths, pt: dict, f_series, f_ens, started: datetime, today: date, backfill: bool) -> dict:
    sid = pt["id"]
    gdir = paths.published / "glofas"
    path = gdir / f"{sid}.json"
    prev = read_json(path) or {}
    lat, lon = pt["requested"]["lat"], pt["requested"]["lon"]
    rean = prev.get("reanalysis", [])
    start = REANALYSIS_START
    if rean and not backfill:
        start = date.fromordinal(date.fromisoformat(rean[-1][0]).toordinal() + 1)
    read = 0
    grid = prev.get("grid")
    if start <= today:
        g, new = om.parse_series(f_series(lat, lon, om.REANALYSIS_MODEL, start, today))
        grid, read = {"lat": g[0], "lon": g[1]}, read + len(new)
        rean = _merge(rean, new)
    g, oper = om.parse_series(f_series(lat, lon, om.OPERATIONAL_MODEL, OPERATIONAL_START, today))
    grid, read = {"lat": g[0], "lon": g[1]}, read + len(oper)
    if not rean and not oper:
        raise ValueError("la API no devolvió ningún dato para el punto")
    doc = {
        "point_id": sid, "station_id": pt.get("station_id"), "name": pt["name"], "river": pt["river"],
        "kind": "modelado", "unit": "m3/s", "source_id": SOURCE_ID,
        "models": {"reanalysis": om.REANALYSIS_MODEL, "operational": om.OPERATIONAL_MODEL},
        "requested": {"lat": lat, "lon": lon}, "grid": grid, "selection_note": pt.get("note"),
        "mean_discharge_m3s": _mean(rean), "reanalysis": rean, "operational": oper,
        "limitations": LIMITATIONS, "attribution": ATTRIBUTION,
    }  # fmt: skip
    write_validated(path, "glofas-series", doc, compact=True)
    n_members, rows = om.parse_ensemble(f_ens(lat, lon), today)
    fc = {
        "point_id": sid, "station_id": pt.get("station_id"), "kind": "modelado", "unit": "m3/s",
        "model": om.OPERATIONAL_MODEL, "ensemble_members": n_members, "fetched_at": iso(started),
        "columns": ["date", "control", "mean", "p10", "p25", "p50", "p75", "p90", "min", "max"],
        "rows": rows, "limitations": FORECAST_LIMITATIONS, "attribution": ATTRIBUTION,
    }  # fmt: skip
    write_validated(gdir / f"{sid}.forecast.json", "glofas-forecast", fc, compact=True)
    return {"read": read + len(rows), "written": len(rean) + len(oper) + len(rows)}


def ingest_glofas(
    paths: Paths,
    points: list[dict] | None = None,
    f_series: Callable = om.fetch_series,
    f_ens: Callable = om.fetch_ensemble,
    clock: Callable[[], datetime] = lambda: datetime.now(UTC),
    sleep: Callable[[float], None] = time.sleep,
    pause: float = PAUSE_SECONDS,
    backfill: bool = False,
    only: str | None = None,
) -> list[dict]:
    """Un run por punto (`dataset: glofas-<id>`). Una falla de la API en un punto no frena a los demás ni toca
    sus datos previos. `backfill=True` rebaja la reanálisis completa; si no, es incremental."""
    runs = []
    pts = [p for p in (points or load_points()) if only in (None, p["id"])]
    for i, pt in enumerate(pts):
        if i:
            sleep(pause)
        started = clock()
        try:
            st = _ingest_point(paths, pt, f_series, f_ens, started, started.date(), backfill)
            run = new_run(SOURCE_ID, f"glofas-{pt['id']}", started, clock(), "success", read=st["read"], written=st["written"])
        except Exception as exc:  # falla de la fuente: se registra, no se tapa un bug de contrato
            from .io import ContractError

            if isinstance(exc, ContractError):
                raise
            run = new_run(SOURCE_ID, f"glofas-{pt['id']}", started, clock(), "failed", error=f"{type(exc).__name__}: {exc}")
        record_run(paths, run)
        runs.append(run)
    return runs
