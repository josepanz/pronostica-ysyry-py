"""Catálogo: fuentes, estaciones (con frescura), eventos curados y registro de corridas."""

from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo

import yaml

from . import __version__
from .io import iso, read_json, write_validated
from .paths import CONFIG_DIR, CURATED_DIR, Paths

MAX_RUNS = 200
FRESH_MAX_DAYS = 2
SUCCESS_STATUSES = ("success", "partial")


def station_id(source_id: str, code: str) -> str:
    return f"{source_id}-{code}"


def load_stations_config() -> list[dict]:
    return yaml.safe_load((CONFIG_DIR / "stations.yml").read_text("utf-8"))["stations"]


def _write_stable(path, schema: str, data: dict, now: datetime) -> bool:
    """Escribe conservando `generated_at` previo si el resto del contenido no cambió."""
    previous = read_json(path)
    if previous is not None and {**previous, "generated_at": None} == {**data, "generated_at": None}:
        data = {**data, "generated_at": previous["generated_at"]}
    else:
        data = {**data, "generated_at": iso(now)}
    return write_validated(path, schema, data)


# ---- runs ----


def record_run(paths: Paths, run: dict) -> None:
    path = paths.published / "ingestion" / "runs.json"
    runs = (read_json(path) or {"runs": []})["runs"]
    write_validated(path, "runs", {"runs": ([run] + runs)[:MAX_RUNS]})


def new_run(
    source_id: str,
    dataset: str,
    started: datetime,
    finished: datetime,
    status: str,
    read: int = 0,
    written: int = 0,
    rejected: int = 0,
    sha256: str | None = None,
    error: str | None = None,
) -> dict:
    return {
        "id": f"{source_id}-{started.strftime('%Y%m%dT%H%M%SZ')}",
        "source_id": source_id,
        "dataset": dataset,
        "started_at": iso(started),
        "finished_at": iso(finished),
        "status": status,
        "records_read": read,
        "records_written": written,
        "records_rejected": rejected,
        "source_sha256": sha256,
        "error_message": error,
        "code_version": __version__,
    }


# ---- stations ----


def freshness(runs: list[dict], latest: dict | None, now: datetime) -> dict:
    last_attempt = (runs[0].get("finished_at") or runs[0]["started_at"]) if runs else None
    ok = next((r for r in runs if r["status"] in SUCCESS_STATUSES), None)
    last_success = (ok.get("finished_at") or ok["started_at"]) if ok else None
    if not runs:
        status = "never"
    elif runs[0]["status"] == "failed":
        status = "failing"
    elif ok is None:
        status = "never"
    elif latest is None:
        status = "stale"
    else:
        today = now.astimezone(ZoneInfo("America/Asuncion")).date()
        age = (today - datetime.fromisoformat(latest["date"]).date()).days
        status = "fresh" if age <= FRESH_MAX_DAYS else "stale"
    return {"status": status, "last_success_at": last_success, "last_attempt_at": last_attempt}


def build_stations(paths: Paths, now: datetime) -> None:
    runs_all = (read_json(paths.published / "ingestion" / "runs.json") or {"runs": []})["runs"]
    out = []
    for cfg in load_stations_config():
        sid = station_id(cfg["source_id"], cfg["source_station_code"])
        series = read_json(paths.published / "series" / f"{sid}.json")
        latest = None
        if series and series["observations"]:
            o = series["observations"][-1]
            latest = {"date": o["date"], "value": o["value"]}
        runs = [r for r in runs_all if r["source_id"] == cfg["source_id"]]
        out.append(
            {
                "id": sid,
                "source_id": cfg["source_id"],
                "source_station_code": cfg["source_station_code"],
                "name": cfg["name"],
                "river": cfg.get("river"),
                "location": cfg.get("location"),
                "department": cfg.get("department"),
                "municipality": cfg.get("municipality"),
                "unit": "m",
                "gauge_zero_elevation": cfg.get("gauge_zero_elevation"),
                "vertical_datum": cfg.get("vertical_datum"),
                "latest": latest,
                "freshness": freshness(runs, latest, now),
            }
        )
    _write_stable(paths.published / "stations.json", "stations", {"stations": out}, now)


# ---- sources / events ----


def build_sources(paths: Paths, now: datetime) -> None:
    raw = yaml.safe_load((CONFIG_DIR / "sources.yml").read_text("utf-8"))["sources"]
    _write_stable(paths.published / "sources.json", "sources", {"sources": raw}, now)


def build_events(paths: Paths) -> int:
    events = yaml.safe_load((CURATED_DIR / "events.yml").read_text("utf-8"))["events"]
    for ev in events:
        write_validated(paths.published / "events" / f"{ev['code']}.json", "event", ev)
    return len(events)


def build_catalog(paths: Paths, now: datetime) -> None:
    build_sources(paths, now)
    build_events(paths)
    build_stations(paths, now)
