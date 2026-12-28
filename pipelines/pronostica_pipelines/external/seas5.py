"""SEAS5 (CDS): lluvia pronosticada para los próximos meses sobre la cuenca alta, con hindcasts desde 1981."""

from __future__ import annotations

from calendar import monthrange
from datetime import datetime

import numpy as np

from ..io import write_validated
from ..paths import Paths
from .common import (
    NOTICE,
    UPPER_BASIN,
    area_mean,
    cds_retrieve,
    decode_times,
    nwse,
    out_dir,
    raw_dir,
    read_nc,
)

DATASET = "seasonal-monthly-single-levels"
SYSTEM = "51"
FIRST_YEAR = 1981
LEADS = ("1", "2", "3", "4")
CLIM_YEARS = (1993, 2016)  # periodo de referencia habitual del hindcast
ATTRIBUTION = "Contiene información modificada del Copernicus Climate Change Service (SEAS5, ECMWF), vía CDS."
LIMITATIONS = [
    "MODELADO: pronóstico estacional de lluvia; a meses de plazo acierta poco.",
    "Anomalía respecto del promedio del propio modelo (1993–2016) para el mismo mes de inicio y plazo.",
    NOTICE,
]


def month_add(y: int, m: int, k: int) -> tuple[int, int]:
    q, r = divmod(m - 1 + k, 12)
    return y + q, r + 1


def parse(nc: dict) -> dict[tuple[str, int], float]:
    """{(mes de inicio «AAAA-MM», plazo 1..n): mm/mes de la media del ensamble sobre la caja}."""
    (dims, data) = next(iter(nc["vars"].values()))
    coords = nc["coords"]
    lats = coords["latitude"][1]
    series = area_mean(data, lats)
    names = [d for d in dims if not d.startswith(("lat", "lon"))]
    if "number" in names:  # media entre miembros
        with np.errstate(invalid="ignore"):
            series = np.nanmean(series, axis=names.index("number"))
        names.remove("number")
    ref_dim = next(n for n in names if n in ("forecast_reference_time", "time", "indexing_time"))
    lead_dim = next(n for n in names if n != ref_dim)
    series = np.moveaxis(series, names.index(ref_dim), 0).reshape(len(coords[ref_dim][1]), -1)
    leads = coords[lead_dim][1].astype(int)
    out = {}
    for i, t in enumerate(decode_times(coords[ref_dim][1], coords[ref_dim][2])):
        for j, lead in enumerate(leads):
            v = series[i, j]
            if not np.isfinite(v):
                continue
            y, m = month_add(t.year, t.month, int(lead) - 1)
            out[(f"{t:%Y-%m}", int(lead))] = float(v) * 86400 * 1000 * monthrange(y, m)[1]  # m/s → mm/mes
    return out


def anomalies(table: dict[tuple[str, int], float]) -> list[list]:
    """[inicio, anomalía media de los plazos 1–3 (mm/mes), lluvia prevista 1–3 (mm), ídem promedio]."""
    clim: dict[tuple[str, int], list[float]] = {}
    for (init, lead), v in table.items():
        if CLIM_YEARS[0] <= int(init[:4]) <= CLIM_YEARS[1]:
            clim.setdefault((init[5:], lead), []).append(v)
    mean = {k: float(np.mean(v)) for k, v in clim.items()}
    rows = []
    for init in sorted({k[0] for k in table}):
        have = [(table[(init, ld)], mean.get((init[5:], ld))) for ld in (1, 2, 3) if (init, ld) in table]
        if len(have) < 3 or any(c is None for _, c in have):
            continue
        fc, cl = sum(v for v, _ in have), sum(c for _, c in have)
        rows.append([init, round((fc - cl) / 3, 1), round(fc, 1), round(cl, 1)])
    return rows


def ingest(paths: Paths, now: datetime) -> dict:
    cache = raw_dir(paths, "seas5")
    table: dict[tuple[str, int], float] = {}
    for y0 in range(FIRST_YEAR, now.year + 1, 5):
        years = [y for y in range(y0, y0 + 5) if y <= now.year]
        complete = years[-1] < now.year
        tag = f"{y0}" if complete else f"{y0}-{now:%Y%m%d}"
        files = sorted(cache.glob(f"s5-{tag}*.nc"))
        if not files:
            months = range(1, 13)
            req = {
                "originating_centre": "ecmwf", "system": SYSTEM, "variable": ["total_precipitation"],
                "product_type": ["monthly_mean"], "year": [str(y) for y in years],
                "month": [f"{m:02d}" for m in months], "leadtime_month": list(LEADS),
                "area": nwse(UPPER_BASIN), "data_format": "netcdf",
            }  # fmt: skip
            files = cds_retrieve("CDS", DATASET, req, cache / f"s5-{tag}.nc")
        for f in files:
            table.update(parse(read_nc(f)))
    rows = anomalies(table)
    if not rows:
        raise ValueError("SEAS5 sin filas completas")
    doc = {
        "kind": "modelado", "source_id": "seas5", "bbox": UPPER_BASIN, "system": SYSTEM,
        "columns": ["initialized", "anomaly_mm_per_month", "precip_3m_mm", "climatology_3m_mm"], "rows": rows,
        "limitations": LIMITATIONS, "attribution": ATTRIBUTION,
    }  # fmt: skip
    write_validated(out_dir(paths) / "seas5.json", "external-basin-monthly", doc, compact=True)
    last = rows[-1]
    return {"data_until": last[0], "read": len(rows), "latest": {
        "initialized": last[0], "anomaly_mm_per_month": last[1], "precip_3m_mm": last[2], "climatology_3m_mm": last[3]}}  # fmt: skip
