"""Construye `pluvial/ponding-*.tif` + `pluvial/manifest.json` (comando manual: `pluvial build`)."""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime

import numpy as np
import rasterio
from rasterio.shutil import copy as rio_copy

from ..io import iso, write_validated
from ..paths import Paths
from ..scenarios.build import HYDRO_LAYER, REGION, seeds_from_geojson
from .ponding import (
    DEEP_DEPTH_M,
    MIN_CELLS,
    MIN_DEPTH_M,
    NODATA_CLASS,
    accumulation_classes,
    fill_and_accumulate,
    ponding_classes,
)

NOTICE = (
    "Indicador de hondonadas calculado solo con el relieve (DSM 30 m). No es un mapa de anegamiento ni un "
    "pronóstico: no modela lluvia, red pluvial, desagües ni edificios."
)
METHOD = (
    "Priority-Flood con punteros (Barnes et al. 2014) sobre el DSM Copernicus GLO-30: relleno de depresiones "
    "con desagüe en los bordes de la grilla y en el cauce del río Paraguay; profundidad de relleno = nivel de "
    "relleno − elevación; área aportante por acumulación sobre el árbol de drenaje de la inundación."
)
LIMITATIONS = [
    "El DSM incluye edificios, árboles y estructuras (puentes, terraplenes): una «hondonada» puede ser un error del modelo o un obstáculo que en la realidad tiene alcantarilla o paso de agua.",
    "El error vertical del DSM (metros) es mayor que la profundidad de la mayoría de las hondonadas: la clase indica susceptibilidad, no una profundidad de agua.",
    "No se modela la capacidad de la red pluvial: la red oficial de desagües (municipalidades, ESSAP, MOPC) no es pública. Los drenajes de OpenStreetMap son solo contexto y están muy incompletos.",
    "Los arroyos y canales no son desagües en el cálculo (solo el borde de la grilla y el río Paraguay): las zonas bajas junto a ellos pueden figurar como hondonada.",
    "No hay validación con eventos reales de anegamiento: no se afirma exactitud.",
]


def _sha(p) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def build(paths: Paths) -> dict:
    pub = paths.published
    dem_path = pub / "dem" / f"cop-glo30-{REGION}.tif"
    hydro_path = pub / "hydro" / f"{HYDRO_LAYER}.geojson"
    with rasterio.open(dem_path) as src:
        elev = src.read(1).astype("float32")
        transform, crs, bounds, nodata = src.transform, src.crs, src.bounds, src.nodata
    fc = json.loads(hydro_path.read_text("utf-8"))
    seeds, _ = seeds_from_geojson(fc, elev.shape, transform)
    fill, acc = fill_and_accumulate(elev, seeds, nodata)
    cls, depth = ponding_classes(elev, fill, nodata=nodata)
    invalid = cls == NODATA_CLASS
    acls = accumulation_classes(acc, invalid)
    cell_km2 = float(
        np.mean(
            [
                abs(transform.a)
                * 111.32
                * np.cos(np.radians((bounds.top + bounds.bottom) / 2))
                * abs(transform.e)
                * 110.54
            ]
        )
    )
    out_dir = pub / "pluvial"
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / f"ponding-{REGION}.tif"
    profile = {"driver": "GTiff", "dtype": "uint8", "count": 2, "crs": crs, "transform": transform,
               "height": cls.shape[0], "width": cls.shape[1], "nodata": NODATA_CLASS}  # fmt: skip
    with rasterio.MemoryFile() as mem:
        with mem.open(**profile) as tmp:
            tmp.write(cls, 1)
            tmp.write(acls, 2)
            rio_copy(tmp, out, driver="COG", compress="DEFLATE", predictor=2, blocksize=256, overviews="NONE")
    n1, n2 = int((cls == 1).sum()), int((cls == 2).sum())
    now = datetime.now(UTC)
    manifest = {
        "dataset": "pluvial-ponding",
        "version": "1",
        "method": METHOD,
        "notice": NOTICE,
        "bbox": [round(v, 6) for v in (bounds.left, bounds.bottom, bounds.right, bounds.top)],
        "width": int(cls.shape[1]),
        "height": int(cls.shape[0]),
        "nodata": NODATA_CLASS,
        "file": {"path": f"pluvial/{out.name}", "sha256": _sha(out), "bytes": out.stat().st_size},
        "dem_source": {"path": f"dem/{dem_path.name}", "sha256": _sha(dem_path)},
        "bands": [
            {
                "name": "ponding_class",
                "classes": {"0": "sin hondonada", "1": "hondonada somera", "2": "hondonada profunda"},
            },
            {
                "name": "accumulation_class",
                "classes": {
                    "0": "< 4 celdas aportantes",
                    "1": "4–15",
                    "2": "16–63",
                    "3": "64–255",
                    "4": "≥ 256",
                },
            },
        ],
        "thresholds": {
            "min_depth_m": MIN_DEPTH_M,
            "deep_depth_m": DEEP_DEPTH_M,
            "min_cells": MIN_CELLS,
            "origin": "criterio propio de diseño (no proviene de una fuente); ver docs/methodology/pluvial.md",
        },
        "stats": {
            "shallow_cells": n1,
            "deep_cells": n2,
            "ponding_area_km2": round((n1 + n2) * cell_km2, 1),
            "cell_area_km2": round(cell_km2, 5),
        },
        "outlets": "Bordes de la grilla y celdas atravesadas por líneas OSM del río Paraguay (mismas semillas que los escenarios).",
        "limitations": LIMITATIONS,
        "generated_at": iso(now),
    }
    write_validated(out_dir / "manifest.json", "pluvial-manifest", manifest)
    return manifest
