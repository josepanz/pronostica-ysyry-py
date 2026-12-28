"""Ingesta de las estaciones automáticas de nivel de la DMH (S33). Corre cada 3 h (`emas.yml`).

La fuente solo muestra la última lectura de cada estación: la serie diaria se acumula acá (upsert por fecha;
dentro del mismo día gana la última lectura). Nunca se borra ni se rellena. Si la DMH no responde o la tabla
cambió, no se pisa nada.
Publica `automaticas/stations.json` (contrato `auto-stations`).
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

import yaml

from .adapters import dmh_automaticas as src
from .catalog import _write_stable
from .io import iso, read_json
from .paths import CONFIG_DIR, Paths

LOCAL_TZ = ZoneInfo("America/Asuncion")
STALE_DAYS = 2
ATTRIBUTION = (
    "Dirección de Meteorología e Hidrología (DMH/DINAC), Paraguay. "
    "Ubicaciones aproximadas © OpenStreetMap contributors (ODbL 1.0)."
)
LIMITATIONS = [
    "La DMH no publica cero de escala, niveles de alerta, coordenadas ni código de estas estaciones: "
    "el número solo sirve para ver si sube o baja en ese punto.",
    "Las ubicaciones son aproximadas (localidad o puente en OpenStreetMap), no la del sensor.",
    "La fuente muestra solo la última lectura: la serie se acumula desde el 28-12-2026, con un valor por día "
    "(el último visto), sin control de calidad.",
    "Una lectura con fecha de más de 2 días se marca como desactualizada.",
]


def _config() -> dict:
    return yaml.safe_load((CONFIG_DIR / "auto_stations.yml").read_text("utf-8"))


def load_config() -> list[dict]:
    return _config()["stations"]


def eval_min_days() -> int:
    """Lecturas diarias que necesita una estación automática para entrar a la evaluación (S34)."""
    return int(_config().get("eval_min_days", 365))


def is_stale(day: str | None, today: date) -> bool:
    return day is None or (today - date.fromisoformat(day)).days > STALE_DAYS


def merge(cfg: list[dict], previous: list[dict], rows: list[src.AutoRow], now: datetime) -> list[dict]:
    today = now.astimezone(LOCAL_TZ).date()
    by_name = {src.normalize(r.name): r for r in rows}
    old = {s["id"]: s for s in previous}
    out = []
    for c in cfg:
        obs = {o["date"]: o for o in old.get(c["id"], {}).get("observations", [])}
        row = by_name.get(src.normalize(c["source_name"]))
        if row and row.status == "ok" and row.date <= today:
            key = row.date.isoformat()
            prev = obs.get(key)
            new = {"date": key, "value": row.value, "change_cm": row.change_cm}
            if prev is None or (prev["value"], prev["change_cm"]) != (row.value, row.change_cm):
                new["first_seen_at"] = prev["first_seen_at"] if prev else iso(now)
                obs[key] = new
        series = [obs[k] for k in sorted(obs)]
        latest = {k: series[-1][k] for k in ("date", "value", "change_cm")} if series else None
        out.append(
            {
                "id": c["id"],
                "name": c["name"],
                "source_name": c["source_name"],
                "river": c["river"],
                "department": c["department"],
                "location": {
                    "lat": c["lat"],
                    "lon": c["lon"],
                    "precision": "approximate",
                    "note": f"Ubicación aproximada: {c['place']}.",
                },
                "companion_station_id": c.get("companion_station_id"),
                "status": row.status if row else "missing",
                "stale": is_stale(latest["date"] if latest else None, today),
                "latest": latest,
                "observations": series,
            }
        )
    return out


def ingest_automaticas(
    paths: Paths,
    fetcher: Callable[[], str] = src.fetch,
    clock: Callable[[], datetime] = lambda: datetime.now(UTC),
) -> dict:
    cfg = load_config()
    try:
        rows = src.parse(fetcher())
    except Exception as exc:  # falla de fuente: se conserva lo publicado
        return {"status": "failed", "error": f"{type(exc).__name__}: {exc}"}
    known = {src.normalize(c["source_name"]) for c in cfg}
    if not any(src.normalize(r.name) in known for r in rows):
        return {"status": "failed", "error": "ninguna estación conocida en la tabla (¿cambió el HTML?)"}
    now = clock()
    path = paths.published / "automaticas" / "stations.json"
    stations = merge(cfg, (read_json(path) or {}).get("stations", []), rows, now)
    path.parent.mkdir(parents=True, exist_ok=True)
    _write_stable(
        path,
        "auto-stations",
        {
            "dataset": "dmh-auto-stations",
            "version": "1",
            "source_url": src.URL,
            "attribution": ATTRIBUTION,
            "stale_days": STALE_DAYS,
            "limitations": LIMITATIONS,
            "stations": stations,
        },
        now,
    )
    return {
        "status": "success",
        "read": len(rows),
        "unknown": [r.name for r in rows if src.normalize(r.name) not in known],
        "stations": [
            (
                s["id"],
                s["status"],
                s["latest"]["date"] if s["latest"] else None,
                s["latest"]["value"] if s["latest"] else None,
                s["stale"],
            )
            for s in stations
        ],
    }
