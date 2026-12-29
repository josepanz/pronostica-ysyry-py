"""GloFAS estacional (EWDS): pronóstico de caudal por ensamble a ~7 meses y reforecast (pasado) en Asunción."""

from __future__ import annotations

import os
import time
from collections import defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path

import numpy as np

from ..glofas import load_points
from ..io import write_validated
from ..paths import Paths
from .common import NOTICE, cds_retrieve, decode_times, out_dir, raw_dir, read_nc

# El dataset `cems-glofas-seasonal-reforecast` está retirado (403 «deprecated»): el pasado re-corrido de la
# versión 4.0 (desde 1981) se pide al mismo dataset estacional.
FORECAST_DATASET = "cems-glofas-seasonal"
FORECAST_LEADS = [str(h) for h in range(120, 5161, 120)]  # cada 5 días hasta ~7 meses
REFC_LEADS = [str(h) for h in (24, *range(240, 3601, 240))]  # día 1 y cada 10 días hasta 150
REFC_YEARS = list(range(1981, 2024))
REFC_MONTHS = ("10", "11", "12", "01", "02", "03")  # las épocas que se evalúan (cada pedido ≤ 150 unidades de EWDS)
REFC_BUDGET_SECONDS = int(os.environ.get("GLOFAS_REFC_BUDGET", "1500"))  # un pedido puede quedar >30 min en cola: no se empieza otro pasado el tope (las corridas solo-GloFAS usan más)
ATTRIBUTION = "Copernicus Emergency Management Service (GloFAS), JRC/ECMWF, vía EWDS. Contiene información de Copernicus modificada."
LIMITATIONS = [
    "MODELADO: caudal simulado, no una medición ni un nivel del río.",
    "El ensamble no está calibrado: p10–p90 es la dispersión de los miembros, no una probabilidad.",
    NOTICE,
]


def _area(points: list[dict]) -> list[float]:
    lats = [p["requested"]["lat"] for p in points]
    lons = [p["requested"]["lon"] for p in points]
    return [round(max(lats) + 0.1, 2), round(min(lons) - 0.1, 2), round(min(lats) - 0.1, 2), round(max(lons) + 0.1, 2)]


def cell_series(nc: dict, lat: float, lon: float) -> tuple[list[tuple[date, date, int, float]], tuple[float, float]]:
    """Filas (inicio, fecha válida, miembro, m³/s) de la celda de río más cercana (±1 celda: la de mayor caudal)."""
    (dims, data), = list(nc["vars"].values())[:1]
    coords = nc["coords"]
    la = coords[next(d for d in dims if d.startswith("lat"))][1]
    lo = coords[next(d for d in dims if d.startswith("lon"))][1]
    i, j = int(np.argmin(abs(la - lat))), int(np.argmin(abs(lo - lon)))
    ax_lat = next(k for k, d in enumerate(dims) if d.startswith("lat"))
    ax_lon = next(k for k, d in enumerate(dims) if d.startswith("lon"))
    moved = np.moveaxis(data, (ax_lat, ax_lon), (-2, -1))
    i0, j0 = max(i - 1, 0), max(j - 1, 0)
    block = moved[..., i0 : i + 2, j0 : j + 2].reshape(-1, len(la[i0 : i + 2]) * len(lo[j0 : j + 2]))
    k = int(np.nanargmax(np.nan_to_num(block).mean(axis=0)))
    bi, bj = divmod(k, len(lo[j0 : j + 2]))
    series = moved[..., i0 + bi, j0 + bj]
    rest = [d for d in dims if not d.startswith(("lat", "lon"))]

    def expand(name: str) -> np.ndarray | None:
        """Coordenada `name` (tiempo o número) difundida a la forma de `series`."""
        if name not in coords:
            return None
        cdims, values, _ = coords[name]
        if not set(cdims) <= set(rest):
            return None
        shape = [series.shape[rest.index(d)] if d in cdims else 1 for d in rest]
        order = [cdims.index(d) for d in rest if d in cdims]
        return np.broadcast_to(np.transpose(values, order).reshape(shape), series.shape) if cdims else np.full(series.shape, values)

    def times(name: str) -> list[datetime] | None:
        arr = expand(name)
        return decode_times(arr, coords[name][2]) if arr is not None else None

    valid = times("valid_time")
    ref = times("forecast_reference_time") or (times("time") if "valid_time" in coords else None)
    if valid is None and ref is not None:
        lead = expand("step") if expand("step") is not None else expand("forecast_period")
        valid = [r + timedelta(hours=float(h)) for r, h in zip(ref, np.ravel(lead), strict=True)]
    if valid is None:
        raise ValueError(f"netCDF sin fecha válida: dims={dims} coords={sorted(coords)}")
    number = expand("number")
    members = np.ravel(number).astype(int) if number is not None else np.zeros(series.size, int)
    if ref is None:
        ref = [min(valid) - timedelta(days=1)] * series.size
    rows = [
        (r.date(), v.date(), int(m), float(q))
        for r, v, m, q in zip(ref, valid, members, np.ravel(series), strict=True)
        if np.isfinite(q)
    ]
    return rows, (float(la[i0 + bi]), float(lo[j0 + bj]))


def monthly_quantiles(rows: list[tuple[date, date, int, float]]) -> list[list]:
    """Media mensual por miembro y luego p10/p50/p90 entre miembros: [«AAAA-MM», p10, p50, p90, miembros, días]."""
    per: dict[tuple[str, int], list[float]] = defaultdict(list)
    for _, v, m, q in rows:
        per[(f"{v:%Y-%m}", m)].append(q)
    months: dict[str, list[tuple[float, int]]] = defaultdict(list)
    for (month, _), vals in per.items():
        months[month].append((float(np.mean(vals)), len(vals)))
    out = []
    for month in sorted(months):
        vals = [v for v, _ in months[month]]
        p10, p50, p90 = np.quantile(vals, (0.1, 0.5, 0.9))
        out.append([month, round(float(p10), 1), round(float(p50), 1), round(float(p90), 1), len(vals), max(n for _, n in months[month])])
    return out


def _download_forecast(paths: Paths, y: int, m: int, points: list[dict]) -> list[Path]:
    target = raw_dir(paths, "glofas-seasonal") / f"fc-{y}{m:02d}.nc"
    cached = sorted(target.parent.glob(f"fc-{y}{m:02d}*.nc"))
    if cached:
        return cached
    req = {
        "system_version": ["version_5_0"], "timespan": ["time_mean"],
        "variable": "average_river_discharge_in_the_last_24_hours", "year": [str(y)], "month": [f"{m:02d}"],
        "leadtime_hour": FORECAST_LEADS, "area": _area(points), "data_format": "netcdf", "download_format": "zip",
    }  # fmt: skip
    return cds_retrieve("EWDS", FORECAST_DATASET, req, target)


def ingest(paths: Paths, now: datetime) -> dict:
    points = load_points()
    errors = []
    y, m = now.year, now.month
    for _ in range(3):  # el mes en curso puede no estar publicado todavía
        try:
            files = _download_forecast(paths, y, m, points)
            break
        except Exception as exc:
            from .common import Skipped

            if isinstance(exc, Skipped):
                raise
            errors.append(f"{y}-{m:02d}: {type(exc).__name__}: {str(exc)[:200]}")
            y, m = (y - 1, 12) if m == 1 else (y, m - 1)
    else:
        raise RuntimeError("; ".join(errors))
    ncs = [read_nc(f) for f in files]
    out = []
    for p in points:
        rows, cell = [], None
        for nc in ncs:
            r, cell = cell_series(nc, p["requested"]["lat"], p["requested"]["lon"])
            rows += r
        out.append({"point_id": p["id"], "station_id": p.get("station_id"), "name": p["name"],
                    "cell": {"lat": round(cell[0], 3), "lon": round(cell[1], 3)}, "months": monthly_quantiles(rows)})  # fmt: skip
    doc = {
        "kind": "modelado", "unit": "m3/s", "initialized": f"{y}-{m:02d}-01", "system_version": "version_5_0",
        "columns": ["month", "p10", "p50", "p90", "members", "lead_steps"], "points": out,
        "limitations": LIMITATIONS, "attribution": ATTRIBUTION,
    }  # fmt: skip
    write_validated(out_dir(paths) / "glofas-seasonal.json", "external-seasonal-discharge", doc, compact=True)
    asu = next((p for p in out if p["point_id"] == "asuncion"), out[0])
    return {"data_until": asu["months"][-1][0], "read": sum(len(p["months"]) for p in out),
            "latest": {"initialized": doc["initialized"], "point": asu["name"], "months": asu["months"]}}  # fmt: skip


def reforecast(paths: Paths, point_id: str = "asuncion") -> dict[date, list[tuple[int, float]]]:
    """{inicio: [(días de plazo, mediana m³/s), …]} del pasado v4.0 en Asunción (1981–2023, inicios de oct–mar)."""
    p = next(p for p in load_points() if p["id"] == point_id)
    lat, lon = p["requested"]["lat"], p["requested"]["lon"]
    cache = raw_dir(paths, "glofas-reforecast")
    rows: list[tuple[date, date, int, float]] = []
    started, missing = time.monotonic(), 0
    for year in REFC_YEARS:
        files = sorted(cache.glob(f"rf-{year}*.nc"))
        if not files:
            if time.monotonic() - started > REFC_BUDGET_SECONDS:
                missing += 1
                continue
            req = {
                "system_version": ["version_4_0"], "timespan": ["time_mean"],
                "variable": "average_river_discharge_in_the_last_24_hours", "year": [str(year)],
                "month": list(REFC_MONTHS), "leadtime_hour": REFC_LEADS,
                "area": [round(lat + 0.06, 2), round(lon - 0.06, 2), round(lat - 0.06, 2), round(lon + 0.06, 2)],
                "data_format": "netcdf", "download_format": "zip",
            }  # fmt: skip
            files = cds_retrieve("EWDS", FORECAST_DATASET, req, cache / f"rf-{year}.nc")
            print(f"external reforecast: bajado {year}", flush=True)
        for f in files:
            rows += cell_series(read_nc(f), lat, lon)[0]
    if missing:  # no se evalúa con el pasado a medias
        raise RuntimeError(f"pasado de GloFAS incompleto: {len(REFC_YEARS) - missing} de {len(REFC_YEARS)} años bajados, se completan en las próximas corridas")
    per: dict[tuple[date, int], list[float]] = defaultdict(list)
    for r, v, _, q in rows:
        per[(r, (v - r).days)].append(q)
    out: dict[date, list[tuple[int, float]]] = defaultdict(list)
    for (r, lead), vals in sorted(per.items()):
        out[r].append((lead, float(np.median(vals))))
    return dict(out)
