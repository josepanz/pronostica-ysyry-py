"""Terreno para la conectividad: FABDEM (Copernicus sin edificios ni bosques) y «quemado» de cauces.

FABDEM V1-2 (Hawker et al., 2022, ERL 17 024016; Univ. de Bristol): derivado de Copernicus GLO-30 con alturas de
edificios y árboles removidas por aprendizaje automático. Licencia CC BY-NC-SA 4.0 (uso no comercial, compartir igual,
atribución). Se lee del espejo público `links-ads/fabdem` (Hugging Face, sin credenciales); los valores son los de Bristol.
"""

from __future__ import annotations

import hashlib
import math
from pathlib import Path

import numpy as np
import rasterio
from rasterio.features import rasterize
from rasterio.shutil import copy as rio_copy
from rasterio.windows import from_bounds

FABDEM_BASE = "https://huggingface.co/buckets/links-ads/fabdem/resolve/tiles"
FABDEM_LICENSE = "CC BY-NC-SA 4.0"
FABDEM_LICENSE_URL = "https://creativecommons.org/licenses/by-nc-sa/4.0/"
FABDEM_PAPER = "Hawker, L. et al. (2022). A 30 m global map of elevation with forests and buildings removed. Environmental Research Letters 17(2), 024016."
FABDEM_ATTRIBUTION = (
    "FABDEM V1-2 (Hawker et al., 2022, Univ. de Bristol), CC BY-NC-SA 4.0, producido con Copernicus WorldDEM-30 © DLR e.V. "
    "2010-2014 y © Airbus Defence and Space GmbH 2014-2018 provistos bajo COPERNICUS por la Unión Europea y la ESA; todos "
    "los derechos reservados. Este recorte y lo derivado de él (nivel de conexión) se redistribuyen bajo CC BY-NC-SA 4.0."
)
NODATA = -9999.0

# Anchos y profundidades de quemado (m) por tipo de cauce OSM. Se calibran (ver calibrate.py); 0 = no se quema.
BURN_KINDS = ("stream", "river", "canal", "culvert")


def fabdem_tile_url(lat_floor: int, lon_floor: int) -> str:
    """URL del COG de una tesela de 1°x1°. Los zips de Bristol son de 10°x10° (carpeta `S30W060-S20W050`)."""
    lat10 = math.floor(lat_floor / 10) * 10
    lon10 = math.floor(lon_floor / 10) * 10

    def tag(la: int, lo: int) -> str:
        return f"{'N' if la >= 0 else 'S'}{abs(la):02d}{'E' if lo >= 0 else 'W'}{abs(lo):03d}"

    folder = f"{tag(lat10, lon10)}-{tag(lat10 + 10, lon10 + 10)}_FABDEM_V1-2"
    return f"/vsicurl/{FABDEM_BASE}/{folder}/{tag(lat_floor, lon_floor)}_FABDEM_V1-2.tif"


def read_window(
    bbox: tuple[float, float, float, float], like_transform, width: int, height: int
) -> np.ndarray:
    """Lee FABDEM alineado a una grilla de 1″ ya existente (la del DEM GLO-30 piloto). Una sola tesela."""
    w, s, e, n = bbox
    la, lo = math.floor(s), math.floor(w)
    if math.floor(n - 1e-9) != la or math.floor(e - 1e-9) != lo:
        raise NotImplementedError("el bbox cruza teselas de FABDEM; leer por tesela y mosaicar")
    with rasterio.Env(
        GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
        CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif",
        GDAL_HTTP_MAX_RETRY="3",
    ):
        with rasterio.open(fabdem_tile_url(la, lo)) as src:
            win = from_bounds(w, s, e, n, src.transform).round_offsets().round_lengths()
            a = src.read(1, window=win).astype("float32")
    if a.shape != (height, width):
        raise ValueError(f"FABDEM {a.shape} no coincide con la grilla {(height, width)}")
    a[a == NODATA] = np.nan
    return a


def burn_streams(
    elev: np.ndarray,
    lines: list[dict],
    transform,
    depth_m: float,
    kinds: tuple[str, ...] = BURN_KINDS,
    skip: np.ndarray | None = None,
) -> tuple[np.ndarray, int]:
    """Baja `depth_m` la elevación de las celdas atravesadas por cauces OSM (arroyos, canales, alcantarillas).

    Cubre cauces más angostos que una celda de 30 m y los cruces bajo puentes y terraplenes que un DEM no resuelve.
    `lines`: geometrías GeoJSON `LineString` con `properties.kind`; `skip`: celdas que no se tocan (semillas del río).
    Devuelve (terreno quemado, celdas quemadas). El valor de profundidad sale de la calibración, no de una norma.
    """
    geoms = [
        f["geometry"]
        for f in lines
        if f["properties"].get("kind") in kinds and f["geometry"]["type"] == "LineString"
    ]
    if depth_m <= 0 or not geoms:
        return elev.copy(), 0
    mask = rasterize(
        [(g, 1) for g in geoms], out_shape=elev.shape, transform=transform, all_touched=True, dtype="uint8"
    ).astype(bool)
    if skip is not None:
        mask &= ~skip
    out = elev.copy()
    out[mask] = out[mask] - depth_m
    return out, int(mask.sum())


def write_cog(path: Path, data: np.ndarray, profile: dict, decimals: int = 2) -> None:
    arr = np.round(np.nan_to_num(data.astype("float64"), nan=NODATA), decimals).astype("float32")
    prof = {"driver": "GTiff", "dtype": "float32", "count": 1, "crs": profile["crs"], "transform": profile["transform"],
            "height": arr.shape[0], "width": arr.shape[1], "nodata": NODATA}  # fmt: skip
    path.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.MemoryFile() as mem:
        with mem.open(**prof) as tmp:
            tmp.write(arr, 1)
            rio_copy(
                tmp, path, driver="COG", compress="DEFLATE", predictor=3, blocksize=256, overviews="NONE"
            )


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()
