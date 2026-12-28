"""GPM IMERG diario (Late run) de GES DISC: lluvia satelital por subcuenca. Requiere cuenta NASA Earthdata."""

from __future__ import annotations

import time
from datetime import date, datetime, timedelta
from urllib.parse import urljoin, urlsplit

import httpx
import numpy as np

from ..io import read_json, write_validated
from ..paths import Paths
from .common import NOTICE, SUBBASINS, UA, area_mean, credentials, out_dir, raw_dir, read_nc

BASE = "https://gpm1.gesdisc.eosdis.nasa.gov/opendap/GPM_L3/GPM_3IMERGDL.07"
KEEP_DAYS = 90
ATTRIBUTION = "NASA GPM IMERG Late Run v07 (GES DISC), doi:10.5067/GPM/IMERGDL/DAY/07."
LIMITATIONS = [
    "ESTIMACIÓN satelital (versión «Late», sin ajuste con pluviómetros): puede errar bastante en un día puntual.",
    "Promedios de cajas aproximadas, no de subcuencas exactas.",
    NOTICE,
]
# Envolvente de las tres cajas; índices de la grilla 0,1° (lon −179,95…, lat −89,95…).
WEST, SOUTH, EAST, NORTH = -59.5, -24.0, -54.0, -14.0


def index(value: float, origin: float) -> int:
    return int(round((value - origin) / 0.1))


VERSIONS = ("V07C", "V07B")  # NASA cambia la subversión sin cambiar de colección


def url_for(day: date, version: str = VERSIONS[0]) -> str:
    name = f"3B-DAY-L.MS.MRG.3IMERG.{day:%Y%m%d}-S000000-E235959.{version}.nc4"
    i0, i1 = index(WEST + 0.05, -179.95), index(EAST - 0.05, -179.95)
    j0, j1 = index(SOUTH + 0.05, -89.95), index(NORTH - 0.05, -89.95)
    sel = f"precipitation[0:0][{i0}:{i1}][{j0}:{j1}],lon[{i0}:{i1}],lat[{j0}:{j1}]"
    return f"{BASE}/{day:%Y/%m}/{name}.nc4?{sel}"


def earthdata_get(client: httpx.Client, url: str, auth: tuple[str, str]) -> httpx.Response:
    """GET siguiendo el redireccionamiento de URS: la contraseña se manda SOLO a urs.earthdata.nasa.gov."""
    for _ in range(12):
        a = auth if urlsplit(url).hostname == "urs.earthdata.nasa.gov" else None
        r = client.get(url, auth=a) if a else client.get(url)
        if r.status_code not in (301, 302, 303, 307, 308):
            r.raise_for_status()
            return r
        url = urljoin(url, r.headers["location"])
    raise RuntimeError("demasiados redireccionamientos en Earthdata")


def _download(client: httpx.Client, day: date, auth: tuple[str, str]) -> bytes:
    for version in VERSIONS:
        try:
            return earthdata_get(client, url_for(day, version), auth).content
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code != 404 or version == VERSIONS[-1]:
                raise
    raise RuntimeError("sin versiones de IMERG configuradas")


def box_means(precip: np.ndarray, lons: np.ndarray, lats: np.ndarray) -> dict[str, float]:
    """`precip` con forma (lon, lat) → {subcuenca: mm}."""
    grid = precip.T  # (lat, lon)
    out = {}
    for key, (_, (w, s, e, n)) in SUBBASINS.items():
        la, lo = (lats > s) & (lats < n), (lons > w) & (lons < e)
        v = float(area_mean(grid[np.ix_(la, lo)], lats[la]))
        out[key] = round(v, 2)
    return out


def ingest(paths: Paths, now: datetime, client: httpx.Client | None = None) -> dict:
    auth = tuple(credentials("EARTHDATA_USERNAME", "EARTHDATA_PASSWORD"))
    path = out_dir(paths) / "imerg.json"
    have = {r[0]: r[1:] for r in (read_json(path) or {}).get("rows", [])}
    client = client or httpx.Client(headers={"User-Agent": UA}, timeout=120, follow_redirects=False)
    cache = raw_dir(paths, "imerg")
    end = now.date() - timedelta(days=1)
    failures, last_error = 0, ""
    for k in range(KEEP_DAYS - 1, -1, -1):
        day = end - timedelta(days=k)
        if day.isoformat() in have:
            continue
        target = cache / f"{day:%Y%m%d}.nc4"
        try:
            target.write_bytes(_download(client, day, auth))
            nc = read_nc(target)
            precip = next(iter(nc["vars"].values()))[1][0]
            means = box_means(precip, nc["coords"]["lon"][1], nc["coords"]["lat"][1])
            have[day.isoformat()] = [means[k2] for k2 in SUBBASINS]
            failures = 0
        except Exception as exc:  # día aún no publicado o falla de red
            failures += 1
            last_error = f"{type(exc).__name__}: {str(exc)[:300]}"
            if failures >= 4 and k > 4:
                raise RuntimeError(f"Earthdata/GES DISC falla seguido: {last_error}") from exc
        time.sleep(0.5)
    rows = [[d, *have[d]] for d in sorted(have)][-KEEP_DAYS:]
    if not rows:
        raise RuntimeError(f"IMERG sin datos: {last_error}")
    doc = {
        "kind": "estimado", "source_id": "gpm-imerg", "unit": "mm/día",
        "columns": ["date", *SUBBASINS], "areas": {k: {"name": n, "bbox": b} for k, (n, b) in SUBBASINS.items()},
        "rows": rows, "limitations": LIMITATIONS, "attribution": ATTRIBUTION,
    }  # fmt: skip
    write_validated(path, "external-rain-daily", doc, compact=True)
    last30 = rows[-30:]
    return {"data_until": rows[-1][0], "read": len(rows), "latest": {"days": len(last30), "sum_mm": {
        k: round(float(np.nansum([r[i + 1] for r in last30])), 1) for i, k in enumerate(SUBBASINS)}}}  # fmt: skip
