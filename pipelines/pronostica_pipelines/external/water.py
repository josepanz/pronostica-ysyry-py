"""Copernicus Data Space (Sentinel Hub Statistical API): superficie de agua vista por radar Sentinel-1 en las zonas."""

from __future__ import annotations

import math
from datetime import datetime, timedelta

import httpx
import numpy as np

from ..io import read_json, write_validated
from ..paths import Paths
from .common import NOTICE, UA, credentials, out_dir

TOKEN_URL = "https://identity.dataspace.copernicus.eu/auth/realms/CDSE/protocol/openid-connect/token"
STATS_URL = "https://sh.dataspace.copernicus.eu/api/v1/statistics"
THRESHOLD_DB = -17.0
RESOLUTION_M = 40
INTERVAL_DAYS = 12
FIRST_DAYS = 730
UPDATE_DAYS = 48
ATTRIBUTION = "Contiene datos modificados de Copernicus Sentinel-1, procesados en Copernicus Data Space Ecosystem (Sentinel Hub)."
LIMITATIONS = [
    f"ESTIMACIÓN por umbral fijo de radar (VV < {THRESHOLD_DB:g} dB): confunde pavimento liso o arena con agua y no ve agua bajo vegetación o entre casas.",
    "Incluye el río y las lagunas permanentes: lo que importa es el cambio, no el total.",
    NOTICE,
]
EVALSCRIPT = """//VERSION=3
function setup() {
  return { input: [{ bands: ["VV", "dataMask"] }],
    output: [{ id: "water", bands: 1, sampleType: "FLOAT32" }, { id: "dataMask", bands: 1 }] };
}
function evaluatePixel(s) {
  return { water: [s.VV < %f ? 1 : 0], dataMask: [s.dataMask] };
}
""" % (10 ** (THRESHOLD_DB / 10))


def request_body(bbox: list[float], start: datetime, end: datetime) -> dict:
    lat = math.radians((bbox[1] + bbox[3]) / 2)
    return {
        "input": {
            "bounds": {"bbox": bbox, "properties": {"crs": "http://www.opengis.net/def/crs/OGC/1.3/CRS84"}},
            "data": [{"type": "sentinel-1-grd", "dataFilter": {"acquisitionMode": "IW", "polarization": "DV", "resolution": "HIGH"},
                      "processing": {"orthorectify": True, "backCoeff": "SIGMA0_ELLIPSOID"}}],
        },
        "aggregation": {
            "timeRange": {"from": f"{start:%Y-%m-%dT00:00:00Z}", "to": f"{end:%Y-%m-%dT00:00:00Z}"},
            "aggregationInterval": {"of": f"P{INTERVAL_DAYS}D"}, "evalscript": EVALSCRIPT,
            "resx": round(RESOLUTION_M / (111320 * math.cos(lat)), 6), "resy": round(RESOLUTION_M / 110540, 6),
        },
    }  # fmt: skip


def box_km2(bbox: list[float]) -> float:
    w, s, e, n = bbox
    return (e - w) * 111.32 * math.cos(math.radians((s + n) / 2)) * (n - s) * 110.54


def parse(doc: dict, area_km2: float) -> list[list]:
    """[[inicio del intervalo, agua km², % de la zona con dato]] (sin intervalos vacíos)."""
    rows = []
    for item in doc.get("data", []):
        try:
            st = item["outputs"]["water"]["bands"]["B0"]["stats"]
            mean, n, nodata = float(st["mean"]), int(st["sampleCount"]), int(st["noDataCount"])
        except (KeyError, TypeError, ValueError):
            continue
        cover = (n - nodata) / n if n else 0.0
        if cover < 0.9 or not math.isfinite(mean):
            continue
        rows.append([item["interval"]["from"][:10], round(mean * area_km2, 2), round(100 * cover, 1)])
    return rows


def processing_units(bbox: list[float], images: int) -> float:
    """Estimación de unidades: píxeles/(512×512) × (1 banda/3) × 2 (FLOAT32) × 2 (ortorrectificación) por imagen."""
    px = box_km2(bbox) * 1e6 / RESOLUTION_M**2
    return round(max(px / 512**2, 0.01) * (1 / 3) * 2 * 2 * images, 2)


def zones(paths: Paths) -> list[dict]:
    z = read_json(paths.published / "scenarios" / "zones.json") or {"zones": []}
    out = [{"id": x["id"], "name": x["name"], "station_id": x["station_id"], "bbox": x["bbox"]} for x in z["zones"]]
    limpio = {"id": "limpio", "name": "Gran Asunción – Limpio", "station_id": "dmh-2000086218", "bbox": [-57.60, -25.22, -57.45, -25.10]}
    return [limpio, *out]


def ingest(paths: Paths, now: datetime, client: httpx.Client | None = None) -> dict:
    cid, secret = credentials("CDSE_CLIENT_ID", "CDSE_CLIENT_SECRET")
    client = client or httpx.Client(headers={"User-Agent": UA}, timeout=300)
    tok = client.post(TOKEN_URL, data={"grant_type": "client_credentials", "client_id": cid, "client_secret": secret})
    tok.raise_for_status()
    headers = {"Authorization": f"Bearer {tok.json()['access_token']}"}
    path = out_dir(paths) / "water.json"
    prev = {z["id"]: z["rows"] for z in (read_json(path) or {}).get("zones", [])}
    out, pu, errors = [], 0.0, []
    end = now.replace(hour=0, minute=0, second=0, microsecond=0)
    for z in zones(paths):
        old = {r[0]: r for r in prev.get(z["id"], [])}
        days = UPDATE_DAYS if old else FIRST_DAYS
        # intervalos alineados a una fecha fija para que las corridas no generen filas solapadas
        anchor = datetime(2024, 1, 1, tzinfo=end.tzinfo)
        k = ((end - anchor).days - days) // INTERVAL_DAYS
        start = anchor + timedelta(days=k * INTERVAL_DAYS)
        stop = anchor + timedelta(days=((end - anchor).days // INTERVAL_DAYS) * INTERVAL_DAYS)
        try:
            r = client.post(STATS_URL, json=request_body(z["bbox"], start, stop), headers=headers)
            r.raise_for_status()
            new = parse(r.json(), box_km2(z["bbox"]))
            pu += processing_units(z["bbox"], (stop - start).days // INTERVAL_DAYS)
        except Exception as exc:
            errors.append(f"{z['id']}: {type(exc).__name__}: {str(exc)[:200]}")
            new = []
        old.update({r[0]: r for r in new})
        rows = [old[d] for d in sorted(old)]
        if not rows:
            continue
        series = read_json(paths.published / "series" / f"{z['station_id']}.json") or {"observations": []}
        levels = {o["date"]: o["value"] for o in series["observations"]}
        out.append({**z, "area_km2": round(box_km2(z["bbox"]), 1), "vs_level": _vs_level(rows, levels), "rows": rows})
    if not out:
        raise RuntimeError(f"Sentinel Hub sin datos: {errors[:2]}")
    doc = {"kind": "estimado", "source_id": "cdse-sentinel1", "interval_days": INTERVAL_DAYS, "threshold_db": THRESHOLD_DB,
           "columns": ["from", "water_km2", "coverage_pct"], "processing_units_last_run": round(pu, 1),
           "zones": out, "limitations": LIMITATIONS, "attribution": ATTRIBUTION}  # fmt: skip
    write_validated(path, "external-water-extent", doc, compact=True)
    if errors:
        print(f"external water: {errors}")
    return {"data_until": max(z["rows"][-1][0] for z in out), "read": sum(len(z["rows"]) for z in out), "latest": {
        "processing_units": round(pu, 1), "zones": [{"name": z["name"], "water_km2": z["rows"][-1][1], **(z["vs_level"] or {})} for z in out]}}  # fmt: skip


def _vs_level(rows: list[list], levels: dict[str, float]) -> dict | None:
    pairs = []
    for d, km2, _ in rows:
        start = datetime.fromisoformat(d).date()
        vals = [levels[k] for i in range(INTERVAL_DAYS) if (k := (start + timedelta(days=i)).isoformat()) in levels]
        if vals:
            pairs.append((km2, float(np.mean(vals))))
    if len(pairs) < 10:
        return None
    a, x = np.array(pairs).T
    return {"n": len(pairs), "pearson_r": round(float(np.corrcoef(a, x)[0, 1]), 3)}
