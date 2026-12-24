"""Lugares de referencia de OSM (Overpass, ODbL) para el mapa y la búsqueda (S28): `ingest poi`.

Una sola consulta por corrida para el área piloto y las zonas del corredor. Publica `poi/places.json`
(contrato `poi`). Falla suave: si Overpass no responde, devuelve un error a medias o trae muchos menos
lugares que lo publicado, queda lo anterior.
"""

from __future__ import annotations

import json
import math
import time
from datetime import UTC, datetime

import httpx
import yaml

from .flood import roads
from .io import iso, validate, write_text_if_changed
from .paths import CONFIG_DIR, CURATED_DIR, Paths

LICENSE = "ODbL 1.0 (Open Database License)"
ATTRIBUTION = "© OpenStreetMap contributors (ODbL)"
MIN_KEEP_RATIO = 0.7  # menos que esto respecto de lo publicado = respuesta incompleta, no se pisa
PLACE_MARGIN_DEG = 0.05
COORD_DECIMALS = 5

# (id, etiqueta, [(clave OSM, valores)]). El orden es la prioridad si un elemento entra en varias categorías.
CATEGORIES: list[tuple[str, str, list[tuple[str, tuple[str, ...]]]]] = [
    ("supermercado", "Supermercado o despensa", [("shop", ("supermarket", "convenience", "wholesale"))]),
    ("estacion", "Estación de servicio", [("amenity", ("fuel",))]),
    (
        "salud",
        "Hospital o centro de salud",
        [("amenity", ("hospital", "clinic")), ("healthcare", ("hospital", "centre", "clinic"))],
    ),
    ("farmacia", "Farmacia", [("amenity", ("pharmacy",))]),
    ("escuela", "Escuela, colegio o universidad", [("amenity", ("school", "college", "university"))]),
    ("iglesia", "Iglesia o templo", [("amenity", ("place_of_worship",))]),
    ("policia", "Comisaría", [("amenity", ("police",))]),
    ("bomberos", "Bomberos", [("amenity", ("fire_station",))]),
    (
        "shopping",
        "Shopping o mercado",
        [("shop", ("mall", "department_store")), ("amenity", ("marketplace",))],
    ),
    ("plaza", "Plaza o parque", [("leisure", ("park",)), ("place", ("square",))]),
    ("publico", "Municipalidad u oficina pública", [("amenity", ("townhall", "courthouse", "post_office"))]),
    (
        "transporte",
        "Terminal o puerto",
        [("amenity", ("bus_station", "ferry_terminal")), ("aeroway", ("aerodrome",))],
    ),
    (
        "hito",
        "Otro punto conocido",
        [("leisure", ("stadium",)), ("tourism", ("attraction", "museum")), ("amenity", ("bank",))],
    ),
]


def areas() -> list[dict]:
    """Área piloto (config/regions.yml) + recortes del corredor (curated/flood_zones.yml, activos o no)."""
    out = [
        {"id": r["id"], "name": r["name"], "bbox": r["bbox"]}
        for r in yaml.safe_load((CONFIG_DIR / "regions.yml").read_text("utf-8"))["regions"]
    ]
    cfg = yaml.safe_load((CURATED_DIR / "flood_zones.yml").read_text("utf-8"))
    zones = cfg["zones"] + cfg.get("withdrawn", [])  # los lugares no dependen de que haya mapa de agua
    return out + [{"id": z["id"], "name": z["name"], "bbox": z["bbox"]} for z in zones]


def query(boxes: list[list[float]]) -> str:
    keys: dict[str, set[str]] = {}
    for _, _, rules in CATEGORIES:
        for k, vals in rules:
            keys.setdefault(k, set()).update(vals)
    sel = []
    for w, s, e, n in boxes:
        b = f"({s},{w},{n},{e})"
        sel += [f'nwr["{k}"~"^({"|".join(sorted(v))})$"]{b};' for k, v in sorted(keys.items())]
        m = PLACE_MARGIN_DEG
        wide = f"({round(s - m, 4)},{round(w - m, 4)},{round(n + m, 4)},{round(e + m, 4)})"
        sel.append(f'node["place"~"^(city|town|village|suburb|neighbourhood)$"]{wide};')
    return "[out:json][timeout:240];\n(\n" + "\n".join(f"  {s}" for s in sel) + "\n);\nout center tags;"


def category_of(tags: dict) -> int | None:
    for i, (_, _, rules) in enumerate(CATEGORIES):
        if any(tags.get(k) in vals for k, vals in rules):
            return i
    return None


def _dist(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat = math.radians((a[1] + b[1]) / 2)
    return math.hypot((a[0] - b[0]) * 111320.0 * math.cos(lat), (a[1] - b[1]) * 110574.0)


def _nearest(pt, nodes: list[tuple[str, float, float]], max_m: float) -> str | None:
    best, bd = None, max_m
    for name, lon, lat in nodes:
        d = _dist(pt, (lon, lat))
        if d <= bd:
            best, bd = name, d
    return best


def parse(raw: dict, boxes: list[list[float]]) -> tuple[list[list], list[str]]:
    """(puntos, localidades). Punto = [nombre, categoría, lon, lat, localidad o -1, marca].

    Sin nombre, marca ni operador no entra."""
    cities: list[tuple[str, float, float]] = []
    hoods: list[tuple[str, float, float]] = []
    elements = raw.get("elements", [])
    for el in elements:
        t = el.get("tags", {})
        place = t.get("place")
        if (
            el.get("type") == "node"
            and t.get("name")
            and place in ("city", "town", "village", "suburb", "neighbourhood")
        ):
            (cities if place in ("city", "town") else hoods).append((t["name"], el["lon"], el["lat"]))
    localities: list[str] = []
    seen: set[tuple[str, int, int, int]] = set()
    points = []
    for el in elements:
        t = el.get("tags", {})
        cat = category_of(t)
        name = " ".join((t.get("name") or t.get("brand") or t.get("operator") or "").split())[:80]
        if cat is None or not name:
            continue
        c = el.get("center") or el
        if "lon" not in c:
            continue
        lon, lat = round(c["lon"], COORD_DECIMALS), round(c["lat"], COORD_DECIMALS)
        if not any(w <= lon <= e and s <= lat <= n for w, s, e, n in boxes):
            continue
        key = (
            name.casefold(),
            cat,
            round(lon * 1000),
            round(lat * 1000),
        )  # el mismo lugar como nodo y como edificio
        if key in seen:
            continue
        seen.add(key)
        hood = _nearest((lon, lat), hoods, 1500)
        city = _nearest((lon, lat), cities, 8000)
        label = ", ".join(dict.fromkeys(x for x in (hood, city) if x))
        if label and label not in localities:
            localities.append(label)
        brand = t.get("brand", "")
        points.append(
            [name, cat, lon, lat, localities.index(label) if label else -1, brand if brand != name else ""]
        )
    points.sort(key=lambda p: (p[1], p[0].casefold(), p[3], p[2]))
    order = sorted(set(localities))
    remap = {i: order.index(v) for i, v in enumerate(localities)}
    for p in points:
        p[4] = remap.get(p[4], -1)
    return points, order


def _compact(doc: dict) -> str:
    head = {k: v for k, v in doc.items() if k != "points"}
    body = ",\n".join(json.dumps(p, ensure_ascii=False, separators=(",", ":")) for p in doc["points"])
    return (
        json.dumps(head, ensure_ascii=False, separators=(",", ":"))[:-1] + ',"points":[\n' + body + "\n]}\n"
    )


def ingest(paths: Paths, client: httpx.Client | None = None, pause_s: float = 0.0) -> dict:
    """Devuelve {status: ok|failed, ...}. Nunca pisa lo publicado con una respuesta vacía o incompleta."""
    boxes = [a["bbox"] for a in areas()]
    out = paths.published / "poi" / "places.json"
    time.sleep(pause_s)
    try:
        raw = roads.fetch(query(boxes), client)
    except (httpx.HTTPError, ValueError) as e:
        return {"status": "failed", "reason": f"Overpass no respondió: {e}"}
    if raw.get("remark"):
        return {"status": "failed", "reason": f"Overpass devolvió un error: {raw['remark']}"}
    points, localities = parse(raw, boxes)
    previous = json.loads(out.read_text("utf-8")) if out.exists() else None
    if not points or (previous and len(points) < MIN_KEEP_RATIO * len(previous["points"])):
        return {
            "status": "failed",
            "reason": f"respuesta incompleta ({len(points)} lugares); se conserva lo publicado",
        }
    if previous and previous["points"] == points and previous["localities"] == localities:
        return {"status": "ok", "count": len(points), "changed": False}
    doc = {
        "dataset": "poi",
        "version": "1",
        "generated_at": iso(datetime.now(UTC)),
        "license": LICENSE,
        "attribution": ATTRIBUTION,
        "osm_base": (raw.get("osm3s") or {}).get("timestamp_osm_base", ""),
        "areas": [{"id": a["id"], "name": a["name"], "bbox": a["bbox"]} for a in areas()],
        "categories": [{"id": i, "label": label} for i, label, _ in CATEGORIES],
        "localities": localities,
        "points": points,
    }
    validate("poi", doc)
    write_text_if_changed(out, _compact(doc))
    return {"status": "ok", "count": len(points), "changed": True, "bytes": out.stat().st_size}
