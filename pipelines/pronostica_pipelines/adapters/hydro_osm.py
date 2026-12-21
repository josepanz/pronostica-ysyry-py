"""Hidrografía OSM vía Overpass (ODbL): cursos de agua y espejos de agua del piloto + ríos de Paraguay."""

from __future__ import annotations

import hashlib
import json
import math
from datetime import datetime
from typing import Any

import httpx

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
USER_AGENT = "PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py)"
SOURCE_ID = "osm-hydro"
LICENSE = "ODbL 1.0 (Open Database License)"
ATTRIBUTION = "© OpenStreetMap contributors (ODbL)"
PILOT_LAYER_ID = "osm-pilot"
DRAINAGE_LAYER_ID = "osm-pilot-drainage"
COUNTRY_LAYER_ID = "osm-py-rivers"
PILOT_SIMPLIFY_M = 5.0
COUNTRY_SIMPLIFY_M = 150.0
PILOT_MAX_BYTES = 5_000_000
COUNTRY_MAX_BYTES = 3_000_000
WATERWAYS = ("river", "stream", "canal", "drain", "ditch")
COORD_DECIMALS = 5


def pilot_query(bbox: list[float]) -> str:
    w, s, e, n = bbox
    b = f"{s},{w},{n},{e}"  # Overpass: (sur, oeste, norte, este)
    return (
        "[out:json][timeout:300];\n"
        "(\n"
        f'  way["waterway"~"^({"|".join(WATERWAYS)})$"]({b});\n'
        f'  way["natural"="water"]({b});\n'
        f'  relation["natural"="water"]({b});\n'
        ");\nout geom tags;"
    )


def drainage_query(bbox: list[float]) -> str:
    """Solo contexto pluvial: drenes, zanjas y alcantarillas (tunnel=culvert) del piloto."""
    w, s, e, n = bbox[0], bbox[1], bbox[2], bbox[3]
    b = f"{s},{w},{n},{e}"
    return (
        "[out:json][timeout:300];\n(\n"
        f'  way["waterway"~"^(drain|ditch)$"]({b});\n'
        f'  way["tunnel"="culvert"]({b});\n'
        ");\nout geom tags;"
    )


def country_query() -> str:
    return (
        "[out:json][timeout:300];\n"
        'area["ISO3166-1"="PY"][admin_level=2]->.py;\n'
        'way["waterway"="river"](area.py);\n'
        "out geom tags;"
    )


def fetch_overpass(query: str, client: httpx.Client | None = None) -> dict[str, Any]:
    """Una sola solicitud, sin reintentos (política de uso de Overpass)."""
    own = client is None
    client = client or httpx.Client(timeout=httpx.Timeout(360.0), headers={"User-Agent": USER_AGENT})
    try:
        r = client.post(OVERPASS_URL, data={"data": query})
        r.raise_for_status()
        return r.json()
    finally:
        if own:
            client.close()


# ---- geometría ----


def _project(coords: list[list[float]]) -> list[tuple[float, float]]:
    lat0 = math.radians(sum(c[1] for c in coords) / len(coords))
    kx = 111_320.0 * math.cos(lat0)
    return [(c[0] * kx, c[1] * 110_540.0) for c in coords]


def _perp(p, a, b) -> float:
    dx, dy = b[0] - a[0], b[1] - a[1]
    if dx == 0 and dy == 0:
        return math.hypot(p[0] - a[0], p[1] - a[1])
    t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)))
    return math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))


def simplify(coords: list[list[float]], tol_m: float, closed: bool = False) -> list[list[float]]:
    """Douglas-Peucker con tolerancia en metros (iterativo). Conserva extremos."""
    n = len(coords)
    if tol_m <= 0 or n <= (4 if closed else 2):
        return coords
    pts = _project(coords)
    keep = [False] * n
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        i, j = stack.pop()
        dmax, idx = 0.0, -1
        for k in range(i + 1, j):
            d = _perp(pts[k], pts[i], pts[j])
            if d > dmax:
                dmax, idx = d, k
        if idx != -1 and dmax > tol_m:
            keep[idx] = True
            stack += [(i, idx), (idx, j)]
    out = [c for c, k in zip(coords, keep, strict=True) if k]
    return out if len(out) >= (4 if closed else 2) else coords


def _round(coords):
    return [[round(x, COORD_DECIMALS), round(y, COORD_DECIMALS)] for x, y in coords]


def _dedupe(coords):
    out = []
    for c in coords:
        if not out or out[-1] != c:
            out.append(c)
    return out


def _way_coords(el: dict) -> list[list[float]]:
    return [[g["lon"], g["lat"]] for g in el.get("geometry", [])]


def _stitch_rings(ways: list[list[list[float]]]) -> list[list[list[float]]]:
    """Une fragmentos de contorno por extremos; devuelve solo anillos cerrados."""
    rings, pool = [], [w[:] for w in ways if len(w) >= 2]
    while pool:
        cur = pool.pop()
        progress = True
        while cur[0] != cur[-1] and progress:
            progress = False
            for i, w in enumerate(pool):
                if w[0] == cur[-1]:
                    cur += w[1:]
                elif w[-1] == cur[-1]:
                    cur += w[::-1][1:]
                elif w[-1] == cur[0]:
                    cur = w[:-1] + cur
                elif w[0] == cur[0]:
                    cur = w[::-1][:-1] + cur
                else:
                    continue
                pool.pop(i)
                progress = True
                break
        if cur[0] == cur[-1] and len(cur) >= 4:
            rings.append(cur)
    return rings


def osm_to_features(data: dict[str, Any], tol_m: float) -> tuple[list[dict], dict[str, int]]:
    """Convierte la respuesta `out geom` de Overpass en Features simplificados. Devuelve (features, descartes)."""
    feats: list[dict] = []
    skipped = {"sin_geometria": 0, "anillo_abierto": 0}

    def props(el, kind):
        t = el.get("tags", {})
        p: dict[str, Any] = {"id": f"{el['type']}/{el['id']}", "kind": kind}
        if t.get("name"):
            p["name"] = t["name"]
        return p

    for el in data.get("elements", []):
        tags = el.get("tags", {})
        if el["type"] == "way":
            c = _dedupe(_way_coords(el))
            if len(c) < 2:
                skipped["sin_geometria"] += 1
                continue
            ww = tags.get("waterway")
            if tags.get("tunnel") == "culvert" and ww in (*WATERWAYS, "culvert", None):
                geom = {"type": "LineString", "coordinates": _round(simplify(c, tol_m))}
                feats.append({"type": "Feature", "properties": props(el, "culvert"), "geometry": geom})
            elif ww in WATERWAYS:
                geom = {"type": "LineString", "coordinates": _round(simplify(c, tol_m))}
                feats.append({"type": "Feature", "properties": props(el, ww), "geometry": geom})
            elif tags.get("natural") == "water":
                if c[0] != c[-1] or len(c) < 4:
                    skipped["anillo_abierto"] += 1
                    continue
                ring = _round(simplify(c, tol_m, closed=True))
                feats.append(
                    {
                        "type": "Feature",
                        "properties": props(el, "water"),
                        "geometry": {"type": "Polygon", "coordinates": [ring]},
                    }
                )
        elif el["type"] == "relation" and tags.get("natural") == "water":
            outers = [
                _dedupe([[g["lon"], g["lat"]] for g in m["geometry"]])
                for m in el.get("members", [])
                if m.get("role") == "outer" and m.get("geometry")
            ]
            rings = _stitch_rings(outers)
            if not rings:
                skipped["anillo_abierto"] += 1
                continue
            polys = [[_round(simplify(r, tol_m, closed=True))] for r in rings]
            geom = (
                {"type": "Polygon", "coordinates": polys[0]}
                if len(polys) == 1
                else {"type": "MultiPolygon", "coordinates": polys}
            )
            feats.append({"type": "Feature", "properties": props(el, "water"), "geometry": geom})
    feats.sort(key=lambda f: f["properties"]["id"])
    return feats, skipped


def _iter_coords(geom: dict):
    t, c = geom["type"], geom["coordinates"]
    if t == "LineString":
        yield from c
    elif t == "Polygon":
        for r in c:
            yield from r
    else:
        for p in c:
            for r in p:
                yield from r


def features_bbox(feats: list[dict]) -> list[float]:
    xs, ys = [], []
    for f in feats:
        for x, y in _iter_coords(f["geometry"]):
            xs.append(x)
            ys.append(y)
    if not xs:
        return [0.0, 0.0, 0.0, 0.0]
    return [min(xs), min(ys), max(xs), max(ys)]


def feature_collection_text(feats: list[dict]) -> str:
    fc = {"type": "FeatureCollection", "features": feats}
    return json.dumps(fc, ensure_ascii=False, separators=(",", ":")) + "\n"


def build_manifest(
    *,
    layer_id: str,
    query: str,
    extracted_at: datetime,
    feats: list[dict],
    text: str,
    rel_path: str,
    simplification_m: float,
    limitations: list[str],
    osm_base: str | None,
    coverage_bbox: list[float] | None = None,
) -> dict:
    raw = text.encode("utf-8")
    lim = list(limitations)
    if osm_base:
        lim.insert(0, f"Base de datos OSM al {osm_base} (timestamp reportado por Overpass).")
    return {
        "layer_id": layer_id,
        "source_id": SOURCE_ID,
        "extracted_at": extracted_at.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "query": query,
        "license": LICENSE,
        "attribution": ATTRIBUTION,
        "feature_count": len(feats),
        "bbox": [round(v, COORD_DECIMALS) for v in (coverage_bbox or features_bbox(feats))],
        "simplification_m": simplification_m,
        "files": [{"path": rel_path, "sha256": hashlib.sha256(raw).hexdigest(), "bytes": len(raw)}],
        "limitations": lim,
    }


COMMON_LIMITATIONS = [
    "OpenStreetMap es información colaborativa: puede omitir cauces, canales y arroyos menores, o tener errores de trazado y de nombre.",
    "La cercanía a un curso de agua no implica que un punto se inunde ni descarta que se inunde.",
    "Las geometrías están simplificadas (Douglas-Peucker) y con coordenadas a 5 decimales (~1 m); no sirven para delimitar cauces ni franjas de dominio público.",
]
PILOT_LIMITATIONS = [
    "Incluye waterway=river|stream|canal|drain|ditch y natural=water (espejos de agua); los polígonos de agua se miden por su borde.",
    "Los canales y drenajes urbanos suelen estar muy incompletos en OSM.",
    *COMMON_LIMITATIONS,
]
DRAINAGE_LIMITATIONS = [
    "Solo contexto: waterway=drain|ditch y tunnel=culvert de OpenStreetMap en el área piloto. NO es la red pluvial oficial (municipalidades, ESSAP, MOPC), que no es pública: la capacidad de desagüe NO está modelada.",
    "Los drenajes y alcantarillas urbanos están muy incompletos en OSM: que no aparezca un desagüe no significa que no exista, y que aparezca no significa que funcione.",
    *COMMON_LIMITATIONS,
]
COUNTRY_LIMITATIONS = [
    "Solo waterway=river (ríos principales) en todo Paraguay, con simplificación mayor: menor detalle que el piloto; no incluye arroyos, canales ni espejos de agua.",
    "Los grandes ríos (p. ej. Paraguay, Paraná) figuran en OSM como ejes de línea, no como cauce con orillas.",
    *COMMON_LIMITATIONS,
]
