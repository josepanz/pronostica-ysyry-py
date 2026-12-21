"""Búsqueda STAC y lectura por ventana de Sentinel-1 RTC sobre el área piloto."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import UTC, datetime

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.vrt import WarpedVRT

STAC_URL = "https://planetarycomputer.microsoft.com/api/stac/v1"
COLLECTION = "sentinel-1-rtc"
USER_AGENT = "PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py)"
NODATA = -32768.0
MIN_COVERAGE = 0.95  # cobertura mínima del AOI para que el área sea comparable entre pasadas («ok»)
MIN_PARTIAL_COVERAGE = 0.30  # por debajo no se usa la pasada (sin máscara)


@dataclass
class Pass:
    """Una pasada del satélite sobre el AOI (puede estar partida en varias rebanadas «slices»)."""

    start: datetime
    orbit: int
    direction: str
    platform: str
    items: list = field(default_factory=list)

    @property
    def pass_id(self) -> str:
        return f"{self.start.strftime('%Y%m%dT%H%M')}-o{self.orbit}"

    @property
    def date(self) -> str:
        return self.start.date().isoformat()


def open_catalog():
    import pystac_client

    # Sin `modifier`: las URL se firman al leer (`sign_href`); los tokens SAS caducan durante corridas largas.
    return pystac_client.Client.open(STAC_URL)


def sign_href(href: str) -> str:
    import planetary_computer

    return planetary_computer.sign(href)


def search_passes(bbox: list[float], start: str, end: str, catalog=None) -> list[Pass]:
    """Pasadas IW con VV sobre `bbox` entre fechas ISO. Agrupa rebanadas de la misma órbita y fecha."""
    cat = catalog or open_catalog()
    items = list(cat.search(collections=[COLLECTION], bbox=bbox, datetime=f"{start}/{end}").items())
    groups: dict[tuple[str, int], list] = defaultdict(list)
    for it in items:
        if "vv" not in it.assets:
            continue
        p = it.properties
        groups[(it.datetime.date().isoformat(), int(p["sat:relative_orbit"]))].append(it)
    passes = []
    for (_, orbit), its in groups.items():
        its.sort(key=lambda i: i.datetime)
        p0 = its[0].properties
        passes.append(
            Pass(
                start=its[0].datetime.astimezone(UTC),
                orbit=orbit,
                direction=p0.get("sat:orbit_state", ""),
                platform=p0.get("platform", ""),
                items=its,
            )
        )
    return sorted(passes, key=lambda p: p.start)


def read_vv_linear(href: str, dem_profile: dict) -> np.ndarray:
    """VV (gamma0 potencia lineal) promediado a la grilla del DEM (≈30 m, EPSG:4326). NaN = sin dato."""
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tiff"):
        with rasterio.open(sign_href(href)) as src:
            with WarpedVRT(
                src,
                crs=dem_profile["crs"],
                transform=dem_profile["transform"],
                width=dem_profile["width"],
                height=dem_profile["height"],
                resampling=Resampling.average,
                nodata=NODATA,
                src_nodata=NODATA,
            ) as vrt:
                arr = vrt.read(1, masked=True)
    out = arr.astype("float32").filled(np.nan)
    out[~(out > 0)] = np.nan
    return out


def read_pass(p: Pass, dem_profile: dict) -> tuple[np.ndarray, float]:
    """Mosaico de las rebanadas de la pasada (primer dato válido). Devuelve (VV lineal, cobertura)."""
    mosaic = None
    for it in p.items:
        a = read_vv_linear(it.assets["vv"].href, dem_profile)
        mosaic = a if mosaic is None else np.where(np.isnan(mosaic), a, mosaic)
    return mosaic, float(np.isfinite(mosaic).mean())
