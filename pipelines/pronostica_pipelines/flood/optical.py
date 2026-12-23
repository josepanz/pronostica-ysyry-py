"""Agua observada con Sentinel-2 L2A (MNDWI) sobre la grilla del DEM, para calibrar la simulación.

MNDWI = (verde − SWIR1) / (verde + SWIR1) (Xu, 2006): agua si MNDWI > 0. Las nubes, sombras y cirros se descartan con la
banda SCL. Es una observación óptica: no ve agua bajo nubes ni bajo copas, y el agua turbia puede quedar en el límite.
"""

from __future__ import annotations

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.vrt import WarpedVRT

STAC_URL = "https://planetarycomputer.microsoft.com/api/stac/v1"
COLLECTION = "sentinel-2-l2a"
# SCL: 3 sombra de nube, 8/9 nube media/alta, 10 cirro fino, 0 sin dato, 1 saturado
SCL_BAD = (0, 1, 3, 8, 9, 10)
NODATA = 255


def mndwi(green: np.ndarray, swir1: np.ndarray) -> np.ndarray:
    g = green.astype("float64")
    s = swir1.astype("float64")
    den = g + s
    with np.errstate(divide="ignore", invalid="ignore"):
        out = np.where(den > 0, (g - s) / den, np.nan)
    return out


def classify(green: np.ndarray, swir1: np.ndarray, scl: np.ndarray, threshold: float = 0.0) -> np.ndarray:
    """uint8: 0 sin agua, 1 agua, 255 sin dato (nube, sombra o fuera de la escena)."""
    m = mndwi(green, swir1)
    out = np.where(m > threshold, 1, 0).astype("uint8")
    bad = np.isnan(m) | np.isin(scl, SCL_BAD)
    out[bad] = NODATA
    return out


def _read(href: str, profile: dict, resampling: Resampling) -> np.ndarray:
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif"):
        with (
            rasterio.open(href) as src,
            WarpedVRT(
                src,
                crs=profile["crs"],
                transform=profile["transform"],
                width=profile["width"],
                height=profile["height"],
                resampling=resampling,
                nodata=0,
            ) as vrt,
        ):
            return vrt.read(1)


def water_mask_for_items(items: list, profile: dict) -> np.ndarray:
    """Mosaico de las escenas de una fecha (las teselas MGRS se solapan poco): primer dato válido gana."""
    import planetary_computer

    out = np.full((profile["height"], profile["width"]), NODATA, dtype="uint8")
    for it in items:
        sg = planetary_computer.sign(it)
        # Línea base de procesamiento ≥ 04.00: las reflectancias llevan un desplazamiento de +1000 (BOA_ADD_OFFSET).
        base = str(it.properties.get("s2:processing_baseline", "0"))
        off = 1000.0 if float(base) >= 4.0 else 0.0
        g = _read(sg.assets["B03"].href, profile, Resampling.average).astype("float64") - off
        s = _read(sg.assets["B11"].href, profile, Resampling.average).astype("float64") - off
        c = _read(sg.assets["SCL"].href, profile, Resampling.nearest)
        m = classify(g, s, c)
        take = (out == NODATA) & (m != NODATA)
        out[take] = m[take]
    return out


def search_items(bbox: list[float], date: str, max_cloud: float = 80.0) -> list:
    import pystac_client

    cat = pystac_client.Client.open(STAC_URL)
    s = cat.search(
        collections=[COLLECTION],
        bbox=bbox,
        datetime=f"{date}T00:00:00Z/{date}T23:59:59Z",
        query={"eo:cloud_cover": {"lt": max_cloud}},
    )
    return list(s.items())
