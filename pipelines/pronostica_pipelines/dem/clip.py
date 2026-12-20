"""Recorte del Copernicus DEM GLO-30 (COG remoto en S3) por bbox de región."""

from __future__ import annotations

import hashlib
import math
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import rasterio
import yaml
from rasterio.shutil import copy as rio_copy
from rasterio.windows import from_bounds

from ..catalog import new_run, record_run
from ..io import iso, write_validated
from ..paths import CONFIG_DIR, Paths

BASE_URL = "https://copernicus-dem-30m.s3.amazonaws.com"
TERMS_URL = (
    "https://dataspace.copernicus.eu/explore-data/data-collections/"
    "copernicus-contributing-missions/collections-description/COP-DEM"
)
ATTRIBUTION = (
    "Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space "
    "GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved."
)
LICENSE = (
    "Copernicus DEM GLO-30 Public: uso libre para el público general bajo la licencia Copernicus/ESA "
    "(ver source_url); exige el aviso de atribución."
)
WARNINGS = [
    "Es un modelo digital de superficie (DSM): incluye edificios y vegetación.",
    "Resolución ~30 m: no resuelve calles, viviendas ni obras de drenaje.",
    "No es la cota del piso ni la del terreno desnudo; no usar como cota de inundación.",
    "Datum vertical EGM2008 (no coincide con el cero de escala de las estaciones).",
    "El microrelieve queda suavizado por la resolución del modelo.",
]


def tile_name(lat_floor: int, lon_floor: int) -> str:
    ns = f"{'N' if lat_floor >= 0 else 'S'}{abs(lat_floor):02d}_00"
    ew = f"{'E' if lon_floor >= 0 else 'W'}{abs(lon_floor):03d}_00"
    return f"Copernicus_DSM_COG_10_{ns}_{ew}_DEM"


def tiles_for_bbox(bbox: list[float]) -> list[str]:
    w, s, e, n = bbox
    return [
        tile_name(la, lo)
        for la in range(math.floor(s), math.ceil(n))
        for lo in range(math.floor(w), math.ceil(e))
    ]


def clip_region(region: dict, out_dir: Path) -> dict:
    """Recorta una región y devuelve la entrada `files[]` del manifiesto."""
    tiles = tiles_for_bbox(region["bbox"])
    if len(tiles) != 1:
        raise NotImplementedError(f"bbox que cruza {len(tiles)} teselas; solo se soporta 1 por ahora")
    tile = tiles[0]
    url = f"/vsicurl/{BASE_URL}/{tile}/{tile}.tif"
    out_path = out_dir / f"cop-glo30-{region['id']}.tif"
    out_dir.mkdir(parents=True, exist_ok=True)
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif"):
        with rasterio.open(url) as src:
            w, s, e, n = region["bbox"]
            b = src.bounds
            if not (b.left <= w and b.bottom <= s and b.right >= e and b.top >= n):
                raise ValueError(f"bbox {region['bbox']} fuera de los límites de {tile}: {tuple(b)}")
            win = from_bounds(w, s, e, n, src.transform).round_offsets().round_lengths()
            data = src.read(1, window=win).astype("float32")
            transform = src.window_transform(win)
            nodata = src.nodata
            crs = src.crs
        profile = {
            "driver": "GTiff",
            "dtype": "float32",
            "count": 1,
            "crs": crs,
            "transform": transform,
            "height": data.shape[0],
            "width": data.shape[1],
            "nodata": nodata,
        }
        with rasterio.MemoryFile() as mem:
            with mem.open(**profile) as tmp:
                tmp.write(np.asarray(data), 1)
                rio_copy(
                    tmp,
                    out_path,
                    driver="COG",
                    compress="DEFLATE",
                    predictor=3,
                    blocksize=256,
                    overviews="NONE",
                )
    with rasterio.open(out_path) as dst:
        bounds = [round(v, 6) for v in dst.bounds]
        width, height = dst.width, dst.height
    return {
        "path": f"dem/{out_path.name}",
        "bbox": bounds,
        "source_tiles": [tile],
        "sha256": hashlib.sha256(out_path.read_bytes()).hexdigest(),
        "width": width,
        "height": height,
    }


def run_dem(paths: Paths) -> dict:
    started = datetime.now(UTC)
    regions = yaml.safe_load((CONFIG_DIR / "regions.yml").read_text("utf-8"))["regions"]
    out_dir = paths.published / "dem"
    try:
        files = [clip_region(r, out_dir) for r in regions]
    except Exception as exc:
        record_run(
            paths,
            new_run(
                "copernicus-dem-glo30",
                "cop-glo30",
                started,
                datetime.now(UTC),
                "failed",
                error=f"{type(exc).__name__}: {exc}",
            ),
        )
        raise
    manifest = {
        "dataset": "copernicus-dem-glo30",
        "product_type": "DSM",
        "resolution_arcsec": 1,
        "approx_resolution_m": 30,
        "horizontal_crs": "EPSG:4326",
        "vertical_datum": "EGM2008",
        "nodata": None,
        "files": files,
        "license": LICENSE,
        "attribution": ATTRIBUTION,
        "source_url": TERMS_URL,
        "generated_at": iso(started),
        "warnings": WARNINGS,
    }
    with rasterio.open(out_dir / Path(files[0]["path"]).name) as d:
        manifest["nodata"] = d.nodata
    write_validated(out_dir / "manifest.json", "dem-manifest", manifest)
    record_run(
        paths,
        new_run(
            "copernicus-dem-glo30",
            "cop-glo30",
            started,
            datetime.now(UTC),
            "success",
            read=len(files),
            written=len(files),
        ),
    )
    return manifest
