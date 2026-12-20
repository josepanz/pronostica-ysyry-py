"""Construye `scenarios/connect-level-*.tif` + `scenarios/manifest.json` (comando manual)."""

from __future__ import annotations

import hashlib
import json
import time
import unicodedata
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import rasterio
import yaml
from rasterio.features import rasterize
from rasterio.shutil import copy as rio_copy

from ..io import iso, write_validated
from ..paths import CURATED_DIR, Paths
from .connect import NODATA_LEVEL, aggregates, connect_level

REGION = "gran-asuncion-limpio"
HYDRO_LAYER = "osm-pilot"
STEP_M = 0.25
RANGE_ABOVE_M = 15.0
NOTICE = (
    "Escenario hipotético calculado solo con el relieve (DSM 30 m). No considera caudal, duración, "
    "diques, desagües ni edificios. No es una predicción ni una alerta."
)
METHOD = (
    "Priority-flood / minimax (Dijkstra, 8 vecinos): nivel mínimo de superficie de agua al que cada celda "
    "queda conectada a una semilla del río por un camino cuyo punto más alto no lo supera."
)
SEED_RULE = (
    "Semillas = celdas atravesadas por las líneas OSM kind=river cuyo nombre contiene «Paraguay» (cauce "
    "principal). Los afluentes y arroyos (Itay, Yukyry, Salado, Pilcomayo…) NO son semillas: se inundan "
    "solo por conectividad. Los espejos de agua OSM (natural=water) tampoco: al probarlos, los que tocan el "
    "cauce elevaban el p95 de las semillas a ~61,6 m (lagunas en cota alta) y falseaban niveles bajos."
)
WARNINGS = [
    "Screening topográfico con un DSM de 30 m (incluye edificios y vegetación): no es un mapa de inundación, un pronóstico ni un mapa de riesgo.",
    "No considera caudal, duración, diques, desagües, bombeo ni edificios; la conexión por 8 vecinos puede atravesar obstáculos que el DSM no resuelve (o ignorar los que sí existen).",
    "El cauce del río en el DSM está aplanado por el productor del modelo; las semillas toman su elevación, no el nivel real del agua.",
    "OSM puede estar incompleto o desalineado: una semilla desplazada cambia el resultado cerca de la orilla.",
    "Ver docs/methodology/flood-simulation.md para supuestos y límites.",
]


def _norm(s: str) -> str:
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()


def is_main_river(props: dict) -> bool:
    return props.get("kind") == "river" and "paraguay" in _norm(props.get("name") or "")


def seeds_from_geojson(fc: dict, shape: tuple[int, int], transform) -> tuple[np.ndarray, dict]:
    """Rasteriza las semillas (ver SEED_RULE). Devuelve (máscara bool, conteos)."""
    lines = [f["geometry"] for f in fc["features"] if is_main_river(f["properties"])]
    river = (
        rasterize(
            [(g, 1) for g in lines], out_shape=shape, transform=transform, all_touched=True, dtype="uint8"
        ).astype(bool)
        if lines
        else np.zeros(shape, bool)
    )
    return river, {"river_ways": len(lines), "river_cells": int(river.sum())}


def _sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def _gauge_and_presets() -> tuple[dict, list[dict]]:
    g = yaml.safe_load((CURATED_DIR / "gauge_datum.yml").read_text("utf-8"))
    st = g["stations"][0]
    a = g["assumptions"]
    gauge = {
        "station_id": st["station_id"],
        "zero_msnm": st["zero_msnm"],
        "zero_datum": st["zero_datum"],
        "dem_datum": st["dem_datum"],
        "datum_uncertainty_m": st["datum_uncertainty_m"],
        "dem_uncertainty_m": a["dem_vertical_uncertainty_m"],
        "vertical_uncertainty_m": a["vertical_uncertainty_m"],
        "slope_cm_per_km": a["slope_cm_per_km"],
        "port": st["port"],
        "source_url": st["source_url"],
        "accessed_on": st["accessed_on"],
        "verification": st["verification"],
        "distance_assumption": a["distance_assumption"],
    }
    presets = yaml.safe_load((CURATED_DIR / "level_presets.yml").read_text("utf-8"))["presets"]
    return gauge, presets


def build(paths: Paths) -> dict:
    t0 = time.perf_counter()
    pub = paths.published
    dem_path = pub / "dem" / f"cop-glo30-{REGION}.tif"
    hydro_path = pub / "hydro" / f"{HYDRO_LAYER}.geojson"
    with rasterio.open(dem_path) as src:
        elev = src.read(1).astype("float32")
        transform, crs, bounds, nodata = src.transform, src.crs, src.bounds, src.nodata
    fc = json.loads(hydro_path.read_text("utf-8"))
    seeds, seed_info = seeds_from_geojson(fc, elev.shape, transform)
    if not seeds.any():
        raise RuntimeError("sin semillas: no hay líneas del río Paraguay en la capa hidrográfica")
    t1 = time.perf_counter()
    level = connect_level(elev, seeds, nodata)
    t2 = time.perf_counter()

    se = elev[seeds & (level != NODATA_LEVEL)]
    p5, p50, p95 = (round(float(np.percentile(se, q)), 2) for q in (5, 50, 95))
    min_m = float(np.floor(p5 / STEP_M) * STEP_M)
    max_m = float(np.ceil((p95 + RANGE_ABOVE_M) / STEP_M) * STEP_M)
    bbox = (bounds.left, bounds.bottom, bounds.right, bounds.top)
    cotas, areas, cells = aggregates(level, bbox, min_m, max_m, STEP_M)

    out_dir = pub / "scenarios"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / f"connect-level-{REGION}.tif"
    data = np.round(level.astype("float64"), 2).astype("float32")  # centímetros: mejora la compresión
    profile = {"driver": "GTiff", "dtype": "float32", "count": 1, "crs": crs, "transform": transform,
               "height": data.shape[0], "width": data.shape[1], "nodata": NODATA_LEVEL}  # fmt: skip
    with rasterio.MemoryFile() as mem:
        with mem.open(**profile) as tmp:
            tmp.write(data, 1)
            rio_copy(
                tmp, out_path, driver="COG", compress="DEFLATE", predictor=3, blocksize=256, overviews="NONE"
            )
    gauge, presets = _gauge_and_presets()
    now = datetime.now(UTC)
    manifest = {
        "dataset": "scenario-connect-level",
        "version": "1",
        "method": METHOD,
        "notice": NOTICE,
        "vertical_datum": "EGM2008",
        "bbox": [round(v, 6) for v in bbox],
        "width": int(data.shape[1]),
        "height": int(data.shape[0]),
        "nodata": NODATA_LEVEL,
        "file": {
            "path": f"scenarios/{out_path.name}",
            "sha256": _sha(out_path),
            "bytes": out_path.stat().st_size,
        },
        "dem_source": {"path": f"dem/{dem_path.name}", "sha256": _sha(dem_path)},
        "seeds": {
            "description": SEED_RULE + f" Conteos: {seed_info}.",
            "hydro_layer": HYDRO_LAYER,
            "hydro_sha256": _sha(hydro_path),
            "cell_count": int(seeds.sum()),
            "elevation_m": {"p5": p5, "p50": p50, "p95": p95},
            "wbm": None,
        },
        "suggested_range": {"min_m": min_m, "max_m": max_m, "step_m": STEP_M},
        "aggregates": {"min_m": min_m, "step_m": STEP_M, "area_km2": areas, "cells": cells},
        "gauge": gauge,
        "presets": presets,
        "warnings": WARNINGS,
        "generated_at": iso(now),
    }
    write_validated(out_dir / "manifest.json", "scenario-manifest", manifest)
    from .trend import build_trend

    build_trend(paths)
    manifest["_timing"] = {
        "rasterize_s": round(t1 - t0, 1),
        "connect_s": round(t2 - t1, 1),
        "total_s": round(time.perf_counter() - t0, 1),
    }
    return manifest
