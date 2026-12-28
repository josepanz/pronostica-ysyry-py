"""`python -m pronostica_pipelines flood zones`: mapas de agua del corredor (Concepción, Villeta, Alberdi, Pilar) y defensas.

Una sola consulta Overpass por corrida (defensas de todas las áreas + cauces de las zonas). Publica:
`scenarios/connect-level-<zona>.tif`, `dem/fabdem-<zona>.tif`, `scenarios/protection-<área>.tif`, `scenarios/defenses.geojson`
y `scenarios/zones.json` (contrato `flood-zones`). Falla suave: si OSM o FABDEM no responden, queda lo último publicado.
"""

from __future__ import annotations

import json
import math
from datetime import UTC, datetime

import httpx
import numpy as np
import rasterio
import yaml
from rasterio.features import rasterize
from rasterio.windows import Window, from_bounds
from rasterio.windows import transform as window_transform

from ..io import iso, write_text_if_changed, write_validated
from ..paths import CURATED_DIR, Paths
from ..scenarios import build as sb
from ..scenarios.connect import NODATA_LEVEL, connect_level
from . import calibrate as C
from . import defenses as D
from . import roads, terrain

BURN_DEPTH_M = 2.0  # la profundidad elegida por la calibración del piloto (flood-calibration.json)
NOTICE = (
    "Mapa experimental, no oficial y solo de referencia: puede fallar. Fuera de Gran Asunción el cero de las escalas es una "
    "estimación (±1,2 m o más), no hay calibración local con satélite y no se consideran desagües ni lluvia."
)
ZONE_NOTE = (
    "No se resta el desvío satelital: una observación ciudadana mostró que hacía que el mapa marcara menos agua de la real. "
    "Puede marcar agua de más. El cero de la escala local es estimado. No hay calles ni hondonadas de esta zona."
)
CITY_NOTE = (
    "Estimación muy incierta: el cero de la escala local es estimado y, comparado con imágenes satelitales de diciembre de "
    "2026, el mapa marca bastante más agua de la que el satélite ve. No hay calles ni hondonadas."
)
ATTRIBUTION = "Defensas y cauces © OpenStreetMap contributors (ODbL 1.0). " + terrain.FABDEM_ATTRIBUTION


def load_zones() -> list[dict]:
    return yaml.safe_load((CURATED_DIR / "flood_zones.yml").read_text("utf-8"))["zones"]


def zones_query(pilot_bbox: list[float], zones: list[dict]) -> str:
    sel = D.overpass_selectors(pilot_bbox)
    for z in zones:
        sel += D.overpass_selectors(z["bbox"])
        w, s, e, n = z["bbox"]
        b = f"({s},{w},{n},{e})"
        sel += [f'way["waterway"~"^(river|stream|canal|drain)$"]{b};', f'way["tunnel"="culvert"]{b};']
    return "[out:json][timeout:300];\n(\n" + "\n".join(f"  {s}" for s in sel) + "\n);\nout geom tags;"


def lines_from(raw: dict) -> list[dict]:
    out = []
    for el in raw.get("elements", []):
        g = el.get("geometry")
        tags = el.get("tags", {})
        ww = tags.get("waterway")
        kind = "culvert" if tags.get("tunnel") == "culvert" and not ww else ww
        if el.get("type") == "way" and g and len(g) >= 2 and kind:
            out.append(
                {
                    "type": "Feature",
                    "properties": {"kind": kind, "name": tags.get("name", "")},
                    "geometry": {"type": "LineString", "coordinates": [[p["lon"], p["lat"]] for p in g]},
                }
            )
    return out


def read_zone_terrain(bbox: list[float]) -> tuple[np.ndarray, object]:
    """Ventana de FABDEM con su propia grilla (una sola tesela de 1°)."""
    w, s, e, n = bbox
    la, lo = math.floor(s), math.floor(w)
    if math.floor(n) != la or math.floor(e) != lo:
        raise ValueError(f"el bbox {bbox} cruza teselas de FABDEM")
    with rasterio.Env(
        GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
        CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif",
        GDAL_HTTP_MAX_RETRY="3",
    ):
        with rasterio.open(terrain.fabdem_tile_url(la, lo)) as src:
            win: Window = from_bounds(w, s, e, n, src.transform).round_offsets().round_lengths()
            a = src.read(1, window=win).astype("float32")
            tr = window_transform(win, src.transform)
    a[a == terrain.NODATA] = np.nan
    return a, tr


def river_seeds(lines: list[dict], shape, transform) -> np.ndarray:
    geoms = [
        (f["geometry"], 1)
        for f in lines
        if f["properties"].get("kind") == "river" and "Paraguay" in (f["properties"].get("name") or "")
    ]
    if not geoms:
        return np.zeros(shape, dtype=bool)
    return rasterize(geoms, out_shape=shape, transform=transform, all_touched=True, dtype="uint8").astype(
        bool
    )


def _bounds(transform, shape) -> list[float]:
    h, w = shape
    west, north = transform * (0, 0)
    east, south = transform * (w, h)
    return [round(v, 6) for v in (west, south, east, north)]


def _file(path, rel: str) -> dict:
    return {"path": rel, "sha256": terrain.sha256(path), "bytes": path.stat().st_size}


def _protection(paths: Paths, area_id: str, base, defs, seeds, zero, transform, crs) -> dict | None:
    prot = D.protected_levels(base, defs, seeds, zero, connect_level)
    path = paths.published / "scenarios" / f"protection-{area_id}.tif"
    if not np.isfinite(prot).any():
        path.unlink(missing_ok=True)
        return None
    terrain.write_cog(path, prot, {"crs": crs, "transform": transform})
    return _file(path, f"scenarios/{path.name}")


def build_zone(
    paths: Paths, z: dict, gauge: dict, bias: float, lines: list[dict], features: list[dict]
) -> dict | None:
    fab, tr = read_zone_terrain(z["bbox"])
    seeds = river_seeds(lines, fab.shape, tr)
    if not (seeds & np.isfinite(fab)).any():
        return None  # sin cauce del río Paraguay en el recorte: la zona queda «sin mapa»
    base = terrain.burn_streams(fab, lines, tr, BURN_DEPTH_M, skip=seeds)[0]
    defs = D.estimate(features, fab, tr, seeds)
    crs = "EPSG:4326"
    dem_path = paths.published / "dem" / f"fabdem-{z['id']}.tif"
    terrain.write_cog(dem_path, fab, {"crs": crs, "transform": tr})
    cl = connect_level(D.apply(base, defs), seeds)
    cl_path = paths.published / "scenarios" / f"connect-level-{z['id']}.tif"
    terrain.write_cog(cl_path, cl, {"crs": crs, "transform": tr})
    protection = _protection(paths, z["id"], base, defs, seeds, gauge["zero_msnm"], tr, crs)
    h, w = fab.shape
    return {
        "id": z["id"],
        "name": z["name"],
        "station_id": gauge["station_id"],
        "station_name": gauge["name"],
        "station_zero_msnm": gauge["zero_msnm"],
        "station_zero_sigma_m": gauge["zero_sigma_m"],
        "bbox": _bounds(tr, fab.shape),
        "width": w,
        "height": h,
        "nodata": NODATA_LEVEL,
        "file": _file(cl_path, f"scenarios/{cl_path.name}"),
        "dem_source": {"path": f"dem/{dem_path.name}", "sha256": terrain.sha256(dem_path)},
        "calibration_bias_m": bias,
        "note": CITY_NOTE if z.get("very_uncertain") else ZONE_NOTE,
        "very_uncertain": bool(z.get("very_uncertain")),
        "false_alarm": list(z.get("false_alarm", [])),
        "protection": protection,
        "defenses": [D.public(d) for d in defs],
    }


def pilot_defenses(paths: Paths, features: list[dict]):
    """(terreno base con cauces quemados, semillas, defensas, transform, crs) del área piloto."""
    pub = paths.published
    with rasterio.open(pub / "dem" / f"fabdem-{sb.REGION}.tif") as src:
        fab = src.read(1).astype("float32")
        transform, crs = src.transform, src.crs
    fab[fab == terrain.NODATA] = np.nan
    hydro = json.loads((pub / "hydro" / f"{sb.HYDRO_LAYER}.geojson").read_text("utf-8"))
    drain = json.loads((pub / "hydro" / "osm-pilot-drainage.geojson").read_text("utf-8"))
    seeds, _ = sb.seeds_from_geojson(hydro, fab.shape, transform)
    base = terrain.burn_streams(
        fab, hydro["features"] + drain["features"], transform, BURN_DEPTH_M, skip=seeds
    )[0]
    return base, seeds, D.estimate(features, fab, transform, seeds), transform, crs


def load_features(paths: Paths) -> list[dict]:
    p = paths.published / "scenarios" / "defenses.geojson"
    return json.loads(p.read_text("utf-8"))["features"] if p.exists() else []


def _touches(feature: dict, boxes: list[list[float]]) -> bool:
    return any(w <= x <= e and s <= y <= n for x, y in feature["geometry"]["coordinates"] for w, s, e, n in boxes)


def build(paths: Paths, offline: bool = False, client: httpx.Client | None = None) -> dict:
    pub = paths.published
    zones = load_zones()
    manifest = json.loads((pub / "scenarios" / "manifest.json").read_text("utf-8"))
    profile = json.loads((pub / "scenarios" / "water-profile.json").read_text("utf-8"))
    gauges = {g["station_id"]: g for g in profile["gauges"]}
    raw_path = paths.raw / "osm-flood-zones.json"
    if not (offline and raw_path.exists()):
        raw = roads.fetch(zones_query(manifest["bbox"], zones), client)
        raw_path.parent.mkdir(parents=True, exist_ok=True)
        raw_path.write_text(json.dumps(raw), "utf-8")
    raw = json.loads(raw_path.read_text("utf-8"))
    boxes = [manifest["bbox"], *(z["bbox"] for z in zones)]
    features = [f for f in D.from_overpass(raw) if _touches(f, boxes)]
    lines = lines_from(raw)
    write_text_if_changed(
        pub / "scenarios" / "defenses.geojson",
        json.dumps(
            {"type": "FeatureCollection", "features": features}, ensure_ascii=False, separators=(",", ":")
        )
        + "\n",
    )
    base, seeds, defs, tr, crs = pilot_defenses(paths, features)
    ref = gauges[manifest["gauge"]["station_id"]]
    pilot = {
        "station_id": ref["station_id"],
        "station_name": ref["name"],
        "station_zero_msnm": ref["zero_msnm"],
        "protection": _protection(paths, sb.REGION, base, defs, seeds, ref["zero_msnm"], tr, crs),
        "defenses": [D.public(d) for d in defs],
    }
    bias = C.applied_offset(manifest["gauge"].get("calibration_bias_m") or 0.0)
    built = [
        r
        for z in zones
        if (r := build_zone(paths, z, gauges[z["station_id"]], bias, lines, features)) is not None
    ]
    data = {
        "dataset": "flood-zones",
        "version": "1",
        "generated_at": iso(datetime.now(UTC)),
        "notice": NOTICE,
        "license": "CC BY-NC-SA 4.0 (terreno y derivados) · ODbL 1.0 (defensas y cauces OSM)",
        "attribution": ATTRIBUTION,
        "margin_m": D.MARGIN_M,
        "crest_method": f"percentil {D.CREST_PERCENTILE} del relieve FABDEM a lo largo de la línea",
        "pilot": pilot,
        "zones": built,
    }
    write_validated(pub / "scenarios" / "zones.json", "flood-zones", data, compact=True)
    return data
