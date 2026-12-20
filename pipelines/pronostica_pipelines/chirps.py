"""Ingesta CHIRPS: precipitación diaria areal por área (`config/rain_areas.yml`). Comando manual."""

from __future__ import annotations

import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta

import yaml

from .adapters import chirps
from .catalog import new_run, record_run
from .io import read_json, write_text_if_changed, write_validated
from .paths import CONFIG_DIR, Paths

SAVE_EVERY = 100
MAX_CONSECUTIVE_FAILURES = 5

LIMITATIONS = [
    "Media simple de las celdas CHIRPS de ~5 km (0,05°) cuyo centro cae en el área: no es lluvia puntual.",
    "CHIRPS diario no es un producto diario independiente: reparte el total quincenal (pentada) con CFSv2; "
    "los extremos diarios y las rachas de días húmedos pueden ser artefactos del método.",
    "La fecha es el día UTC de la fuente, sin desplazar a hora local de Paraguay.",
    "Versión final: llega ~3 semanas después del fin de cada mes; los días que la fuente no publica "
    "quedan como huecos, no se interpolan.",
    "CHIRPS v2.0 se retira tras diciembre de 2026 (la fuente recomienda migrar a CHIRPS v3).",
]


def load_config() -> dict:
    cfg = yaml.safe_load((CONFIG_DIR / "rain_areas.yml").read_text("utf-8"))
    regions = {r["id"]: r for r in yaml.safe_load((CONFIG_DIR / "regions.yml").read_text("utf-8"))["regions"]}
    for a in cfg["areas"]:
        a["bbox"] = regions[a["region_id"]]["bbox"]
    return cfg


def compute_gaps(dates: list[str], start: str) -> list[dict]:
    """Rangos de fechas ausentes entre `start` y la última fecha observada."""
    if not dates:
        return []
    have = set(dates)
    d, last = date.fromisoformat(start), date.fromisoformat(dates[-1])
    gaps, open_from = [], None
    while d <= last:
        iso = d.isoformat()
        if iso not in have and open_from is None:
            open_from = iso
        if iso in have and open_from is not None:
            gaps.append({"from": open_from, "to": (d - timedelta(days=1)).isoformat()})
            open_from = None
        d += timedelta(days=1)
    return gaps


def to_csv(doc: dict, source_dataset: str) -> str:
    lines = ["date,value,unit,cells_used,source_dataset"]
    lines += [f"{o['date']},{o['value']},mm,{o['cells_used']},{source_dataset}" for o in doc["observations"]]
    return "\n".join(lines) + "\n"


def _write(paths: Paths, cfg: dict, area: dict, obs: dict[str, dict]) -> dict:
    dates = sorted(obs)
    doc = {
        "area_id": area["id"], "source_id": "chirps", "dataset_version": cfg["dataset"]["version"],
        "unit": "mm", "aggregation": "areal_mean", "time_resolution": "P1D", "bbox": area["bbox"],
        "observations": [obs[d] for d in dates],
        "gaps": compute_gaps(dates, cfg["dataset"]["start"]),
        "limitations": LIMITATIONS,
    }  # fmt: skip
    p = paths.published / "rain" / f"{area['id']}.json"
    write_validated(p, "rain-series", doc)
    write_text_if_changed(p.with_suffix(".csv"), to_csv(doc, cfg["dataset"]["id"]))
    return doc


def ingest_chirps(
    paths: Paths,
    cfg: dict | None = None,
    lister: Callable[[dict, int], set[date]] | None = None,
    reader_factory: Callable | None = None,
    clock: Callable[[], datetime] = lambda: datetime.now(UTC),
    sleep: Callable[[float], None] = time.sleep,
    today: date | None = None,
) -> dict:
    """Incremental e idempotente: solo baja los días listados por la fuente que faltan en lo publicado."""
    cfg = cfg or load_config()
    ds = cfg["dataset"]
    lister = lister or chirps.list_year
    started = clock()
    today = today or started.date()
    start = date.fromisoformat(ds["start"])
    x0, y0, res = chirps.grid_params()
    windows = {a["id"]: chirps.cell_window(a["bbox"], x0, y0, res) for a in cfg["areas"]}
    reader = (reader_factory or chirps.make_reader)(ds, windows)

    state: dict[str, dict[str, dict]] = {}
    for a in cfg["areas"]:
        prev = read_json(paths.published / "rain" / f"{a['id']}.json")
        state[a["id"]] = {o["date"]: o for o in (prev or {}).get("observations", [])}
    have = set.intersection(*(set(s) for s in state.values())) if state else set()

    available: set[date] = set()
    for year in range(start.year, today.year + 1):
        available |= {d for d in lister(ds, year) if start <= d <= today}
    todo = sorted(d for d in available if d.isoformat() not in have)

    read = written = rejected = failures = consecutive = 0
    error = None
    workers = max(1, int(ds.get("workers", 1)))

    def safe_read(d: date):
        try:
            return d, reader(d), None
        except Exception as exc:  # red/HTTP/GDAL: falla de fuente, el día queda pendiente
            return d, None, f"{type(exc).__name__}: {exc}"

    with ThreadPoolExecutor(max_workers=workers) as pool:
        for i in range(0, len(todo), workers):
            if i:
                sleep(ds.get("pause_seconds", 0.4))
            for d, cells, err in pool.map(safe_read, todo[i : i + workers]):
                if err:
                    failures += 1
                    consecutive += 1
                    error = err
                    continue
                consecutive = 0
                read += 1
                for a in cfg["areas"]:
                    m = chirps.areal_mean(cells[a["id"]], ds["nodata"])
                    if m is None:
                        rejected += 1
                        continue
                    state[a["id"]][d.isoformat()] = {"date": d.isoformat(), "value": m[0], "cells_used": m[1]}
                written += 1
                if written % SAVE_EVERY == 0:
                    for a in cfg["areas"]:
                        _write(paths, cfg, a, state[a["id"]])
            if consecutive >= MAX_CONSECUTIVE_FAILURES:
                error = f"abortado tras {consecutive} fallas seguidas; última: {error}"
                break
    for a in cfg["areas"]:
        if state[a["id"]]:
            _write(paths, cfg, a, state[a["id"]])
    status = "success" if not failures and not error else ("failed" if not written else "partial")
    run = new_run("chirps", ds["id"], started, clock(), status, read=read, written=written,
                  rejected=rejected, error=error)  # fmt: skip
    record_run(paths, run)
    run["available_days"] = len(available)
    return run
