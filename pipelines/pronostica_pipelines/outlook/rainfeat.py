"""Lluvia areal de la cuenca alta del río Paraguay (CHIRPS v3 mensual) como rasgo candidato de la perspectiva (S20).

Polígono: NO es un polígono hidrográfico. Es un bbox documentado, aproximado: la Bacia do Alto Paraguai/Pantanal se
ubica entre ~14° y 23° S y 55° y 60° O (Embrapa, «Delimitação do Pantanal brasileiro e suas sub-regiões»; ANA, BAP
361 666 km²). Se toma el tramo aguas arriba de Ladário (≈ 19° S): lon −59,5…−54,5, lat −19,0…−14,0. Incluye un poco de
terreno fuera de la cuenca. Lectura por ventana HTTP-range de los GeoTIFF mensuales globales (≈ 22 MB, por franjas).

Es un análisis manual (`analyze outlook-rain`): informa los números con y sin el rasgo. Solo entra al pronóstico diario
si mejora el backtest rolling-origin (decisión documentada en docs/methodology/seasonal-outlook.md).
"""

from __future__ import annotations

import json
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

import numpy as np

from ..adapters.chirps import USER_AGENT, areal_mean, cell_window, grid_params
from ..paths import Paths
from . import backtest as bt
from .data import build_data
from .models import Data
from .reconstruct import build

UPPER_BASIN_BBOX = [-59.5, -19.0, -54.5, -14.0]
BASE = "https://data.chc.ucsb.edu/products/CHIRPS/v3.0/monthly/global/tifs"
FIRST = (1981, 1)
RAW_NAME = "chirps-v3-monthly-alto-paraguay.json"


def month_url(y: int, m: int) -> str:
    return f"{BASE}/chirps-v3.0.{y}.{m:02d}.tif"


def fetch_monthly(paths: Paths, until: date, reader=None) -> dict[str, float]:
    """Medias areales mensuales (mm/mes) 1981-01…último mes publicado. Incremental: reusa lo ya guardado."""
    raw = paths.raw / "chirps-monthly" / RAW_NAME
    have: dict[str, float] = json.loads(raw.read_text("utf-8"))["monthly_mm"] if raw.exists() else {}
    x0, y0, res = grid_params()
    w = cell_window(UPPER_BASIN_BBOX, x0, y0, res)
    if reader is None:
        import rasterio
        from rasterio.windows import Window as RW

        env = rasterio.Env(
            GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif",
            GDAL_HTTP_USERAGENT=USER_AGENT, GDAL_HTTP_MAX_RETRY="3", GDAL_HTTP_TIMEOUT="90",
        )  # fmt: skip

        def reader(y: int, m: int):
            with env, rasterio.open(f"/vsicurl/{month_url(y, m)}") as ds:
                return ds.read(1, window=RW(w.col_off, w.row_off, w.width, w.height)), ds.nodata

    todo: list[tuple[int, int]] = []
    y, m = FIRST
    while date(y, m, 1) <= until:
        if f"{y}-{m:02d}" not in have:
            todo.append((y, m))
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)

    def one(ym: tuple[int, int]) -> tuple[str, float | None]:
        try:
            cells, nd = reader(*ym)  # type: ignore[misc]
            r = areal_mean(cells, nd if nd is not None else -9999.0)
            return f"{ym[0]}-{ym[1]:02d}", (r[0] if r else None)
        except Exception:  # mes aún no publicado o falla de red: queda como hueco, se reintenta en otra corrida
            return f"{ym[0]}-{ym[1]:02d}", None

    with ThreadPoolExecutor(max_workers=3) as ex:  # 3 solicitudes simultáneas, como la ingesta diaria
        for key, v in ex.map(one, todo):
            if v is not None:
                have[key] = v
    raw.parent.mkdir(parents=True, exist_ok=True)
    raw.write_text(
        json.dumps({"bbox": UPPER_BASIN_BBOX, "product": "CHIRPS v3.0 monthly", "monthly_mm": dict(sorted(have.items()))}, indent=1) + "\n",
        encoding="utf-8",
    )
    return have


def rain_features(first: date, n: int, monthly: dict[str, float]) -> tuple[np.ndarray, np.ndarray]:
    """rain1/rain3 por día: lluvia del último mes COMPLETO anterior al día y suma de los últimos 3 (NaN si falta alguno).
    Un origen del día D solo conoce meses completos anteriores al mes de D (el producto final llega ~2 semanas tarde)."""
    r1 = np.full(n, np.nan)
    r3 = np.full(n, np.nan)
    for i in range(n):
        d = first + timedelta(days=i)
        y, m = (d.year - 1, 12) if d.month == 1 else (d.year, d.month - 1)
        vals = []
        for _ in range(3):
            vals.append(monthly.get(f"{y}-{m:02d}"))
            y, m = (y - 1, 12) if m == 1 else (y, m - 1)
        if vals[0] is not None:
            r1[i] = vals[0]
            if all(v is not None for v in vals):
                r3[i] = sum(vals)  # type: ignore[arg-type]
    return r1, r3


def compare(d: Data, horizons=(30, 60, 90, 100), first_test_year: int = 2010) -> list[dict]:
    """Pinball/MAE/cobertura nov–ene por periodo y horizonte, con y sin lluvia, sobre orígenes comunes."""
    models = ("clim_change", "ridge_loc", "ridge_loc_rain", "ridge_up", "ridge_up_rain")
    res = bt.run_backtest(d, horizons, first_test_year=first_test_year, models=models)
    year, month = d.year(), d.month()
    rows = []
    for h in horizons:
        if not all((m, h) in res for m in models):
            continue
        common = set.intersection(*[set(res[(m, h)][:, 0].astype(int).tolist()) for m in models])
        for pname, (ya, yb) in {"seleccion": bt.PERIODS["seleccion"], "confirmacion": bt.PERIODS["confirmacion"]}.items():
            for m in models:
                arr = res[(m, h)]
                o = arr[:, 0].astype(int)
                k = np.isin(o, list(common)) & np.isin(month[o], (11, 12, 1)) & (year[o] >= ya) & (year[o] <= yb)
                if k.sum() < 20:
                    continue
                y, q = arr[k, 1], arr[k, 2:5]
                rows.append({
                    "period": pname, "horizon_days": h, "model": m, "n": int(k.sum()),
                    "mae_m": round(float(np.mean(np.abs(y - q[:, 1]))), 4),
                    "pinball_m": round(float(np.mean(bt.pinball(y, q))), 4),
                    "coverage": round(float(np.mean((y >= q[:, 0]) & (y <= q[:, 2]))), 3),
                })  # fmt: skip
    return rows


def run_analysis(paths: Paths, now=None) -> dict:
    from datetime import UTC, datetime

    now = now or datetime.now(UTC)
    rec = build(paths, now)
    if rec is None:
        return {"status": "skipped"}
    d = build_data(paths, rec)
    monthly = fetch_monthly(paths, now.date().replace(day=1) - timedelta(days=1))
    d.rain1, d.rain3 = rain_features(d.first, d.n, monthly)
    rows = compare(d)
    return {"months": len(monthly), "first": min(monthly) if monthly else None, "last": max(monthly) if monthly else None, "rows": rows}
