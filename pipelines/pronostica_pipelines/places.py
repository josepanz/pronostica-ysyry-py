"""Índice estático de lugares de Paraguay (departamentos, distritos, ciudades, barrios y localidades) para la búsqueda sin conexión.

Fuente: OpenStreetMap vía Overpass (ODbL 1.0), una consulta por departamento. Se publica solo lo mínimo para buscar y centrar el
mapa: nombre, tipo, departamento, centro y caja. No es un límite oficial: la cobertura de OSM varía (hay menos distritos mapeados
que los ~260 oficiales). El INE publica cartografía censal, pero sin una licencia abierta explícita que hayamos podido verificar:
por eso no se usa (ver docs/data-sources/admin-boundaries.md).
"""

from __future__ import annotations

import json
import time
import unicodedata
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx

from .io import iso, write_validated
from .paths import Paths

OVERPASS_URLS = ["https://overpass.openstreetmap.fr/api/interpreter", "https://overpass-api.de/api/interpreter"]  # el principal suele estar saturado; los demás espejos probados (2026-12-23) fallaban
USER_AGENT = "PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py)"
LICENSE = "ODbL 1.0 (Open Database License)"
ATTRIBUTION = "© colaboradores de OpenStreetMap (ODbL)"
TYPES = ["departamento", "distrito", "ciudad", "barrio", "localidad"]
PLACE_TYPE = {"city": 2, "town": 2, "village": 4, "hamlet": 4, "suburb": 3, "neighbourhood": 3, "quarter": 3}
DEDUP_DEG = 0.02  # ≈ 2 km: mismo nombre y tipo más cerca que esto = el mismo lugar
BBOX_MAX_ITEMS_TYPES = (0, 1)  # solo departamentos y distritos llevan caja (los demás, solo el punto)

Fetch = Callable[[str], dict[str, Any]]


def norm(s: str) -> str:
    """Minúsculas, sin acentos ni signos: la clave de búsqueda."""
    d = unicodedata.normalize("NFKD", s.casefold())
    d = "".join(c for c in d if not unicodedata.combining(c))
    return " ".join("".join(c if c.isalnum() else " " for c in d).split())


def dept_query() -> str:
    return '[out:json][timeout:120];\narea["ISO3166-1"="PY"][admin_level=2]->.py;\nrelation(area.py)["boundary"="administrative"]["admin_level"="4"];\nout tags bb center;'


def places_query(rel_id: int) -> str:
    area = 3_600_000_000 + rel_id
    return (
        "[out:json][timeout:180];\n"
        f"area({area})->.d;\n"
        "(\n"
        '  relation(area.d)["boundary"="administrative"]["admin_level"~"^(6|7|8|9|10)$"]["name"];\n'
        '  node(area.d)["place"~"^(city|town|village|hamlet|suburb|neighbourhood|quarter)$"]["name"];\n'
        ");\nout tags bb center;"
    )


def overpass(q: str, client: httpx.Client | None = None, retries: int = 8) -> dict[str, Any]:
    """POST a Overpass con reintentos y espejos (el servidor público limita el uso automatizado: 429/502/504)."""
    own = client is None
    client = client or httpx.Client(timeout=httpx.Timeout(240.0), headers={"User-Agent": USER_AGENT})
    try:
        for k in range(retries):
            url = OVERPASS_URLS[k % len(OVERPASS_URLS)]
            try:
                r = client.post(url, data={"data": q})
            except httpx.HTTPError:
                time.sleep(15 * (k + 1))
                continue
            if r.status_code in (429, 500, 502, 503, 504):
                time.sleep(20 * (k + 1))
                continue
            r.raise_for_status()
            try:
                return r.json()
            except ValueError:  # respuesta de error en HTML/texto con código 200
                time.sleep(20 * (k + 1))
        raise RuntimeError("Overpass no respondió tras los reintentos")
    finally:
        if own:
            client.close()


def _item(el: dict[str, Any], dep: int, kind: int) -> list | None:
    tags = el.get("tags") or {}
    name = (tags.get("name") or "").strip()
    c = el.get("center") or ({"lat": el["lat"], "lon": el["lon"]} if "lat" in el else None)
    if not name or not c:
        return None
    row: list = [name, kind, dep, round(c["lat"], 4), round(c["lon"], 4)]
    b = el.get("bounds")
    if b and kind in BBOX_MAX_ITEMS_TYPES:
        row.append([round(b["minlat"], 3), round(b["minlon"], 3), round(b["maxlat"], 3), round(b["maxlon"], 3)])
    return row


def build_index(fetch: Fetch = overpass, now: datetime | None = None, sleep: float = 3.0, cache: Path | None = None) -> dict[str, Any]:
    now = now or datetime.now(UTC)
    deps_raw = fetch(dept_query())
    deps = sorted((e for e in deps_raw["elements"] if (e.get("tags") or {}).get("name")), key=lambda e: e["tags"]["name"])
    items: list[list] = []
    dep_names: list[str] = []
    osm_ts = (deps_raw.get("osm3s") or {}).get("timestamp_osm_base")
    for di, d in enumerate(deps):
        dep_names.append(d["tags"]["name"])
        row = _item(d, di, 0)
        if row:
            items.append(row)
        print(f"places: {d['tags']['name']} ({di + 1}/{len(deps)})", flush=True)
        cached = cache / f"{d['id']}.json" if cache else None
        if cached is not None and cached.exists():
            doc = json.loads(cached.read_text("utf-8"))
        else:
            time.sleep(sleep)
            doc = fetch(places_query(d["id"]))
            if cached is not None:
                cached.parent.mkdir(parents=True, exist_ok=True)
                cached.write_text(json.dumps(doc), "utf-8")
        for el in doc["elements"]:
            tags = el.get("tags") or {}
            if el["type"] == "relation":
                lvl = int(tags.get("admin_level", "8"))
                kind = 1 if lvl <= 8 else 3
            else:
                kind = PLACE_TYPE.get(tags.get("place", ""), 4)
            r = _item(el, di, kind)
            if r:
                items.append(r)
    items = _dedup(items)
    items.sort(key=lambda r: (r[1], norm(r[0]), r[2]))
    return {
        "dataset": "places-py", "version": 1, "generated_at": iso(now), "osm_data_timestamp": osm_ts,
        "license": LICENSE, "attribution": ATTRIBUTION, "source": "OpenStreetMap (Overpass API), una consulta por departamento",
        "types": TYPES, "departments": dep_names,
        "columns": ["name", "type", "department", "lat", "lon", "bbox?"], "items": items,
        "note": "Índice de búsqueda, no un límite oficial. Cobertura según OSM: faltan distritos y localidades; los puntos son el centro del elemento.",
    }  # fmt: skip


def _dedup(items: list[list]) -> list[list]:
    """Quita duplicados (mismo nombre y tipo, en el mismo departamento, a < ~2 km). Gana el que tiene caja."""
    kept: dict[tuple[str, int, int], list[list]] = {}
    for r in sorted(items, key=lambda r: -len(r)):
        key = (norm(r[0]), r[1], r[2])
        lst = kept.setdefault(key, [])
        if any(abs(o[3] - r[3]) < DEDUP_DEG and abs(o[4] - r[4]) < DEDUP_DEG for o in lst):
            continue
        lst.append(r)
    return [r for lst in kept.values() for r in lst]


def run_build(paths: Paths, fetch: Fetch = overpass, now: datetime | None = None, sleep: float = 3.0) -> dict[str, Any]:
    doc = build_index(fetch, now, sleep, cache=paths.raw / "places")
    write_validated(paths.published / "places" / "index.json", "places-index", doc, compact=True)
    return doc


def format_report(doc: dict[str, Any]) -> str:
    by = {t: sum(1 for r in doc["items"] if r[1] == i) for i, t in enumerate(doc["types"])}
    return f"places build: {len(doc['items'])} lugares {by}"
