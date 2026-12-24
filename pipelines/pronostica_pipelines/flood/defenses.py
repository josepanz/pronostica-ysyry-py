"""Defensas contra el río (costaneras, terraplenes, muros) tomadas de OSM y su cota estimada con FABDEM.

Una defensa se agrega al terreno como una «pared» de altura `cota estimada − margen`: el río solo entra detrás cuando supera
esa altura (o rodea los extremos). La cota es el percentil 75 del relieve a lo largo de la línea, NO el máximo: el máximo cae en
barrancas y accesos (en Asunción hay tramos a 81 m s.n.m.) y afirmaría una protección que no existe. FABDEM deriva de datos de
2011–2015 y no ve obras posteriores: la cota puede quedar por debajo de la real (el mapa dibuja agua de más, no de menos).
"""

from __future__ import annotations

import math
import re
from typing import Any

import numpy as np
from rasterio.features import rasterize
from scipy.ndimage import distance_transform_edt

from .roads import _densify

CREST_PERCENTILE = 75
MARGIN_M = 1.0
SAMPLE_M = 30.0
MIN_WALL_LENGTH_M = 300.0  # muros de contención más cortos son de jardines o taludes puntuales
MIN_RAISE_M = 0.25
MAX_RIVER_CELLS = 50  # ≈ 1,5 km: más lejos no es una defensa contra el río
MAX_WALL_CELLS = 30  # ≈ 900 m: un muro de contención más lejos de la orilla es un talud, no una defensa
ROAD_CLASSES = ("trunk", "primary", "secondary", "tertiary")
NAME_RE = re.compile(r"costanera|defensa costera|muro de defensa", re.IGNORECASE)


def overpass_selectors(bbox: list[float]) -> list[str]:
    w, s, e, n = bbox
    b = f"({s},{w},{n},{e})"
    roads = "|".join(ROAD_CLASSES)
    return [
        f'way["man_made"~"^(dyke|embankment)$"]{b};',
        f'way["embankment"="dyke"]{b};',
        f'way["barrier"="retaining_wall"]{b};',
        f'way["highway"~"^({roads})$"]["name"~"Costanera|Defensa Costera|Muro de Defensa",i]{b};',
    ]


def length_m(coords: list[tuple[float, float]]) -> float:
    total = 0.0
    for (x0, y0), (x1, y1) in zip(coords[:-1], coords[1:], strict=True):
        lat = math.radians((y0 + y1) / 2)
        total += math.hypot((x1 - x0) * 111320.0 * math.cos(lat), (y1 - y0) * 110574.0)
    return total


def classify(tags: dict[str, str], coords: list[tuple[float, float]]) -> str | None:
    """Tipo de defensa de una vía OSM, o None si no cuenta (puente, ciclovía, proyecto, muro corto…)."""
    if tags.get("bridge") not in (None, "no") or tags.get("tunnel") not in (None, "no"):
        return None
    if tags.get("highway") in ("proposed", "construction"):
        return None
    if tags.get("man_made") == "dyke" or tags.get("embankment") == "dyke":
        return "dique"
    if tags.get("barrier") == "retaining_wall":
        return "muro" if length_m(coords) >= MIN_WALL_LENGTH_M else None
    if tags.get("highway") in ROAD_CLASSES and NAME_RE.search(tags.get("name", "")):
        return "costanera"
    if tags.get("man_made") == "embankment":
        return "terraplén"
    return None


def from_overpass(raw: dict[str, Any]) -> list[dict]:
    """Features GeoJSON (LineString) de las defensas en una respuesta `out geom tags`."""
    out = []
    for el in raw.get("elements", []):
        geom = el.get("geometry")
        if el.get("type") != "way" or not geom or len(geom) < 2:
            continue
        coords = [(g["lon"], g["lat"]) for g in geom]
        tags = el.get("tags", {})
        kind = classify(tags, coords)
        if kind is None:
            continue
        props: dict[str, Any] = {"id": el["id"], "kind": kind}
        if tags.get("name"):
            props["name"] = tags["name"]
        out.append(
            {
                "type": "Feature",
                "properties": props,
                "geometry": {
                    "type": "LineString",
                    "coordinates": [[round(x, 5), round(y, 5)] for x, y in coords],
                },
            }
        )
    out.sort(key=lambda f: f["properties"]["id"])
    return out


def _cells(coords, shape, transform) -> np.ndarray:
    geom = {"type": "LineString", "coordinates": coords}
    return rasterize(
        [(geom, 1)], out_shape=shape, transform=transform, all_touched=True, dtype="uint8"
    ).astype(bool)


def estimate(features: list[dict], elev: np.ndarray, transform, skip: np.ndarray) -> list[dict]:
    """Agrupa las vías por nombre (o tipo) y estima la cota de cada defensa dentro de la grilla. `skip`: semillas del río."""
    groups: dict[str, list[dict]] = {}
    for f in features:
        p = f["properties"]
        groups.setdefault(p.get("name") or p["kind"], []).append(f)
    h, w = elev.shape
    inv = ~transform
    out = []
    to_river = distance_transform_edt(~skip) if skip.any() else np.zeros(elev.shape)
    for name, fs in sorted(groups.items()):
        mask = np.zeros(elev.shape, dtype=bool)
        zs: list[float] = []
        total = 0.0
        ids = []
        for f in fs:
            coords = [(x, y) for x, y in f["geometry"]["coordinates"]]
            line = _cells(coords, elev.shape, transform)
            reach = MAX_WALL_CELLS if f["properties"]["kind"] == "muro" else MAX_RIVER_CELLS
            if not line.any() or to_river[line].min() > reach:
                continue  # fuera de la grilla o demasiado lejos del río
            inside = 0
            for x, y in _densify(coords, SAMPLE_M):
                c, r = inv * (x, y)
                r, c = math.floor(r), math.floor(c)
                if 0 <= r < h and 0 <= c < w and not skip[r, c] and np.isfinite(elev[r, c]):
                    zs.append(float(elev[r, c]))
                    inside += 1
            if inside:
                mask |= line
                total += length_m(coords)
                ids.append(f["properties"]["id"])
        mask &= ~skip
        if not zs or not mask.any():
            continue
        crest = float(np.percentile(zs, CREST_PERCENTILE))
        out.append(
            {
                "name": name,
                "kind": fs[0]["properties"]["kind"],
                "osm_ids": ids,
                "length_m": round(total),
                "crest_m": round(crest, 2),
                "crest_max_m": round(max(zs), 2),
                "wall_m": round(crest - MARGIN_M, 2),
                "mask": mask,
            }
        )
    return out


def apply(elev: np.ndarray, defs: list[dict]) -> np.ndarray:
    """Terreno con las paredes: cada celda de una defensa queda al menos a `cota − margen`."""
    out = elev.copy()
    for d in defs:
        out[d["mask"]] = np.fmax(out[d["mask"]], d["wall_m"])
    return out


def protected_levels(
    base: np.ndarray, defs: list[dict], seeds: np.ndarray, zero_msnm: float, connect
) -> np.ndarray:
    """Por celda protegida: nivel en la escala de referencia (m) hasta el que la defensa la protege; NaN = sin defensa.

    Protegida = su nivel de conexión sube al agregar las paredes. Si protege una sola defensa se usa su cota; si solo lo hacen
    varias juntas, la más baja (la primera que se superaría).
    """
    out = np.full(base.shape, np.nan, dtype="float64")
    if not defs:
        return out
    before = connect(base, seeds)
    after = connect(apply(base, defs), seeds)
    protected = (after > before + MIN_RAISE_M) & (before > -9000)
    for d in defs:
        d["protects_below_level_m"] = round(d["wall_m"] - zero_msnm, 2)
        only = connect(apply(base, [d]), seeds)
        hit = protected & (only > before + MIN_RAISE_M)
        out[hit] = np.fmax(out[hit], d["protects_below_level_m"])
    rest = protected & np.isnan(out)
    out[rest] = min(d["protects_below_level_m"] for d in defs)
    return out


def public(d: dict) -> dict:
    return {k: v for k, v in d.items() if k != "mask"}
