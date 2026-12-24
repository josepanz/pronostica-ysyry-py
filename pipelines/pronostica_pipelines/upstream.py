"""Ingesta de niveles de estaciones aguas arriba/vecinas (ANA Brasil e INA Argentina): histórico una vez, luego incremental.

Los niveles son OBSERVADOS pero con cero de escala local: no se comparan en valor absoluto con la DMH.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta

import yaml

from .adapters import ana, ina
from .catalog import new_run, record_run
from .io import ContractError, read_json, write_validated
from .paths import CONFIG_DIR, Paths

PAUSE_SECONDS = 2.0
ANA_HISTORY_START = date(1900, 1, 1)  # la serie de Ladário arranca en 1900-01
INA_HISTORY_START = date(1900, 1, 1)
RECHECK_DAYS = 400  # ANA: relee el último año+ para tomar consistencias nuevas
INA_RECHECK_DAYS = 60
RECENT_IN_INDEX = 30  # últimas lecturas que se copian al índice (tendencia corta en la web sin bajar la serie)
TELEMETRY_DAYS = 45

ATTRIBUTIONS = {
    "ana": "Agência Nacional de Águas e Saneamento Básico (ANA), Brasil – Rede Hidrometeorológica Nacional / Telemetria (SGB-CPRM)",
    "ina": "Instituto Nacional del Agua (INA), Argentina – Sistema de Alerta Hidrológico (red de escalas de la Prefectura Naval Argentina)",
}
QUALITIES = {
    "ana": {
        "c": "ANA nivel de consistencia 2 (dato consistido por la fuente)",
        "b": "ANA nivel de consistencia 1 (dato bruto de la fuente, sin consistir)",
        "t": "Media diaria propia de la telemetría de 15 min de la ANA (≥ 48 lecturas), sin consistir; la hora no trae zona declarada",
    },
    "ina": {"o": "Lectura de escala publicada por el INA (última lectura del día local UTC−3), sin consistir por este proyecto"},
}
RANK = {"t": 0, "b": 1, "c": 2, "o": 1}
LIMITATIONS = {
    "ana": [
        "Cero de escala LOCAL de la ANA: el nivel no es comparable con el de las estaciones DMH (la DMH republica Ladário y Porto Murtinho con otro formato).",
        "Los niveles se publican en metros; la fuente los entrega en centímetros.",
        "Los datos más recientes (≈ últimos 5 meses) vienen sin consistir (bruto o telemetría) y pueden revisarse.",
        "Licencia de los datos no declarada de forma explícita: el sitio de la ANA indica CC BY-ND 3.0 para su contenido y política de datos abiertos; se republican los valores diarios sin modificarlos y con atribución (pendiente de verificación).",  # noqa: E501
    ],
    "ina": [
        "Cero de escala LOCAL (escala de la Prefectura): el nivel no es comparable con el de las estaciones DMH.",
        "Hay lecturas más espaciadas en los primeros decenios del registro; los días sin lectura son huecos (no se interpolan).",
        "La API pública no declara licencia ni términos de uso: se publica con atribución, licencia desconocida — pendiente de verificación.",  # noqa: E501
    ],
}


def load_stations() -> list[dict]:
    return yaml.safe_load((CONFIG_DIR / "upstream_stations.yml").read_text("utf-8"))["stations"]


def _merge(old: dict[str, tuple[float, str]], new: dict[str, tuple[float, str]]) -> dict[str, tuple[float, str]]:
    out = dict(old)
    for d, (v, q) in new.items():
        if d not in out or RANK[q] >= RANK[out[d][1]]:
            out[d] = (v, q)
    return out


def _fetch_ana(cfg: dict, prev: dict, today: date, f_hist, f_tel) -> tuple[dict, int]:
    code = cfg["code"]
    start = ANA_HISTORY_START if not prev else today - timedelta(days=RECHECK_DAYS)
    new: dict[str, tuple[float, str]] = {}
    hist = ana.parse_historical(f_hist(code, start, today))
    for d, (cm, lvl) in hist.items():
        new[d] = (round(cm / 100, 3), "c" if lvl == 2 else "b")
    read = len(hist)
    try:  # la telemetría no existe para todas las estaciones: sin ella se sigue con el histórico
        tel = ana.parse_telemetry_daily(f_tel(code, today - timedelta(days=TELEMETRY_DAYS), today), today)
    except Exception:  # noqa: BLE001 - red/XML ajeno: no invalida lo histórico ya obtenido
        tel = {}
    for d, (cm, _n) in tel.items():
        new[d] = (round(cm / 100, 3), "t")
    return new, read + len(tel)


def _fetch_ina(cfg: dict, prev: dict, today: date, f_obs) -> tuple[dict, int]:
    first = date.fromisoformat(str(cfg["history_start"])) if cfg.get("history_start") else INA_HISTORY_START
    start = first if not prev else today - timedelta(days=INA_RECHECK_DAYS)
    new: dict[str, tuple[float, str]] = {}
    read = 0
    y = start.year
    while y <= today.year:
        a = max(start, date(y, 1, 1))
        b = min(today + timedelta(days=1), date(y + ina.CHUNK_YEARS - 1, 12, 31))
        obs = ina.parse_observations(f_obs(cfg["series_id"], a, b))
        read += len(obs)
        new.update({d: (round(v, 3), "o") for d, v in obs.items()})
        y += ina.CHUNK_YEARS
    return new, read


def ingest_upstream(
    paths: Paths,
    stations: list[dict] | None = None,
    f_hist: Callable = ana.fetch_historical,
    f_tel: Callable = ana.fetch_telemetry,
    f_obs: Callable = ina.fetch_observations,
    clock: Callable[[], datetime] = lambda: datetime.now(UTC),
    sleep: Callable[[float], None] = time.sleep,
    pause: float = PAUSE_SECONDS,
    only_source: str | None = None,
) -> list[dict]:
    runs = []
    cfgs = [c for c in (stations or load_stations()) if only_source in (None, c["source_id"])]
    for i, cfg in enumerate(cfgs):
        if i:
            sleep(pause)
        started = clock()
        sid = cfg["id"]
        path = paths.published / "upstream" / f"{sid}.json"
        try:
            prev_doc = read_json(path)
            prev = {d: (v, q) for d, v, q in prev_doc["observations"]} if prev_doc else {}
            today = started.date()
            if cfg["source_id"] == "ana":
                new, read = _fetch_ana(cfg, prev, today, f_hist, f_tel)
            else:
                new, read = _fetch_ina(cfg, prev, today, f_obs)
            if not new and not prev:
                raise ValueError("la fuente no devolvió ningún dato")
            merged = _merge(prev, new)
            obs = [[d, merged[d][0], merged[d][1]] for d in sorted(merged)]
            doc = {
                "id": sid, "source_id": cfg["source_id"], "source_station_code": cfg["code"], "name": cfg["name"],
                "river": cfg["river"], "country": cfg["country"], "location": cfg["location"], "unit": "m",
                "datum_note": "Cero de escala local de la estación; no comparable con el cero de las estaciones DMH.",
                "kind": "observado", "observations": obs, "qualities": QUALITIES[cfg["source_id"]],
                "latest": {"date": obs[-1][0], "value": obs[-1][1]} if obs else None,
                "limitations": LIMITATIONS[cfg["source_id"]], "attribution": ATTRIBUTIONS[cfg["source_id"]],
            }  # fmt: skip
            if cfg.get("reference_levels"):
                doc["reference_levels"] = cfg["reference_levels"]
            write_validated(path, "upstream-series", doc, compact=True)
            run = new_run(cfg["source_id"], f"{cfg['source_id']}-{cfg['code']}", started, clock(), "success", read=read, written=len(obs))
        except ContractError:
            raise
        except Exception as exc:  # falla de fuente: se registra; los datos previos quedan intactos
            run = new_run(cfg["source_id"], f"{cfg['source_id']}-{cfg['code']}", started, clock(), "failed", error=f"{type(exc).__name__}: {exc}")
        record_run(paths, run)
        runs.append(run)
    write_index(paths, cfgs if only_source is None else None)
    return runs


def write_index(paths: Paths, cfgs: list[dict] | None = None) -> None:
    """`upstream/index.json`: listado de estaciones publicadas (contrato `upstream-index`)."""
    items = []
    for cfg in load_stations():
        d = read_json(paths.published / "upstream" / f"{cfg['id']}.json")
        if d:
            items.append({
                "id": d["id"], "source_id": d["source_id"], "name": d["name"], "river": d["river"],
                "country": d["country"], "location": d["location"], "latest": d["latest"],
                "first_date": d["observations"][0][0], "count": len(d["observations"]),
                "glofas_point": cfg.get("glofas_point"),
                "recent": [[o[0], o[1]] for o in d["observations"][-RECENT_IN_INDEX:]],
                **({"reference_levels": d["reference_levels"]} if d.get("reference_levels") else {}),
            })  # fmt: skip
    write_validated(paths.published / "upstream" / "index.json", "upstream-index", {"stations": items})
