"""Adaptador DMH: estaciones meteorológicas automáticas (EMAS).

Dos fuentes públicas que usa la propia página https://www.meteorologia.gov.py/emas/ y /precipitacion-automatica/:

- `emas/data.json`: FOTO de la última lectura de cada estación (se actualiza cada ~3 min).
- `precipitacion-automatica/data.php?fecha=AAAA-MM-DD`: lluvia acumulada del día local por estación (solo las que
  registraron lluvia). Es el único historial que expone la DMH.

Las horas de ambas fuentes son UTC; el «día» del listado diario es el día local de Paraguay.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from datetime import UTC, date, datetime

import httpx

USER_AGENT = "PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py)"
SNAPSHOT_URL = "https://www.meteorologia.gov.py/emas/data.json"
DAILY_URL = "https://www.meteorologia.gov.py/precipitacion-automatica/data.php"
TIMEOUT_SECONDS = 30

# Rango físico: un valor fuera se descarta (queda null y se cuenta como rechazado), no se corrige.
MAX_RAIN_PER_READING_MM = 100.0
MAX_RAIN_PER_DAY_MM = 600.0
PARAGUAY_LAT = (-28.0, -19.0)
PARAGUAY_LON = (-63.0, -54.0)


class EmasFormatError(Exception):
    """La respuesta de la fuente no tiene la forma esperada."""


@dataclass(frozen=True)
class Station:
    code: str
    omm_code: str | None
    name: str
    city: str | None
    department: str | None
    network: str
    lat: float
    lon: float
    elevation_m: float | None
    station_type: str | None
    source_status: str  # "activo" | "inactivo"


@dataclass(frozen=True)
class Reading:
    code: str
    obs_at: datetime  # UTC
    rain_mm: float | None
    temp_c: float | None
    humidity_pct: float | None
    wind_ms: float | None
    source_class: str | None  # `estado_transmision.estado` de la fuente (a menudo null)


@dataclass(frozen=True)
class Threshold:
    id: str
    name: str
    min_hours: float
    max_hours: float | None


@dataclass
class Snapshot:
    updated_at: datetime  # `actualizado.utc`
    thresholds: list[Threshold]
    stations: list[Station] = field(default_factory=list)
    readings: list[Reading] = field(default_factory=list)
    no_data: list[str] = field(default_factory=list)  # estaciones sin lectura (códigos)
    rejected_stations: int = 0
    rejected_values: int = 0
    sha256: str = ""


@dataclass(frozen=True)
class DailyRow:
    code: str
    mm: float
    first_at: datetime  # UTC
    last_at: datetime  # UTC


def _client_get(url: str, params: dict | None = None, client: httpx.Client | None = None) -> bytes:
    resp = (client or httpx).get(
        url, params=params, headers={"User-Agent": USER_AGENT}, timeout=TIMEOUT_SECONDS, follow_redirects=True
    )
    resp.raise_for_status()
    return resp.content


def fetch_snapshot(client: httpx.Client | None = None) -> bytes:
    """1 request."""
    return _client_get(SNAPSHOT_URL, client=client)


def fetch_daily(day: date, client: httpx.Client | None = None) -> bytes:
    """1 request por día local."""
    return _client_get(DAILY_URL, {"fecha": day.isoformat()}, client)


def _utc(text: str) -> datetime:
    """`2026-12-21T12:20:00+0000` (snapshot) o `2026-12-21 08:00:00` (diario, sin zona = UTC)."""
    t = text.strip().replace(" ", "T")
    if len(t) == 19:
        return datetime.fromisoformat(t).replace(tzinfo=UTC)
    return datetime.strptime(t, "%Y-%m-%dT%H:%M:%S%z").astimezone(UTC)


def _num(block: object, lo: float, hi: float) -> tuple[float | None, bool]:
    """(valor, rechazado). `block` = {"valor": n|null, ...}. Fuera de [lo, hi] → (None, True)."""
    if not isinstance(block, dict):
        return None, False
    v = block.get("valor")
    if v is None:
        return None, False
    if isinstance(v, bool) or not isinstance(v, int | float):
        return None, True
    if not lo <= v <= hi:
        return None, True
    return float(v), False


def parse_snapshot(raw: bytes | str) -> Snapshot:
    try:
        doc = json.loads(raw)
        updated = _utc(doc["actualizado"]["utc"])
        stations_raw = doc["estaciones"]
        thresholds = [
            Threshold(k, v["name"], float(v["min_value"]), None if v["max_value"] is None else float(v["max_value"]))
            for k, v in doc["estados"].items()
        ]
    except (KeyError, TypeError, ValueError, json.JSONDecodeError) as e:
        raise EmasFormatError(f"emas/data.json: formato inesperado ({e})") from e
    thresholds.sort(key=lambda t: t.min_hours)
    snap = Snapshot(updated, thresholds, sha256=hashlib.sha256(raw if isinstance(raw, bytes) else raw.encode()).hexdigest())
    for entry in stations_raw.values():
        meta = entry.get("metadatos") or {}
        code = str(meta.get("codigo") or "").strip()
        lat, lon = meta.get("latitud"), meta.get("longitud")
        if (
            not code
            or not isinstance(lat, int | float)
            or not isinstance(lon, int | float)
            or not (PARAGUAY_LAT[0] <= lat <= PARAGUAY_LAT[1] and PARAGUAY_LON[0] <= lon <= PARAGUAY_LON[1])
        ):
            snap.rejected_stations += 1
            continue
        alt = meta.get("altura")
        snap.stations.append(
            Station(
                code=code,
                omm_code=(str(meta["codigo_omm"]).strip() or None) if meta.get("codigo_omm") is not None else None,
                name=str(meta.get("nombre") or code).strip(),
                city=(meta.get("ciudad") or None),
                department=(meta.get("departamento") or None),
                network=str(meta.get("red") or "").strip(),
                lat=round(float(lat), 6),
                lon=round(float(lon), 6),
                elevation_m=float(alt) if isinstance(alt, int | float) and not isinstance(alt, bool) else None,
                station_type=(meta.get("tipo_estacion") or None),
                source_status="inactivo" if meta.get("estado") == "inactivo" else "activo",
            )
        )
        obs = entry.get("ultima_observacion")
        if not obs or not (obs.get("fecha") or {}).get("utc"):
            snap.no_data.append(code)
            continue
        try:
            obs_at = _utc(obs["fecha"]["utc"])
        except ValueError:
            snap.no_data.append(code)
            snap.rejected_values += 1
            continue
        rain, r1 = _num(obs.get("precipitacion"), 0, MAX_RAIN_PER_READING_MM)
        temp, r2 = _num(obs.get("temperatura_aire"), -20, 55)
        hum, r3 = _num(obs.get("humedad_relativa"), 0, 100)
        wind, r4 = _num(obs.get("velocidad_viento"), 0, 80)
        snap.rejected_values += r1 + r2 + r3 + r4
        et = meta.get("estado_transmision")
        snap.readings.append(
            Reading(code, obs_at, rain, temp, hum, wind, et.get("estado") if isinstance(et, dict) else None)
        )
    snap.stations.sort(key=lambda s: s.code)
    snap.readings.sort(key=lambda r: r.code)
    return snap


def classify_delay(delay_hours: float, thresholds: list[Threshold]) -> str:
    """Clase de retraso según `estados` del feed: se compara la parte entera de las horas (0–2 h = actualizado)."""
    whole = int(delay_hours)
    chosen = thresholds[0].id
    for t in thresholds:
        if whole >= t.min_hours:
            chosen = t.id
    return chosen


def parse_daily(raw: bytes | str) -> list[DailyRow]:
    """Filas del listado diario. Filas inválidas (valor ausente/negativo/imposible, horas ilegibles) se descartan."""
    try:
        doc = json.loads(raw)
    except json.JSONDecodeError as e:
        raise EmasFormatError(f"data.php: no es JSON ({e})") from e
    if not isinstance(doc, dict) or doc.get("status") != "success" or not isinstance(doc.get("data"), list):
        raise EmasFormatError("data.php: respuesta sin status=success/data")
    rows: dict[str, DailyRow] = {}
    for r in doc["data"]:
        try:
            code = str(r["dmh_code"]).strip()
            mm = r["value"]
            if not code or isinstance(mm, bool) or not isinstance(mm, int | float) or not 0 < mm <= MAX_RAIN_PER_DAY_MM:
                continue
            rows[code] = DailyRow(code, round(float(mm), 2), _utc(r["first_occurrence"]), _utc(r["last_occurrence"]))
        except (KeyError, TypeError, ValueError):
            continue
    return [rows[c] for c in sorted(rows)]
