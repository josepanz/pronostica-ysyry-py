"""Hidrografía SIAGUAPY / MADES (shapefiles del Inventario Nacional del Agua): cuencas, unidades hidrográficas y red hídrica.

Sin licencia explícita en la fuente (ver docs/data-sources/siaguapy.md): se publica como información pública
(Ley 5282/2014) con atribución, por decisión del dueño del proyecto (2026-12-20).
"""

from __future__ import annotations

import hashlib
import io
import re
import zipfile
from datetime import datetime
from pathlib import Path
from typing import Any

import httpx
import numpy as np
import shapefile
import shapely
from pyproj import Transformer
from shapely.geometry import box, shape

from .hydro_osm import COORD_DECIMALS, _dedupe, _round, features_bbox, simplify

BASE_URL = "https://siaguapy.mades.gov.py"
PAGE_URL = f"{BASE_URL}/inventario-nacional-del-agua"
USER_AGENT = "PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py; observatorio ciudadano no oficial)"
SOURCE_ID = "siaguapy-mades"
LICENSE = (
    "Sin licencia explícita en la fuente («acceso libre y gratuito»); se usa como información pública "
    "(Ley 5282/2014) con atribución, por decisión del dueño del proyecto (2026-12-20)"
)
ATTRIBUTION = "Fuente: MADES – SIAGUAPY (Inventario Nacional del Agua)"

# Archivos en el sitio (descarga directa, sin login) y metadatos tal como los declara la página.
DATASETS: dict[str, dict[str, Any]] = {
    "hidrologia": {
        "path": "/storage/inventory/01M6E0D7BY2X0AMBTYT0N5QZZC.zip",
        "title": "Hidrología (red hídrica)",
        "declared": "Dirección del Servicio Geográfico Militar / INE, 2022 (archivo HIDROGRAFIA_PY_2022_PRELIMINAR_INE)",
    },
    "cuencas": {
        "path": "/storage/inventory/01M6E06GYD6TPTX1A3DFNCKR5K.zip",
        "title": "Cuencas hidrográficas",
        "declared": "MADES, 2012 (archivo Lim_Cuencas2013; campo VERSION 2011-11-20)",
    },
    "unidades": {
        "path": "/storage/inventory/01K3HV5PBKA6ZB5GN4SN35E5ED.zip",
        "title": "Unidades hidrográficas",
        "declared": "MADES, Resoluciones N° 376/2012 y 521/2019 (archivo UH_2019_Res_521_Modificado)",
    },
}

UH_LAYER_ID = "siaguapy-unidades"
BASIN_LAYER_ID = "siaguapy-cuencas"
PILOT_LAYER_ID = "siaguapy-hidro-pilot"
UH_SIMPLIFY_M = 200.0
BASIN_SIMPLIFY_M = 100.0
PILOT_SIMPLIFY_M = 10.0
UH_MAX_BYTES = 1_000_000
BASIN_MAX_BYTES = 4_000_000
PILOT_MAX_BYTES = 1_500_000
BASIN_KINDS = ("cuenca", "unidad-hidrografica")
SOURCE_CRS = "EPSG:32721"  # WGS 84 / UTM 21S, declarado en los .prj

_EXT = (".shp", ".shx", ".dbf", ".prj", ".cpg")
_TR = Transformer.from_crs(SOURCE_CRS, "EPSG:4326", always_xy=True)


def _to_wgs84(g):
    return shapely.transform(g, lambda a: np.column_stack(_TR.transform(a[:, 0], a[:, 1])))


def fetch_zip(key: str, client: httpx.Client | None = None) -> bytes:
    """Una sola solicitud por archivo, sin reintentos."""
    own = client is None
    client = client or httpx.Client(timeout=httpx.Timeout(180.0), headers={"User-Agent": USER_AGENT})
    try:
        r = client.get(BASE_URL + DATASETS[key]["path"])
        r.raise_for_status()
        return r.content
    finally:
        if own:
            client.close()


def extract_shapefile(zip_bytes: bytes, dest: Path) -> Path:
    """Extrae solo los componentes del shapefile (por nombre base, sin rutas del ZIP). Devuelve la ruta sin extensión."""
    dest.mkdir(parents=True, exist_ok=True)
    stems: set[str] = set()
    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as z:
        for info in z.infolist():
            name = Path(info.filename).name
            if info.is_dir() or not name.lower().endswith(_EXT):
                continue
            (dest / name).write_bytes(z.read(info))
            if name.lower().endswith(".shp"):
                stems.add(name[:-4])
    if not stems:
        raise ValueError("El ZIP no contiene ningún .shp")
    return dest / sorted(stems)[0]


def check_crs(base: Path) -> None:
    prj = base.with_suffix(".prj").read_text("utf-8", errors="replace")
    if "WGS_1984_UTM_Zone_21S" not in prj and "UTM_Zone_21S" not in prj:
        raise ValueError(f"{base.name}: CRS inesperado (se esperaba UTM 21S/WGS84): {prj[:80]}")


def read_records(base: Path):
    """Itera (geometría shapely en EPSG:4326, registro dict) de un shapefile UTM 21S."""
    check_crs(base)
    cpg = base.with_suffix(".cpg")
    enc = cpg.read_text("ascii", errors="replace").strip() if cpg.exists() else "utf-8"
    with shapefile.Reader(str(base), encoding=enc, encodingErrors="replace") as r:
        for sh, rec in zip(r.iterShapes(), r.iterRecords(), strict=True):
            if sh.shapeType == 0:
                continue
            yield _to_wgs84(shape(sh.__geo_interface__)), rec.as_dict()


def title_name(raw: str) -> str:
    """«ARROYO MBOI'Y» → «Arroyo Mboi'y»: solo mayúsculas/minúsculas; no corrige ortografía ni acentos."""
    s = re.sub(r"\s+", " ", raw.strip())
    if "\ufffd" in s:
        return ""  # carácter ya corrupto en la fuente (p. ej. «CA�ADA»): no se adivina el nombre
    if not s or s != s.upper():
        return s  # ya viene en formato mixto
    return re.sub(r"(^|[ \-])([a-záéíóúñ])", lambda m: m.group(1) + m.group(2).upper(), s.lower())


def _line_coords(g) -> list[list[list[float]]]:
    geoms = list(g.geoms) if g.geom_type in ("MultiLineString", "GeometryCollection") else [g]
    return [[list(c) for c in x.coords] for x in geoms if x.geom_type == "LineString"]


def _polys(g) -> list:
    return list(g.geoms) if g.geom_type == "MultiPolygon" else ([g] if g.geom_type == "Polygon" else [])


def _poly_coords(p, tol: float) -> list[list[list[float]]] | None:
    rings = []
    for i, ring in enumerate([p.exterior, *p.interiors]):
        c = _dedupe([list(x[:2]) for x in ring.coords])
        s = simplify(c, tol, closed=True)
        if len(s) < 4:
            if i == 0:
                return None
            continue
        rings.append(_round(s))
    return rings


def polygon_features(records, *, kind: str, id_prefix: str, name_of, extra_of, tol_m: float) -> list[dict]:
    feats = []
    for idx, (g, rec) in enumerate(records):
        polys = [pc for p in _polys(g) if (pc := _poly_coords(p, tol_m))]
        if not polys:
            continue
        props: dict[str, Any] = {"id": f"{id_prefix}/{idx}", "kind": kind}
        name = name_of(rec)
        if name:
            props["name"] = name
        props.update(extra_of(rec))
        geom = (
            {"type": "Polygon", "coordinates": polys[0]}
            if len(polys) == 1
            else {"type": "MultiPolygon", "coordinates": polys}
        )
        feats.append({"type": "Feature", "properties": props, "geometry": geom})
    return feats


def unit_features(records, tol_m: float = UH_SIMPLIFY_M) -> list[dict]:
    return polygon_features(
        records,
        kind="unidad-hidrografica",
        id_prefix="uh",
        name_of=lambda r: title_name(str(r.get("Unid_Hidro") or "")),
        extra_of=lambda r: {"code": str(r["Numero"])} if r.get("Numero") is not None else {},
        tol_m=tol_m,
    )


def _basin_code(rec: dict) -> str | None:
    """Código otto del nivel más fino no nulo (NUMOTTO1..7)."""
    code = None
    for i in range(1, 8):
        v = rec.get(f"NUMOTTO{i}")
        if v:
            code = str(int(v))
    return code


def basin_features(records, tol_m: float = BASIN_SIMPLIFY_M) -> list[dict]:
    def extra(r):
        c = _basin_code(r)
        return {"code": c} if c else {}

    return polygon_features(
        records,
        kind="cuenca",
        id_prefix="cuenca",
        name_of=lambda r: title_name(str(r.get("Nombre") or "")),
        extra_of=extra,
        tol_m=tol_m,
    )


def watercourse_features(
    records, bbox: list[float], tol_m: float = PILOT_SIMPLIFY_M
) -> tuple[list[dict], dict[str, int]]:
    """Líneas de la red hídrica recortadas al bbox (piloto). Sin categoría en la fuente: kind='watercourse'."""
    clip = box(*bbox)
    feats: list[dict] = []
    stats = {"con_nombre": 0, "sin_nombre": 0, "ilegible": 0}
    for idx, (g, rec) in enumerate(records):
        if not g.intersects(clip):
            continue
        parts = [c for x in _line_coords(g.intersection(clip)) if len(c := _dedupe(x)) >= 2]
        parts = [_round(simplify(c, tol_m)) for c in parts]
        parts = [p for p in parts if len(p) >= 2]
        if not parts:
            continue
        props: dict[str, Any] = {"id": f"hid/{idx}", "kind": "watercourse"}
        name = title_name(str(rec.get("NOMBRE") or ""))
        if name:
            props["name"] = name
            stats["con_nombre"] += 1
        else:
            stats["sin_nombre"] += 1
            stats["ilegible"] += "\ufffd" in str(rec.get("NOMBRE") or "")
        geom = (
            {"type": "LineString", "coordinates": parts[0]}
            if len(parts) == 1
            else {"type": "MultiLineString", "coordinates": parts}
        )
        feats.append({"type": "Feature", "properties": props, "geometry": geom})
    return feats, stats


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
    coverage_bbox: list[float] | None = None,
) -> dict:
    raw = text.encode("utf-8")
    return {
        "layer_id": layer_id,
        "source_id": SOURCE_ID,
        "extracted_at": extracted_at.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "query": query,
        "license": LICENSE,
        "attribution": ATTRIBUTION,
        "feature_count": len(feats),
        "bbox": [round(v, COORD_DECIMALS) for v in (coverage_bbox or features_bbox_any(feats))],
        "simplification_m": simplification_m,
        "files": [{"path": rel_path, "sha256": hashlib.sha256(raw).hexdigest(), "bytes": len(raw)}],
        "limitations": limitations,
    }


def features_bbox_any(feats: list[dict]) -> list[float]:
    """Como features_bbox pero admite MultiLineString."""
    flat = []
    for f in feats:
        g = f["geometry"]
        if g["type"] == "MultiLineString":
            flat.append({"geometry": {"type": "Polygon", "coordinates": g["coordinates"]}})
        else:
            flat.append(f)
    return features_bbox(flat)


COMMON_LIMITATIONS = [
    "El sitio no declara licencia ni términos de reutilización ni la escala de la cartografía: se usa como información pública (Ley 5282/2014) con atribución, por decisión del dueño del proyecto (2026-12-20). No es una licencia abierta.",
    "Geometrías simplificadas (Douglas-Peucker) y reproyectadas de UTM 21S a WGS84; no sirven para delimitar cauces, cuencas ni franjas de dominio público.",
    "La pertenencia de un punto a una cuenca no implica que se inunde ni descarta que se inunde.",
]
UH_LIMITATIONS = [
    "Unidades hidrográficas de gestión del agua aprobadas por el MADES (Resoluciones N° 376/2012 y 521/2019; la página las lista como 20 unidades, 2012–2024). Archivo UH_2019_Res_521_Modificado.",
    "Las unidades son divisiones administrativas de gestión, no la cuenca topográfica exacta de un arroyo.",
    *COMMON_LIMITATIONS,
]
BASIN_LIMITATIONS = [
    "Cuencas hidrográficas del MADES, 2012 (archivo Lim_Cuencas2013; campo VERSION 2011-11-20). Cubre solo la Región Oriental; el Chaco no figura en el archivo.",
    "Muchos polígonos no tienen nombre en la fuente (se publican sin nombre) y hay polígonos solapados con el mismo ID: se usa el primero con nombre que contenga el punto.",
    *COMMON_LIMITATIONS,
]
PILOT_LIMITATIONS = [
    "Red hídrica «Hidrología»: Dirección del Servicio Geográfico Militar vía INE, 2022; el archivo se llama HIDROGRAFIA_PY_2022_PRELIMINAR_INE, es decir, preliminar. Sin categoría (río/arroyo) ni escala en la fuente.",
    "Recortada al bbox del área piloto; los nombres vienen en mayúsculas en la fuente (se muestran en formato título sin corregir ortografía).",
    "Los ejes de los ríos grandes son líneas centrales, no cauces con orillas.",
    *COMMON_LIMITATIONS,
]
