"""`python -m pronostica_pipelines flood corridor` (S31): mapa de agua grueso (90 m) del corredor de los ríos Paraguay y Paraná.

Franja alrededor del cauce, por tramos: FABDEM promediado a 3″, conectividad al río del tramo (`connect_level`), recorte por
distancia y por «dueño» del río más cercano, y sin las celdas del piloto ni de las zonas de 30 m. La altura del agua se calcula en
la web (y aquí, para contrastar con Sentinel-2): en el Paraguay con el perfil entre estaciones DMH (S24, por latitud) y en el
Paraná interpolando por longitud las escalas con cero oficial (INA/Prefectura); el embalse de Yacyretá usa la cota del embalse
expresada en el datum del relieve. Publica `scenarios/corridor.json`, `scenarios/corridor-<tramo>.tif` y `dem/corridor-<tramo>.tif`.
"""

from __future__ import annotations

import json
import math
from datetime import UTC, date, datetime, timedelta

import numpy as np
import rasterio
import yaml
from rasterio.enums import Resampling
from rasterio.features import rasterize
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT
from rasterio.warp import reproject
from rasterio.windows import from_bounds
from rasterio.windows import transform as window_transform
from scipy import ndimage

from ..io import iso, write_validated
from ..paths import CURATED_DIR, Paths
from ..scenarios.connect import NODATA_LEVEL, connect_level
from . import calibrate as C
from . import gauges as G
from . import optical, roads, terrain

KM_PER_DEG = 111.19
PAD_DEG = 0.12
CRS = "EPSG:4326"
# Pasadas Sentinel-2 por río. Paraguay: las de S24 más la del 16-12 (despejada). Paraná: las del 13 y 18-12 salieron nubladas; se
# usan fechas despejadas con el río alto.
OPTICAL_DATES = {
    "paraguay": ["2026-12-13", "2026-12-16", "2026-12-18"],
    "parana": ["2026-10-26", "2026-11-06", "2026-12-16"],
}
MIN_OBS_CELLS = 500
OFFSET_GRID = np.arange(-3.0, 0.01, 0.25)  # rango de ajuste contra satélite (referencia; S33: el negativo no se aplica)
CONFLUENCE = (-27.30, -58.60)  # lat, lon de la desembocadura del Paraguay en el Paraná
RISE_HORIZONS = list(range(1, 15))
DEM_STEP_M = 0.5  # redondeo del relieve: sin este margen el propio embalse quedaría «seco» por centímetros
RIVER_QUERY = (
    "[out:json][timeout:200];\n(\n"
    '  way["waterway"="river"]["name"~"Paran"](-27.9,-58.8,-26.9,-55.4);\n'
    '  way["waterway"="river"]["name"~"Paragua"](-27.5,-59.5,-21.9,-57.0);\n'
    ");\nout geom tags;"
)
RIVER_CODE = {"paraguay": 1, "parana": 2}
NOTICE = (
    "Corredor: estimación gruesa e incierta (relieve de 90 m, nivel calculado entre estaciones). Experimental, no oficial y solo "
    "de referencia: puede fallar. No ve muros ni terraplenes, no considera lluvia ni desagües."
)


def load_config() -> dict:
    return yaml.safe_load((CURATED_DIR / "flood_corridor.yml").read_text("utf-8"))


def river_lines(raw: dict) -> list[tuple[int, list[tuple[float, float]]]]:
    out = []
    for el in raw.get("elements", []):
        g, name = el.get("geometry"), el.get("tags", {}).get("name", "")
        if el.get("type") != "way" or not g or len(g) < 2:
            continue
        code = 2 if "Paran" in name or "paran" in name.lower() else 1
        out.append((code, [(p["lon"], p["lat"]) for p in g]))
    return out


def tramo_grid(tramo: dict, lines: list, res: float) -> tuple[object, int, int]:
    """(transform, ancho, alto) de la grilla con margen que cubre el cauce del tramo."""
    code = RIVER_CODE[tramo["river"]]
    lo, hi = tramo["band"]
    axis = 1 if tramo["river"] == "paraguay" else 0
    pts = [p for c, ln in lines if c == code for p in ln if lo <= p[axis] <= hi]
    if not pts:
        raise ValueError(f"sin cauce en el tramo {tramo['id']}")
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    if axis == 1:
        ys = [lo, hi]
    else:
        xs = [lo, hi]
    w = math.floor((min(xs) - PAD_DEG) / res) * res
    e = math.ceil((max(xs) + PAD_DEG) / res) * res
    s = math.floor((min(ys) - PAD_DEG) / res) * res
    n = math.ceil((max(ys) + PAD_DEG) / res) * res
    return from_origin(w, n, res, res), round((e - w) / res), round((n - s) / res)


def read_terrain(transform, width: int, height: int) -> np.ndarray:
    """FABDEM (1″) promediado a la grilla pedida, mosaicando teselas de 1°."""
    res = transform.a
    w, n = transform.c, transform.f
    e, s = w + width * res, n - height * res
    out = np.full((height, width), np.nan, dtype="float32")
    env = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif")
    env.update(GDAL_HTTP_MAX_RETRY="5", GDAL_HTTP_RETRY_DELAY="3")
    with rasterio.Env(**env):
        for la in range(math.floor(s), math.floor(n - 1e-9) + 1):
            for lo in range(math.floor(w), math.floor(e - 1e-9) + 1):
                try:
                    src = rasterio.open(terrain.fabdem_tile_url(la, lo))
                except rasterio.errors.RasterioIOError:
                    print(f"  sin tesela FABDEM {la},{lo}")
                    continue
                with src:
                    win = from_bounds(
                        max(w, lo), max(s, la), min(e, lo + 1), min(n, la + 1), src.transform
                    ).round_offsets().round_lengths()
                    a = src.read(1, window=win).astype("float32")
                    tr = window_transform(win, src.transform)
                reproject(
                    a, out, src_transform=tr, src_crs=CRS, src_nodata=terrain.NODATA, dst_transform=transform,
                    dst_crs=CRS, dst_nodata=np.nan, resampling=Resampling.average, init_dest_nodata=False,
                )  # fmt: skip
    return out


def rasterize_rivers(lines: list, transform, shape) -> np.ndarray:
    geoms = [({"type": "LineString", "coordinates": ln}, c) for c, ln in lines]
    return rasterize(geoms, out_shape=shape, transform=transform, all_touched=True, dtype="uint8")


def centers(transform, shape) -> tuple[np.ndarray, np.ndarray]:
    h, w = shape
    return (
        transform.f + transform.e * (np.arange(h) + 0.5),
        transform.c + transform.a * (np.arange(w) + 0.5),
    )


def corridor_mask(tramo: dict, rivers: np.ndarray, transform, buffer_km: float) -> np.ndarray:
    """Celdas a ≤ buffer del río del tramo cuyo cauce más cercano (cualquiera de los dos) cae en la franja del tramo."""
    lats, lons = centers(transform, rivers.shape)
    res = transform.a
    dy = res * KM_PER_DEG
    dx = dy * math.cos(math.radians(float(lats.mean())))
    dist, (ri, ci) = ndimage.distance_transform_edt(rivers == 0, sampling=(dy, dx), return_indices=True)
    nearest_river = rivers[ri, ci]
    code = RIVER_CODE[tramo["river"]]
    coord = lats[ri] if code == 1 else lons[ci]
    lo, hi = tramo["band"]
    return (dist <= buffer_km) & (nearest_river == code) & (coord >= lo) & (coord < hi)


def outside_boxes(transform, shape, boxes: list[list[float]]) -> np.ndarray:
    lats, lons = centers(transform, shape)
    out = np.ones(shape, dtype=bool)
    for w, s, e, n in boxes:
        out[np.ix_((lats >= s) & (lats <= n), (lons >= w) & (lons <= e))] = False
    return out


def _series(paths: Paths, station_id: str) -> dict[str, float]:
    doc = json.loads((paths.published / "upstream" / f"{station_id}.json").read_text("utf-8"))
    return {o[0]: float(o[1]) for o in doc["observations"]}


def reading_on(series: dict[str, float], day: str, max_back: int = 5) -> float:
    d = date.fromisoformat(day)
    for k in range(max_back + 1):
        v = series.get((d - timedelta(days=k)).isoformat())
        if v is not None:
            return v
    raise ValueError(f"sin lectura para {day}")


def parana_surface(stations: list[dict], series: dict, day: str, lons: np.ndarray) -> np.ndarray:
    """Cota del agua del Paraná por longitud: cero + lectura de cada escala, lineal entre escalas y constante en los extremos."""
    ks = sorted((s["lon"], s["zero_msnm"] + reading_on(series[s["id"]], day)) for s in stations)
    return np.interp(lons, [k[0] for k in ks], [k[1] for k in ks])


def paraguay_surface(
    profile: dict, day: str, level_a: float, lats: np.ndarray, confluence_z: float
) -> np.ndarray:
    """Perfil S24; al sur de Pilar baja linealmente (en latitud) hasta la cota del Paraná en la desembocadura."""
    z = G.surface_rows(profile, day, level_a, lats)
    pilar = min(profile["gauges"], key=lambda g: g["lat"])
    zp = float(G.surface_rows(profile, day, level_a, np.array([pilar["lat"]]))[0])
    end = min(zp, confluence_z)
    t = np.clip((pilar["lat"] - lats) / (pilar["lat"] - CONFLUENCE[0]), 0.0, 1.0)
    return np.where(lats < pilar["lat"], zp + t * (end - zp), z)


def rise_quantiles(series: dict[str, float], since: str) -> dict[str, list[float]]:
    """Percentiles 10 y 90 del cambio de nivel a h días (toda la serie desde `since`)."""
    out = {}
    for h in RISE_HORIZONS:
        diffs = []
        for d, v in series.items():
            if d < since:
                continue
            w = series.get((date.fromisoformat(d) + timedelta(days=h)).isoformat())
            if w is not None:
                diffs.append(w - v)
        out[str(h)] = [round(float(np.percentile(diffs, q)), 2) for q in (10, 90)]
    return out


def _cache(paths: Paths, name: str, make) -> np.ndarray:
    p = paths.raw / "corridor" / f"{name}.npy"
    if p.exists():
        return np.load(p)
    a = make()
    p.parent.mkdir(parents=True, exist_ok=True)
    np.save(p, a)
    return a


def permanent_water(paths: Paths, key: str, transform, shape) -> np.ndarray:
    """JRC GSW occurrence ≥ 50 % (cauce permanente), como en el piloto."""

    def make():
        from ..sar import stac

        h, w = shape
        res = transform.a
        bbox = [transform.c, transform.f - h * res, transform.c + w * res, transform.f]
        out = np.zeros(shape, dtype="uint8")
        for it in stac.open_catalog().search(collections=["jrc-gsw"], bbox=bbox).items():
            with rasterio.open(stac.sign_href(it.assets["occurrence"].href)) as src:
                with WarpedVRT(
                    src, crs=CRS, transform=transform, width=w, height=h, resampling=Resampling.average, nodata=255
                ) as vrt:  # fmt: skip
                    occ = vrt.read(1)
            out |= ((occ >= 50) & (occ <= 100)).astype("uint8")
        return out

    return _cache(paths, f"jrc-{key}", make).astype(bool)


def observed_water(paths: Paths, key: str, day: str, transform, shape) -> np.ndarray:
    def make():
        h, w = shape
        res = transform.a
        bbox = [transform.c, transform.f - h * res, transform.c + w * res, transform.f]
        items = optical.search_items(bbox, day)
        profile = {"crs": CRS, "transform": transform, "width": w, "height": h}
        return optical.water_mask_for_items(items, profile)

    return _cache(paths, f"s2-{key}-{day.replace('-', '')}", make)


def calibrate_tramo(cl: np.ndarray, valid: np.ndarray, passes: list[dict], fallback: float, fit: bool) -> dict:
    """Ajusta el desvío (F2) por pasada con agua observada suficiente y usa la mediana; sin ninguna, el de reserva."""
    rows, offs = [], []
    for p in passes:
        dom = valid & (p["obs"] != optical.NODATA) & ~p["perm"]
        obs = p["obs"] == 1
        n = int((obs & dom).sum())
        row = {"date": p["date"], "obs_cells": n}
        if n >= MIN_OBS_CELLS:
            sim = lambda off, p=p: (cl != NODATA_LEVEL) & (cl <= p["surface"] + off)  # noqa: E731
            scored = [(C.agreement(sim(float(o)), obs, dom), float(o)) for o in OFFSET_GRID]
            best = max(scored, key=lambda t: (t[0].f2, -abs(t[1])))
            row["offset_m"] = best[1]
            row["false_alarm_uncalibrated"] = round(C.agreement(sim(0.0), obs, dom).false_alarm, 3)
            offs.append(best[1])
        rows.append((row, p, dom, obs))
    bias = C.applied_offset(np.median(offs) if fit and offs else fallback)  # S33: el desvío negativo no se aplica
    out = []
    for row, p, dom, obs in rows:
        if row["obs_cells"] >= MIN_OBS_CELLS:
            a = C.agreement((cl != NODATA_LEVEL) & (cl <= p["surface"] + bias), obs, dom)
            row["false_alarm"], row["hit_rate"] = round(a.false_alarm, 3), round(a.hit_rate, 3)
        out.append(row)
    return {"bias_m": round(bias, 2), "fitted": bool(fit and offs), "passes": out}


def _bounds(transform, shape) -> list[float]:
    h, w = shape
    return [
        round(v, 6)
        for v in (transform.c, transform.f + transform.e * h, transform.c + transform.a * w, transform.f)
    ]


def build_tramo(paths: Paths, cfg: dict, tramo: dict, lines: list, boxes: list, ctx: dict) -> dict:
    res = cfg["resolution_arcsec"] / 3600
    tr, w, h = tramo_grid(tramo, lines, res)
    shape = (h, w)
    elev = _cache(paths, f"dem-{tramo['id']}", lambda: read_terrain(tr, w, h))
    rivers = rasterize_rivers(lines, tr, shape)
    code = RIVER_CODE[tramo["river"]]
    seeds = rivers == code
    lats, lons = centers(tr, shape)
    if code == 2:  # la presa corta la conectividad entre el embalse y el río aguas abajo
        side = lons >= cfg["split_lon"] if tramo.get("reservoir") else lons < cfg["split_lon"]
        elev = np.where(side[None, :], elev, np.nan)
        seeds = seeds & side[None, :]
    valid = corridor_mask(tramo, rivers, tr, cfg["buffer_km"][tramo["river"]])
    valid &= outside_boxes(tr, shape, boxes) & np.isfinite(elev)
    cl = connect_level(elev, seeds)
    cl = np.where(valid, cl, NODATA_LEVEL).astype("float32")
    valid &= cl != NODATA_LEVEL
    # recorte al contenido
    ri, ci = np.where(valid.any(axis=1))[0], np.where(valid.any(axis=0))[0]
    r0, r1, c0, c1 = ri[0], ri[-1] + 1, ci[0], ci[-1] + 1
    cut = (slice(r0, r1), slice(c0, c1))
    ctr = tr * tr.translation(c0, r0)
    reservoir = bool(tramo.get("reservoir"))
    passes = []
    for day in OPTICAL_DATES[tramo["river"]]:
        if code == 1:
            z = paraguay_surface(ctx["profile"], day, ctx["levels"][day], lats, ctx["confluence"][day])
            surface = z[:, None]
        elif reservoir:
            r = ctx["reservoir"]
            surface = np.full((1, w), r["zero_msnm"] + reading_on(ctx["series"][r["station_id"]], day))
        else:
            surface = parana_surface(ctx["stations"], ctx["series"], day, lons)[None, :]
        passes.append(
            {
                "date": day,
                "surface": np.broadcast_to(surface, shape)[cut],
                "obs": observed_water(paths, tramo["id"], day, tr, shape)[cut],
                "perm": permanent_water(paths, tramo["id"], tr, shape)[cut],
            }
        )
    fallback = 0.0 if code == 2 else ctx["pilot_bias"]
    cal = calibrate_tramo(cl[cut], valid[cut], passes, fallback, fit=not reservoir)
    cl_path = paths.published / "scenarios" / f"corridor-{tramo['id']}.tif"
    dem_path = paths.published / "dem" / f"corridor-{tramo['id']}.tif"
    profile = {"crs": CRS, "transform": ctr}
    terrain.write_cog(cl_path, np.where(valid[cut], cl[cut], np.nan), profile, decimals=1)
    terrain.write_cog(dem_path, np.where(valid[cut], elev[cut], np.nan), profile, decimals=1)
    hh, ww = cl[cut].shape
    return {
        "id": tramo["id"],
        "name": tramo["name"],
        "river": tramo["river"],
        "axis": "lat" if code == 1 else "lon",
        "reservoir": reservoir,
        "bbox": _bounds(ctr, (hh, ww)),
        "width": ww,
        "height": hh,
        "nodata": NODATA_LEVEL,
        "file": {
            "path": f"scenarios/{cl_path.name}",
            "sha256": terrain.sha256(cl_path),
            "bytes": cl_path.stat().st_size,
        },
        "dem_source": {
            "path": f"dem/{dem_path.name}",
            "sha256": terrain.sha256(dem_path),
            "bytes": dem_path.stat().st_size,
        },
        "calibration_bias_m": cal["bias_m"],
        "calibration_fitted": cal["fitted"],
        "passes": cal["passes"],
    }


def build(paths: Paths, offline: bool = False, only: list[str] | None = None) -> dict:
    pub = paths.published
    cfg = load_config()
    raw_path = paths.raw / "osm-corridor-rivers.json"
    if not raw_path.exists() or not offline:
        try:
            raw = roads.fetch(RIVER_QUERY)
            raw_path.parent.mkdir(parents=True, exist_ok=True)
            raw_path.write_text(json.dumps(raw), "utf-8")
        except Exception:
            if not raw_path.exists():
                raise
    lines = river_lines(json.loads(raw_path.read_text("utf-8")))
    manifest = json.loads((pub / "scenarios" / "manifest.json").read_text("utf-8"))
    zones = json.loads((pub / "scenarios" / "zones.json").read_text("utf-8"))["zones"]
    boxes = [manifest["bbox"], *(z["bbox"] for z in zones)]
    profile = json.loads((pub / "scenarios" / "water-profile.json").read_text("utf-8"))
    rec = json.loads((pub / "outlook" / "dmh-2000086218.reconstructed.json").read_text("utf-8"))
    levels = {o[0]: float(o[1]) for o in rec["observations"]}
    stations = cfg["parana_stations"]
    rcfg = cfg["reservoir"]
    series = {s["id"]: _series(paths, s["id"]) for s in stations}
    series[rcfg["station_id"]] = _series(paths, rcfg["station_id"])

    # embalse: el nivel oficial (cota 83 m, IGN) se expresa en el datum del relieve con el agua que se ve en FABDEM
    res = cfg["resolution_arcsec"] / 3600
    emb = next(t for t in cfg["tramos"] if t.get("reservoir"))
    tr, w, h = tramo_grid(emb, lines, res)
    elev = _cache(paths, f"dem-{emb['id']}", lambda: read_terrain(tr, w, h))
    _, lons = centers(tr, (h, w))
    water = elev[(rasterize_rivers(lines, tr, (h, w)) == 2) & (lons[None, :] > cfg["split_lon"] + 0.15)]
    dem_water = round(float(np.nanmedian(water)), 2)
    since = rcfg["series_since"]
    med = float(np.median([v for d, v in series[rcfg["station_id"]].items() if d >= since]))
    reservoir = {
        "station_id": rcfg["station_id"],
        "name": rcfg["name"],
        "official_level_m": rcfg["official_level_m"],
        "official_source_url": rcfg["official_source_url"],
        "water_dem_m": dem_water,
        "median_level_m": round(med, 2),
        "zero_msnm": round(dem_water + DEM_STEP_M - med, 2),
        "zero_sigma_m": rcfg["zero_sigma_m"],
    }
    confluence = {
        d: float(parana_surface(stations, series, d, np.array([CONFLUENCE[1]]))[0])
        for d in OPTICAL_DATES["paraguay"]
    }
    ctx = {
        "profile": profile,
        "levels": levels,
        "series": series,
        "stations": stations,
        "reservoir": reservoir,
        "confluence": confluence,
        "pilot_bias": float(manifest["gauge"].get("calibration_bias_m") or 0.0),
    }
    previous = pub / "scenarios" / "corridor.json"
    old = {t["id"]: t for t in json.loads(previous.read_text("utf-8"))["tramos"]} if previous.exists() else {}
    tramos = []
    for t in cfg["tramos"]:
        if only and t["id"] not in only and t["id"] in old:
            tramos.append(old[t["id"]])
            continue
        print(f"flood corridor: {t['id']}", flush=True)
        tramos.append(build_tramo(paths, cfg, t, lines, boxes, ctx))
        print(f"  {tramos[-1]['width']}x{tramos[-1]['height']} desvío {tramos[-1]['calibration_bias_m']} {tramos[-1]['passes']}", flush=True)
    ids = {s["id"] for s in stations} | {rcfg["station_id"]}
    data = {
        "dataset": "flood-corridor",
        "version": "1",
        "generated_at": iso(datetime.now(UTC)),
        "notice": NOTICE,
        "license": "CC BY-NC-SA 4.0 (terreno y derivados) · cauces © OpenStreetMap (ODbL 1.0)",
        "attribution": "Cauces © OpenStreetMap contributors (ODbL 1.0). " + terrain.FABDEM_ATTRIBUTION,
        "resolution_m": 90,
        "split_lon": cfg["split_lon"],
        "confluence": {"lat": CONFLUENCE[0], "lon": CONFLUENCE[1]},
        "tramos": tramos,
        "parana": {
            "stations": stations,
            "reservoir": reservoir,
            "rise_quantiles": {i: rise_quantiles(series[i], since) for i in sorted(ids)},
        },
        "sin_mapa": cfg["sin_mapa"],
    }
    write_validated(pub / "scenarios" / "corridor.json", "flood-corridor", data, compact=True)
    return data
