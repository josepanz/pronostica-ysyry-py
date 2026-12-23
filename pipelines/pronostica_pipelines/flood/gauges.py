"""Construye `scenarios/water-profile.json`: ceros estimados y perfil del agua entre estaciones de la DMH."""

from __future__ import annotations

import csv
import json
import math
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import rasterio
import yaml

from ..dem.clip import BASE_URL, tile_name
from ..io import iso, write_validated
from ..paths import CURATED_DIR, Paths
from . import profile as P

ANCHOR_ID = "dmh-2000086218"
MIN_COMMON_DAYS = 365
RECENT_FROM = "2026-09-01"
GAUGE_RADIUS_CELLS = 20  # ±600 m alrededor de las coordenadas de la estación
SOURCES = [
    "DMH Paraguay, series diarias publicadas (anuarios 2021–2025 y nivel del río 2026).",
    "Copernicus DEM GLO-30 (DSM, EGM2008): agua del río aplanada por el productor del DEM.",
    "OpenStreetMap (ODbL): trazado del río Paraguay para el perfil del DEM.",
    "CEMIT-UNA 2024: cero de la escala de Asunción (54,04 m; medido 54,1073).",
]
LIMITATIONS = [
    "Salvo Asunción (CEMIT-UNA), los ceros de las escalas NO son públicos: son estimaciones con ±1,1 a ±1,3 m de incertidumbre.",
    "El DEM aplana el agua en la fecha de su toma, que no se conoce y difiere entre tramos; la estimación supone que Asunción estaba en `la0_m` ese día.",
    "La relación entre escalas es una regresión lineal diaria sin rezago: en una crecida el agua tarda días en bajar y la superficie real puede alejarse de la regresión (por eso, cuando hay lectura de la fecha, se usa la lectura).",
    "Se interpola entre estaciones con la forma del perfil del DEM: entre estaciones lejanas la pendiente real puede diferir.",
    "No se usaron SWOT (PO.DAAC/Earthdata), Hydroweb ni DAHITI: requieren cuenta de la persona; sin credenciales del dueño del proyecto no se pudo obtener alturas del agua independientes.",
]


def _read_series(path: Path) -> dict[str, float]:
    with path.open(encoding="utf-8") as f:
        rows = list(csv.reader(f))[1:]
    return {r[0]: float(r[1]) for r in rows if len(r) > 1 and r[1] != ""}


def dem_water_height(lat: float, lon: float) -> float:
    """Elevación del agua aplanada en el DEM GLO-30 cerca de la estación: mínimo en ±600 m."""
    t = tile_name(math.floor(lat), math.floor(lon))
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif"):
        with rasterio.open(f"/vsicurl/{BASE_URL}/{t}/{t}.tif") as s:
            r, c = s.index(lon, lat)
            k = GAUGE_RADIUS_CELLS
            a = s.read(1, window=((max(r - k, 0), r + k + 1), (max(c - k, 0), c + k + 1)))
    return float(a.min())


def river_thalweg(paths: Paths) -> tuple[np.ndarray, np.ndarray]:
    """(lat, z) en vértices del río Paraguay (OSM) sobre el DEM GLO-30: mínimo 5×5 alrededor de cada vértice."""
    fc = json.loads((paths.published / "hydro" / "osm-py-rivers.geojson").read_text("utf-8"))
    pts = [
        c
        for f in fc["features"]
        if f["geometry"]["type"] == "LineString" and "Paraguay" in (f["properties"].get("name") or "")
        for c in f["geometry"]["coordinates"]
    ]
    lats, zs = [], []
    tiles: dict[str, rasterio.DatasetReader] = {}
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif"):
        try:
            for lon, lat in pts:
                t = tile_name(math.floor(lat), math.floor(lon))
                if t not in tiles:
                    tiles[t] = rasterio.open(f"/vsicurl/{BASE_URL}/{t}/{t}.tif")
                s = tiles[t]
                r, c = s.index(lon, lat)
                a = s.read(1, window=((max(r - 2, 0), r + 3), (max(c - 2, 0), c + 3)), boundless=False)
                lats.append(lat)
                zs.append(float(a.min()))
        finally:
            for s in tiles.values():
                s.close()
    return np.asarray(lats), np.asarray(zs)


def build_profile(paths: Paths, now: datetime | None = None) -> dict:
    now = now or datetime.now(UTC)
    pub = paths.published
    cfg = yaml.safe_load((CURATED_DIR / "gauge_datum.yml").read_text("utf-8"))["stations"][0]
    anchor_zero = float(cfg["zero_msnm"])
    stations = {s["id"]: s for s in json.loads((pub / "stations.json").read_text("utf-8"))["stations"]}
    series = {
        sid: _read_series(pub / "series" / f"{sid}.csv")
        for sid in stations
        if (pub / "series" / f"{sid}.csv").exists()
    }
    anchor_series = series[ANCHOR_ID]
    chosen: list[str] = []
    for sid, st in stations.items():
        loc = st.get("location")
        if st.get("river") != "Paraguay" or not loc or sid not in series:
            continue
        common = [d for d in series[sid] if d in anchor_series]
        if sid == ANCHOR_ID or len(common) >= MIN_COMMON_DAYS:
            chosen.append(sid)
    gauges = []
    z_dem: dict[str, float] = {}
    for sid in chosen:
        loc = stations[sid]["location"]
        z_dem[sid] = dem_water_height(loc["lat"], loc["lon"])
    z_anchor = z_dem[ANCHOR_ID]
    la0 = round(z_anchor - anchor_zero, 2)
    for sid in chosen:
        st, loc = stations[sid], stations[sid]["location"]
        common = sorted(d for d in series[sid] if d in anchor_series)
        reg = (
            P.regress([anchor_series[d] for d in common], [series[sid][d] for d in common])
            if sid != ANCHOR_ID
            else P.Regression(0.0, 1.0, 0.0, len(common))
        )
        zero, sigma = (
            (anchor_zero, 0.05)
            if sid == ANCHOR_ID
            else P.estimate_zero(z_dem[sid], z_anchor, anchor_zero, reg)
        )
        gauges.append(
            {
                "station_id": sid,
                "name": st["name"],
                "lat": round(loc["lat"], 5),
                "lon": round(loc["lon"], 5),
                "is_anchor": sid == ANCHOR_ID,
                "dem_water_m": z_dem[sid],
                "zero_msnm": zero,
                "zero_sigma_m": sigma,
                "regression": {
                    "a": round(reg.a, 3),
                    "b": round(reg.b, 4),
                    "sigma_m": round(reg.sigma, 3),
                    "n": reg.n,
                    "from": common[0] if common else "",
                    "to": common[-1] if common else "",
                },
            }
        )
    gauges.sort(key=lambda g: g["lat"], reverse=True)  # de norte a sur
    lats, zs = river_thalweg(paths)
    glat = np.array([g["lat"] for g in gauges])
    gz = np.array([g["dem_water_m"] for g in gauges])
    plat, pz = P.monotone_profile(np.concatenate([lats, glat]), np.concatenate([zs, gz]))
    dates = sorted({d for sid in chosen for d in series[sid] if d >= RECENT_FROM})
    recent = {
        "from": RECENT_FROM,
        "dates": dates,
        "levels": {sid: [series[sid].get(d) for d in dates] for sid in chosen},
    }
    data = {
        "dataset": "river-water-profile",
        "version": "1",
        "generated_at": iso(now),
        "method": (P.__doc__ or "").strip().splitlines()[0]
        + " Cero_i = z_DEM_i − (a_i + b_i · L_A0), con L_A = a + b·L entre escalas; ver docs/methodology/flood-simulation.md (S24).",
        "notice": "Ceros estimados (salvo Asunción): estimación no oficial con ±1 m o más de incertidumbre.",
        "anchor": {
            "station_id": ANCHOR_ID,
            "zero_msnm": anchor_zero,
            "source_url": cfg["source_url"],
            "la0_m": la0,
            "la0_sigma_m": P.LA0_SIGMA_M,
        },
        "assumptions": {
            "epoch_sigma_m": P.EPOCH_SIGMA_M,
            "dem_quantization_sigma_m": P.DEM_QUANT_SIGMA_M,
            "min_dem_step_m": P.MIN_DEM_STEP_M,
        },
        "river_profile": {"lat": plat, "z_dem_m": pz},
        "gauges": gauges,
        "recent": recent,
        "sources": SOURCES,
        "limitations": LIMITATIONS,
    }
    write_validated(pub / "scenarios" / "water-profile.json", "water-profile", data)
    return data


def knots_for(profile: dict, date: str | None, level_a: float) -> list[P.Knot]:
    """Cotas del agua en cada estación para una fecha: lectura medida si existe en `recent`; si no, la regresión con Asunción."""
    idx = profile["recent"]["dates"].index(date) if date in profile["recent"]["dates"] else None
    out = []
    plat, pz = profile["river_profile"]["lat"], profile["river_profile"]["z_dem_m"]
    for g in profile["gauges"]:
        measured = profile["recent"]["levels"][g["station_id"]][idx] if idx is not None else None
        if g["is_anchor"]:
            lev = level_a
        elif measured is not None:
            lev = measured
        else:
            lev = g["regression"]["a"] + g["regression"]["b"] * level_a
        d = float(np.interp(g["lat"], plat, pz))
        out.append(P.Knot(lat=g["lat"], z=g["zero_msnm"] + lev, d=d))
    return out


def surface_rows(profile: dict, date: str | None, level_a: float, row_lats: np.ndarray) -> np.ndarray:
    kn = knots_for(profile, date, level_a)
    plat, pz = profile["river_profile"]["lat"], profile["river_profile"]["z_dem_m"]
    return np.array([P.surface_at(float(la), kn, plat, pz) for la in row_lats])
