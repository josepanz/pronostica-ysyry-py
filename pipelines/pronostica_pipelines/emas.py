"""Ingesta de las estaciones meteorológicas automáticas (EMAS) de la DMH (S23). Corre cada hora (`emas.yml`).

La fuente `emas/data.json` es una FOTO de la última lectura, no un historial. Por eso:
- el catálogo (`emas/stations.json`) y el estado/última lectura (`emas/latest.json`) se reescriben en cada corrida;
- las lecturas recientes se acumulan (upsert por estación + hora UTC) en una ventana móvil de 48 h (`emas/recent.json`);
- la lluvia sale del listado diario de la DMH (`data.php?fecha=`), que sí tiene historial: se guarda por día local en
  `emas/daily/AAAA.json`, con revisiones si la DMH cambia un total ya publicado.
Semántica de `precipitacion` y del listado diario: docs/data-sources/dmh-emas.md.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import httpx

from .adapters import dmh_emas as src
from .catalog import _write_stable
from .io import iso, read_json, write_validated
from .paths import Paths

LOCAL_TZ = ZoneInfo("America/Asuncion")
RECENT_WINDOW_HOURS = 48
DEFAULT_DAYS = 2  # hoy y ayer
PAUSE_SECONDS = 2.0

STATIONS_LIMITATIONS = [
    "Coordenadas y metadatos tal cual los publica la DMH (emas/data.json); no se corrigen ni se completan.",
    "Estaciones sin coordenadas válidas en Paraguay se descartan (conteo en `rejected_stations`).",
    "`source_status` es el estado administrativo de la fuente; si la estación transmite hoy se ve en emas-latest.",
]
DAILY_LIMITATIONS = [
    "Total del día local de Paraguay según el listado «Precipitación Acumulada» de la DMH; solo figuran estaciones con lluvia. "
    "Una estación ausente significa «sin lluvia registrada» O «sin transmisión»: no se distingue.",
    "Suma de las lecturas de ~10 min (la DMH no documenta la semántica; se infirió, ver docs/data-sources/dmh-emas.md).",
    "Sin control de calidad: valores muy altos o de sensores averiados se publican tal cual (la DMH no declara validación).",
    "La ventana del día de la DMH puede incluir hasta ~1 h del día siguiente en alguna estación (observado).",
    "Si la DMH cambia un total ya publicado (datos que llegan tarde), se guarda el nuevo y se cuenta la revisión (`rev`, `prev_mm`).",
]
RECENT_LIMITATIONS = [
    "Muestra horaria: cada corrida guarda la última lectura de cada estación (las estaciones miden cada ~10 min), no la serie completa.",
    "No sirve para sumar lluvia: para totales usar emas/daily. `rain_mm` es el incremento de esa lectura.",
    "Valores fuera de rango físico se publican como null.",
]


def local_date(dt: datetime) -> date:
    return dt.astimezone(LOCAL_TZ).date()


def day_end_utc(day: date) -> datetime:
    """Fin (UTC) del día local `day`."""
    return datetime.combine(day + timedelta(days=1), datetime.min.time(), tzinfo=LOCAL_TZ).astimezone(UTC)


# ---- diario ----


def merge_day(existing: list[list], new_rows: list[src.DailyRow]) -> list[list]:
    """Combina la lista guardada de un día con la nueva consulta. Fila = [code, mm, first, last, rev, prev_mm].

    Nuevo código → rev 0. Mismo código con otro total/horas → rev+1 y prev_mm = total anterior. Un código que ya no
    figura en la consulta nueva se conserva (no se borra evidencia publicada)."""
    by_code = {r[0]: r for r in existing}
    for n in new_rows:
        row = [n.code, n.mm, iso(n.first_at), iso(n.last_at), 0, None]
        old = by_code.get(n.code)
        if old is not None:
            if old[1:4] == row[1:4]:
                continue
            row[4] = old[4] + 1
            row[5] = old[1] if old[1] != n.mm else old[5]
        by_code[n.code] = row
    return [by_code[c] for c in sorted(by_code)]


def _daily_path(paths: Paths, year: int):
    return paths.published / "emas" / "daily" / f"{year}.json"


def _load_year(paths: Paths, year: int) -> dict:
    doc = read_json(_daily_path(paths, year))
    if doc:
        return doc
    return {
        "year": year,
        "source_id": "dmh-emas",
        "timezone": "America/Asuncion",
        "unit": "mm",
        "columns": ["code", "mm", "first_at", "last_at", "rev", "prev_mm"],
        "days": {},
        "limitations": DAILY_LIMITATIONS,
    }


def _day_total(day: date, docs: dict[int, dict], code: str, obs_at: datetime | None, status: str, today: date) -> tuple[float | None, str | None]:
    """(mm, última hora con lluvia). 0 solo si el día se consultó y la estación transmitía; si no, None."""
    rows = docs.get(day.year, {}).get("days", {}).get(day.isoformat())
    if rows is None:
        return None, None
    for r in rows:
        if r[0] == code:
            return r[1], r[3]
    if day == today:
        return (0.0, None) if status == "actualizado" else (None, None)
    return (0.0, None) if obs_at is not None and obs_at >= day_end_utc(day) else (None, None)


# ---- principal ----


def ingest_emas(
    paths: Paths,
    now: datetime | None = None,
    days: int = DEFAULT_DAYS,
    since: date | None = None,
    fetch_snapshot: Callable[[], bytes] | None = None,
    fetch_daily: Callable[[date], bytes] | None = None,
    sleep: Callable[[float], None] = time.sleep,
    pause: float = PAUSE_SECONDS,
) -> dict:
    """Una corrida. Nunca lanza por fallas de la fuente (queda en `run`); sí lanza por contrato roto o bugs."""
    now = (now or datetime.now(UTC)).astimezone(UTC).replace(microsecond=0)
    out = paths.published / "emas"
    with httpx.Client() as client:
        fetch_snapshot = fetch_snapshot or (lambda: src.fetch_snapshot(client))
        fetch_daily = fetch_daily or (lambda d: src.fetch_daily(d, client))
        errors: list[str] = []
        snap: src.Snapshot | None = None
        try:
            snap = src.parse_snapshot(fetch_snapshot())
        except (httpx.HTTPError, src.EmasFormatError) as e:
            errors.append(f"snapshot: {e}")
        ref = snap.updated_at if snap else now
        today = local_date(ref)

        # --- historial diario ---
        wanted = {today - timedelta(days=i) for i in range(max(1, days))}
        if since is not None:
            d = since
            while d <= today:
                wanted.add(d)
                d += timedelta(days=1)
        docs: dict[int, dict] = {}
        changed_days = revised = fetched = 0
        for i, day in enumerate(sorted(wanted)):
            if i:
                sleep(pause)
            try:
                rows = src.parse_daily(fetch_daily(day))
            except (httpx.HTTPError, src.EmasFormatError) as e:
                errors.append(f"diario {day}: {e}")
                continue
            fetched += 1
            doc = docs.setdefault(day.year, _load_year(paths, day.year))
            before = doc["days"].get(day.isoformat(), [])
            merged = merge_day(before, rows)
            if merged != before or day.isoformat() not in doc["days"]:
                changed_days += 1
            before_rev = {b[0]: b[4] for b in before}
            revised += sum(1 for r in merged if r[4] > before_rev.get(r[0], 0))
            doc["days"][day.isoformat()] = merged
        for year, doc in docs.items():
            doc["days"] = dict(sorted(doc["days"].items()))
            write_validated(_daily_path(paths, year), "emas-daily", doc, compact=True)
        for y in {today.year, (today - timedelta(days=1)).year}:
            if y not in docs:
                docs[y] = _load_year(paths, y)

        status = "success" if not errors else ("failed" if snap is None else "partial")
        run = {"status": status, "at": iso(now), "error": "; ".join(errors)[:500] or None}

        if snap is None:  # sin foto no hay nada que reescribir: solo se deja constancia de la falla
            prev = read_json(out / "latest.json")
            if prev:
                write_validated(out / "latest.json", "emas-latest", {**prev, "run": run})
            return {"status": status, "stations": 0, "fetched_days": fetched, "errors": errors, "sha256": None}

        # --- catálogo y última lectura ---
        _write_stable(out / "stations.json", "emas-stations", {
            "source_id": "dmh-emas",
            "source_url": src.SNAPSHOT_URL,
            "stations": [s.__dict__ for s in snap.stations],
            "rejected_stations": snap.rejected_stations,
            "limitations": STATIONS_LIMITATIONS,
        }, now)
        yesterday = today - timedelta(days=1)
        readings = {r.code: r for r in snap.readings}
        rows_latest, fresh = [], 0
        for s in snap.stations:
            r = readings.get(s.code)
            if r is None:
                status_s, delay, obs_at = "sin_datos", None, None
            else:
                delay = max(0.0, (snap.updated_at - r.obs_at).total_seconds() / 3600)
                status_s, obs_at = src.classify_delay(delay, snap.thresholds), r.obs_at
            fresh += status_s == "actualizado"
            t_mm, t_last = _day_total(today, docs, s.code, obs_at, status_s, today)
            y_mm, _ = _day_total(yesterday, docs, s.code, obs_at, status_s, today)
            rows_latest.append(
                {
                    "code": s.code,
                    "status": status_s,
                    "obs_at": iso(obs_at) if obs_at else None,
                    "delay_hours": round(delay, 2) if delay is not None else None,
                    "rain_mm": r.rain_mm if r else None,
                    "temp_c": r.temp_c if r else None,
                    "humidity_pct": r.humidity_pct if r else None,
                    "wind_ms": r.wind_ms if r else None,
                    "today_mm": t_mm,
                    "today_last_at": t_last,
                    "yesterday_mm": y_mm,
                }
            )
        write_validated(
            out / "latest.json",
            "emas-latest",
            {
                "generated_at": iso(now),
                "source_updated_at": iso(snap.updated_at),
                "today": today.isoformat(),
                "yesterday": yesterday.isoformat(),
                "thresholds": [t.__dict__ for t in snap.thresholds],
                "run": run,
                "stations": rows_latest,
            },
        )

        # --- ventana reciente (upsert por estación + hora) ---
        cutoff = snap.updated_at - timedelta(hours=RECENT_WINDOW_HOURS)
        prev = read_json(out / "recent.json") or {"rows": []}
        merged_recent = {(r[0], r[1]): r for r in prev["rows"] if r[1] >= iso(cutoff)}
        for r in snap.readings:
            if r.obs_at >= cutoff:
                merged_recent[(r.code, iso(r.obs_at))] = [r.code, iso(r.obs_at), r.rain_mm, r.temp_c, r.humidity_pct, r.wind_ms]
        recent = {
            "generated_at": iso(now),
            "window_hours": RECENT_WINDOW_HOURS,
            "columns": ["code", "obs_at", "rain_mm", "temp_c", "humidity_pct", "wind_ms"],
            "rows": [merged_recent[k] for k in sorted(merged_recent)],
            "limitations": RECENT_LIMITATIONS,
        }
        write_validated(out / "recent.json", "emas-recent", recent, compact=True)

    return {
        "status": status,
        "stations": len(snap.stations),
        "fresh": fresh,
        "stale": len(snap.stations) - fresh,
        "rejected_stations": snap.rejected_stations,
        "rejected_values": snap.rejected_values,
        "fetched_days": fetched,
        "changed_days": changed_days,
        "revised_rows": revised,
        "errors": errors,
        "sha256": snap.sha256,
    }

