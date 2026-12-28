"""ERA5-Land mensual (CDS) sobre la cuenca alta: humedad del suelo, escurrimiento y lluvia desde 1950."""

from __future__ import annotations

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

DATASET = "reanalysis-era5-land-monthly-means"
VARIABLES = {
    "volumetric_soil_water_layer_1": "swvl1", "volumetric_soil_water_layer_2": "swvl2",
    "volumetric_soil_water_layer_3": "swvl3", "runoff": "ro", "total_precipitation": "tp",
}  # fmt: skip
FIRST_YEAR = 1950
ATTRIBUTION = "Contiene información modificada del Copernicus Climate Change Service (ERA5-Land, ECMWF), vía CDS."
LIMITATIONS = [
    "MODELADO (reanálisis): no son mediciones de suelo ni pluviómetros.",
    "Promedio de una caja aproximada del alto Paraguay/Pantanal (−59,5…−54,5 / −19…−14), no de la cuenca exacta.",
    NOTICE,
]


def monthly_table(nc: dict) -> dict[str, dict[str, float]]:
    """{«AAAA-MM»: {variable: media de la caja}} desde un netCDF mensual."""
    coords = nc["coords"]
    tname = next(n for n in ("valid_time", "time") if n in coords)
    times = decode_times(coords[tname][1], coords[tname][2])
    lats = coords["latitude"][1]
    out: dict[str, dict[str, float]] = {f"{t:%Y-%m}": {} for t in times}
    for name, (_dims, data) in nc["vars"].items():
        if name not in VARIABLES.values():
            continue
        series = area_mean(data.reshape(len(times), len(lats), data.shape[-1]), lats) if data.size else []
        for t, v in zip(times, series, strict=True):
            if np.isfinite(v):
                out[f"{t:%Y-%m}"][name] = float(v)
    return {k: v for k, v in out.items() if v}


def monthly_rows(table: dict[str, dict[str, float]]) -> list[list]:
    """[mes, humedad 0–100 cm (m³/m³), escurrimiento mm/mes, lluvia mm/mes]. Los flujos vienen en m/día."""
    from calendar import monthrange

    rows = []
    for key in sorted(table):
        v = table[key]
        if not {"swvl1", "swvl2", "swvl3", "ro", "tp"} <= v.keys():
            continue
        days = monthrange(int(key[:4]), int(key[5:]))[1]
        sm = 0.07 * v["swvl1"] + 0.21 * v["swvl2"] + 0.72 * v["swvl3"]
        rows.append([key, round(sm, 4), round(v["ro"] * 1000 * days, 2), round(v["tp"] * 1000 * days, 1)])
    return rows


def ingest(paths: Paths, now: datetime) -> dict:
    cache = raw_dir(paths, "era5land")
    table: dict[str, dict[str, float]] = {}
    for y0 in range(FIRST_YEAR, now.year + 1, 10):
        years = [y for y in range(y0, y0 + 10) if y <= now.year]
        complete = years[-1] < now.year - 1
        tag = f"{y0}" if complete else f"{y0}-{now:%Y%m}"
        files = sorted(cache.glob(f"e5-{tag}*.nc"))
        if not files:
            req = {
                "product_type": ["monthly_averaged_reanalysis"], "variable": list(VARIABLES),
                "year": [str(y) for y in years], "month": [f"{m:02d}" for m in range(1, 13)], "time": ["00:00"],
                "area": nwse(UPPER_BASIN), "data_format": "netcdf", "download_format": "unarchived",
            }  # fmt: skip
            files = cds_retrieve("CDS", DATASET, req, cache / f"e5-{tag}.nc")
        for f in files:
            for k, v in monthly_table(read_nc(f)).items():
                table.setdefault(k, {}).update(v)
    rows = monthly_rows(table)
    if not rows:
        raise ValueError("ERA5-Land sin filas completas")
    doc = {
        "kind": "modelado", "source_id": "era5-land", "bbox": UPPER_BASIN,
        "columns": ["month", "soil_moisture_m3m3", "runoff_mm", "precip_mm"], "rows": rows,
        "limitations": LIMITATIONS, "attribution": ATTRIBUTION,
    }  # fmt: skip
    write_validated(out_dir(paths) / "era5land.json", "external-basin-monthly", doc, compact=True)
    return {"data_until": rows[-1][0], "read": len(rows), "latest": _latest(rows)}


def _latest(rows: list[list]) -> dict:
    """Último mes y su diferencia contra el promedio 1991–2020 del mismo mes."""
    last = rows[-1]
    ref = [r for r in rows if r[0][5:] == last[0][5:] and "1991" <= r[0][:4] <= "2020"]
    anom = {}
    for i, name in ((1, "soil_moisture_pct"), (2, "runoff_pct"), (3, "precip_pct")):
        mean = float(np.mean([r[i] for r in ref])) if ref else 0.0
        anom[name] = round(100 * (last[i] / mean - 1), 1) if mean else None
    return {"month": last[0], "vs_1991_2020": anom}
