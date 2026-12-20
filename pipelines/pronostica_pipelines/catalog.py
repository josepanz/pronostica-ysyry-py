"""Catálogo: fuentes, estaciones (con frescura), eventos curados y registro de corridas."""

from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo

import yaml

from . import __version__
from .adapters import anuarios, dmh
from .io import iso, read_json, write_validated
from .paths import CONFIG_DIR, CURATED_DIR, Paths

MAX_RUNS = 200  # tope del contrato (runs.schema.json)
RUNS_PER_DATASET = 5  # 31 estaciones x 5 + anuarios + legado < 200; alcanza para la frescura por estación
LEGACY_RUN_DATASETS = {"2000086218": "dmh-nivel-rio-convencional"}  # antes de S4 un único run DMH (Asunción)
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
    kept, per_dataset = [], {}
    for r in [run] + runs:  # más reciente primero
        n = per_dataset[r["dataset"]] = per_dataset.get(r["dataset"], 0) + 1
        if n <= RUNS_PER_DATASET:
            kept.append(r)
    write_validated(path, "runs", {"runs": kept[:MAX_RUNS]})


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
        "id": f"{dataset}-{started.strftime('%Y%m%dT%H%M%SZ')}",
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
        datasets = {
            dmh.run_dataset(cfg["source_station_code"]),
            LEGACY_RUN_DATASETS.get(cfg["source_station_code"]),
        }
        runs = [r for r in runs_all if r["source_id"] == cfg["source_id"] and r["dataset"] in datasets]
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


ANNP_SOURCE_URL = "https://annp.gov.py/?p=22784"
ANNP_IMAGE_URL = "https://annp.gov.py/wp-content/uploads/2026/06/Anadir-un-subtitulo-2-2.jpeg"
ANNP_EVIDENCE_SHA256 = "0cbd3acbedd2dc6941068cc40c17a3eaf8e12acd505cf7dd0b505208a2594b09"
ANNP_NOTES = [
    "Transcripción manual desde el gráfico publicado por ANNP, no desde una tabla.",
    "Las etiquetas del gráfico están en cm; acá se publican convertidas a m.",
    "Las fechas de los extremos no constan en la fuente.",
    "2026 es un año parcial (hasta 2026-06-17) y está desactualizado frente al nivel actual.",
    "Licencia de la fuente pendiente de verificación; se publica con atribución a ANNP.",
]


def build_annual_extremes(paths: Paths) -> int:
    raw = yaml.safe_load((CURATED_DIR / "annp_annual_extremes.yml").read_text("utf-8"))
    data = {
        "station_id": raw["station_id"],
        "source_id": raw["source_id"],
        "unit": raw["unit"],
        "transcription": raw["transcription"],
        "source_url": ANNP_SOURCE_URL,
        "source_image_url": ANNP_IMAGE_URL,
        "evidence_sha256": ANNP_EVIDENCE_SHA256,
        "notes": ANNP_NOTES,
        "years": [{**y, "partial_until": y.get("partial_until")} for y in raw["years"]],
    }
    out = paths.published / "annual-extremes" / f"{data['station_id']}.json"
    write_validated(out, "annual-extremes", data)
    return len(data["years"])


CORRECTIONS_NOTES = [
    "Cada corrección fue decidida por el dueño del proyecto con la evidencia citada; no es una corrección de la fuente.",  # noqa: E501
    "El valor corregido figura en la serie con calidad «estimated» y su `raw_value` conserva el texto original del PDF.",  # noqa: E501
]


def build_corrections(paths: Paths, corrections: list[anuarios.Correction] | None = None) -> int:
    """Publica `corrections/{station_id}.json` con las correcciones de curated/corrections.yml que están
    efectivamente aplicadas en la serie publicada (la derivación es sin estado: no depende de la corrida)."""
    by_station: dict[str, list[anuarios.Correction]] = {}
    for c in anuarios.load_corrections() if corrections is None else corrections:
        series = read_json(paths.published / "series" / f"{c.station_id}.json")
        obs = next(
            (o for o in (series or {"observations": []})["observations"] if o["date"] == c.date.isoformat()),
            None,
        )
        if (
            obs
            and obs["quality"] == "estimated"
            and obs["value"] == c.corrected_value
            and obs["raw_value"] == c.original_raw
        ):
            by_station.setdefault(c.station_id, []).append(c)
    for sid, items in by_station.items():
        data = {
            "station_id": sid,
            "unit": "m",
            "notes": CORRECTIONS_NOTES,
            "corrections": [
                {
                    "date": c.date.isoformat(),
                    "source_dataset": c.source_dataset,
                    "original_raw": c.original_raw,
                    "corrected_value": c.corrected_value,
                    "quality": "estimated",
                    "reason": c.reason,
                    "evidence": [{"title": t, "url": u} for t, u in c.evidence],
                    "decided_by": c.decided_by,
                    "decided_on": c.decided_on,
                }
                for c in sorted(items, key=lambda c: c.date)
            ],
        }
        write_validated(paths.published / "corrections" / f"{sid}.json", "corrections", data)
    return sum(len(v) for v in by_station.values())


def build_catalog(paths: Paths, now: datetime) -> None:
    build_sources(paths, now)
    build_events(paths)
    build_annual_extremes(paths)
    build_corrections(paths)
    build_stations(paths, now)
