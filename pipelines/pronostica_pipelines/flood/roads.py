"""Calles y rutas de OSM (Overpass, ODbL) del área piloto, con el nivel de conexión del terreno en cada vértice.

Sirve para marcar «calles/rutas probablemente anegadas»: un vértice se considera con agua si su `connect_level` es menor o
igual a la cota del agua en su latitud (el mismo criterio que el mapa). Los puentes y túneles no se marcan (el agua pasa por
debajo). Con 30 m de resolución un terraplén angosto no se resuelve: es una orientación, no un parte de transitabilidad.
"""

from __future__ import annotations

import math
from typing import Any

import httpx
import numpy as np

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
USER_AGENT = "PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py)"
LICENSE = "ODbL 1.0 (Open Database License)"
ATTRIBUTION = "© OpenStreetMap contributors (ODbL)"
HIGHWAYS = (
    "motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|"
    "motorway_link|trunk_link|primary_link|secondary_link|tertiary_link"
)
# Orden de importancia (para mostrar primero las rutas) — el índice se publica como `c`.
CLASSES = [
    "motorway",
    "trunk",
    "primary",
    "secondary",
    "tertiary",
    "unclassified",
    "residential",
    "living_street",
]
DENSIFY_M = 60.0  # un vértice como máximo cada 60 m (con 30 m de celda alcanza para no saltear una hondonada)
COORD_DECIMALS = 5
MAX_CONNECT_M = (
    66.0  # solo se publican tramos que alguna vez pueden mojarse (más arriba, ningún nivel del rango llega)
)


def query(bbox: list[float]) -> str:
    w, s, e, n = bbox
    return f'[out:json][timeout:300];\nway["highway"~"^({HIGHWAYS})$"]({s},{w},{n},{e});\nout geom tags;'


def fetch(q: str, client: httpx.Client | None = None) -> dict[str, Any]:
    own = client is None
    client = client or httpx.Client(timeout=httpx.Timeout(360.0), headers={"User-Agent": USER_AGENT})
    try:
        r = client.post(OVERPASS_URL, data={"data": q})
        r.raise_for_status()
        return r.json()
    finally:
        if own:
            client.close()


def _densify(coords: list[tuple[float, float]], step_m: float) -> list[tuple[float, float]]:
    out = [coords[0]]
    for (x0, y0), (x1, y1) in zip(coords[:-1], coords[1:], strict=True):
        lat = math.radians((y0 + y1) / 2)
        dx = (x1 - x0) * 111320.0 * math.cos(lat)
        dy = (y1 - y0) * 110574.0
        n = max(1, math.ceil(math.hypot(dx, dy) / step_m))
        for k in range(1, n + 1):
            out.append((x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n))
    return out


def sample_levels(
    connect: np.ndarray,
    bbox: tuple[float, float, float, float],
    pts: list[tuple[float, float]],
    nodata: float,
) -> list[float | None]:
    h, w = connect.shape
    west, south, east, north = bbox
    out: list[float | None] = []
    for lon, lat in pts:
        c = int((lon - west) / (east - west) * w)
        r = int((north - lat) / (north - south) * h)
        if not (0 <= r < h and 0 <= c < w):
            out.append(None)
            continue
        v = float(connect[r, c])
        out.append(None if v == nodata else v)
    return out


def _hollow_flags(
    mask: np.ndarray, bbox: tuple[float, float, float, float], pts: list[tuple[float, float]]
) -> list[bool]:
    """¿Cada vértice cae en una celda de `mask` (hondonada del relieve dilatada)?"""
    h, w = mask.shape
    west, south, east, north = bbox
    out: list[bool] = []
    for lon, lat in pts:
        c = int((lon - west) / (east - west) * w)
        r = int((north - lat) / (north - south) * h)
        out.append(bool(0 <= r < h and 0 <= c < w and mask[r, c]))
    return out


def build_roads(
    raw: dict[str, Any],
    connect: np.ndarray,
    bbox: tuple[float, float, float, float],
    nodata: float,
    pluvial_keep: np.ndarray | None = None,
) -> dict[str, Any]:
    """Arma las calles publicables: `[id, nombre, clase, puente, [lon,lat…], [nivel de conexión (dm)…]]` en listas paralelas."""
    ways = []
    dropped_dry = 0
    for el in raw.get("elements", []):
        geom = el.get("geometry")
        tags = el.get("tags", {})
        hw = tags.get("highway", "")
        base = hw.removesuffix("_link")
        if el.get("type") != "way" or not geom or len(geom) < 2 or base not in CLASSES:
            continue
        pts = _densify([(g["lon"], g["lat"]) for g in geom], DENSIFY_M)
        lv = sample_levels(connect, bbox, pts, nodata)
        known = [v for v in lv if v is not None]
        in_hollow = pluvial_keep is not None and any(_hollow_flags(pluvial_keep, bbox, pts))
        if not in_hollow and (not known or min(known) > MAX_CONNECT_M):
            dropped_dry += 1
            continue
        bridge = tags.get("bridge") not in (None, "no") or tags.get("tunnel") not in (None, "no")
        ways.append(
            {
                "id": el["id"],
                "n": tags.get("name") or tags.get("ref") or "",
                "c": CLASSES.index(base),
                "b": 1 if bridge else 0,
                "p": [[round(x, COORD_DECIMALS), round(y, COORD_DECIMALS)] for x, y in pts],
                # nivel de conexión en decímetros enteros; -1 = sin dato
                "l": [round(v * 10) if v is not None else -1 for v in lv],
            }
        )
    ways.sort(key=lambda w: (w["c"], w["id"]))
    return {"ways": ways, "dropped_never_flooded": dropped_dry, "classes": CLASSES}
