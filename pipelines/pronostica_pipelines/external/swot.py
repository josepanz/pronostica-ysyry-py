"""SWOT (NASA/CNES): altura del agua en tramos de río, por la API pública Hydrocron de PO.DAAC (sin cuenta)."""

from __future__ import annotations

import csv
import io
import time
from datetime import date, datetime

import httpx
import numpy as np
import yaml

from ..io import read_json, write_validated
from ..paths import CONFIG_DIR, Paths
from .common import NOTICE, UA, out_dir

URL = "https://soto.podaac.earthdatacloud.nasa.gov/hydrocron/v1/timeseries"
START = "2023-07-01T00:00:00Z"
ATTRIBUTION = "SWOT River (RiverSP), NASA/CNES, vía Hydrocron (PO.DAAC). Tramos: base SWORD."
LIMITATIONS = [
    "OBSERVACIÓN satelital de altura sobre el geoide (m), no el nivel de la regla: solo se compara la forma (subidas y bajadas).",
    "El satélite pasa cada varios días (ciclo de 21); hay huecos y pasadas de mala calidad que se descartan.",
    NOTICE,
]


def parse(text: str, max_quality: int = 1) -> list[list]:
    """CSV de Hydrocron → [[fecha, wse_m]] (una por día, mediana), solo calidad buena o sospechosa leve."""
    per: dict[str, list[float]] = {}
    for r in csv.DictReader(io.StringIO(text)):
        try:
            when, wse, q = r["time_str"], float(r["wse"]), int(float(r["reach_q"]))
        except (KeyError, ValueError):
            continue
        if when == "no_data" or q > max_quality or wse < -1000:
            continue
        per.setdefault(when[:10], []).append(wse)
    return [[d, round(float(np.median(v)), 3)] for d, v in sorted(per.items())]


def compare(rows: list[list], levels: dict[str, float]) -> dict | None:
    pairs = [(w, levels[d]) for d, w in rows if d in levels]
    if len(pairs) < 10:
        return None
    w, x = np.array(pairs).T
    diff = w - x
    return {"n": len(pairs), "pearson_r": round(float(np.corrcoef(w, x)[0, 1]), 3),
            "rmse_after_offset_m": round(float(np.sqrt(np.mean((diff - diff.mean()) ** 2))), 2)}  # fmt: skip


def ingest(paths: Paths, now: datetime, client: httpx.Client | None = None, pause: float = 1.0) -> dict:
    cfg = yaml.safe_load((CONFIG_DIR / "external.yml").read_text("utf-8"))["swot_reaches"]
    client = client or httpx.Client(headers={"User-Agent": UA}, timeout=120)
    reaches, errors = [], []
    for c in cfg:
        try:
            r = client.get(URL, params={
                "feature": "Reach", "feature_id": str(c["reach_id"]), "start_time": START,
                "end_time": f"{now:%Y-%m-%dT%H:%M:%SZ}", "output": "csv", "fields": "reach_id,time_str,wse,width,reach_q",
            })  # fmt: skip
            r.raise_for_status()
            rows = parse(r.json()["results"]["csv"])
        except Exception as exc:
            errors.append(f"{c['reach_id']}: {type(exc).__name__}")
            time.sleep(pause)
            continue
        time.sleep(pause)
        if not rows:
            continue
        series = read_json(paths.published / "series" / f"{c['station_id']}.json") or {"observations": []}
        levels = {o["date"]: o["value"] for o in series["observations"]}
        reaches.append({"reach_id": str(c["reach_id"]), "station_id": c["station_id"], "name": c["name"], "river": c["river"],
                        "distance_km": c["distance_km"], "vs_dmh": compare(rows, levels), "rows": rows})  # fmt: skip
    if not reaches:
        raise RuntimeError(f"Hydrocron sin datos: {errors[:3]}")
    doc = {"kind": "observado", "source_id": "swot", "unit": "m (geoide)", "columns": ["date", "wse_m"],
           "reaches": reaches, "limitations": LIMITATIONS, "attribution": ATTRIBUTION}  # fmt: skip
    write_validated(out_dir(paths) / "swot.json", "external-swot", doc, compact=True)
    until = max(r["rows"][-1][0] for r in reaches)
    return {"data_until": until, "read": sum(len(r["rows"]) for r in reaches), "latest": {
        "reaches": len(reaches), "age_days": (now.date() - date.fromisoformat(until)).days,
        "compare": [{"name": r["name"], **r["vs_dmh"]} for r in reaches if r["vs_dmh"]]}}  # fmt: skip
