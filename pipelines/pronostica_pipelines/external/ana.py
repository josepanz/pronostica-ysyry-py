"""ANA Brasil sin cuenta: más reglas del alto Paraguay y sus afluentes (servicio abierto ServiceANA.asmx)."""

from __future__ import annotations

import time
from datetime import date, datetime, timedelta

import numpy as np
import yaml

from ..adapters import ana as anaapi
from ..io import read_json, write_validated
from ..paths import CONFIG_DIR, Paths
from ..upstream import ATTRIBUTIONS, LIMITATIONS, QUALITIES, RECHECK_DAYS, TELEMETRY_DAYS
from .common import out_dir


def load_stations() -> list[dict]:
    return yaml.safe_load((CONFIG_DIR / "external.yml").read_text("utf-8"))["ana_stations"]


def fetch_station(code: str, prev: dict, today: date, history_start: date, f_hist, f_tel) -> dict:
    start = history_start if not prev else today - timedelta(days=RECHECK_DAYS)
    new = dict(prev)
    for d, (cm, lvl) in anaapi.parse_historical(f_hist(code, start, today)).items():
        if d >= history_start.isoformat():
            new[d] = (round(cm / 100, 3), "c" if lvl == 2 else "b")
    try:
        tel = anaapi.parse_telemetry_daily(f_tel(code, today - timedelta(days=TELEMETRY_DAYS), today), today)
    except Exception:  # sin telemetría: queda el histórico
        tel = {}
    new.update({d: (round(cm / 100, 3), "t") for d, (cm, _) in tel.items()})
    return new


def lag_correlation(levels: dict[str, float], target: dict[str, float], max_lag: int = 150) -> dict | None:
    """Correlación del cambio a 30 días de la estación con el de Asunción `lag` días después (orígenes desde 1996)."""

    def change(series: dict[str, float]) -> dict[date, float]:
        out = {}
        for d, v in series.items():
            day = date.fromisoformat(d)
            before = series.get((day - timedelta(days=30)).isoformat())
            if before is not None and day.year >= 1996:
                out[day] = v - before
        return out

    a, b = change(levels), change(target)
    best = None
    for lag in range(0, max_lag + 1, 5):
        pairs = [(v, b[d + timedelta(days=lag)]) for d, v in a.items() if d + timedelta(days=lag) in b]
        if len(pairs) < 365:
            continue
        x, y = np.array(pairs).T
        r = float(np.corrcoef(x, y)[0, 1])
        if best is None or r > best["pearson_r"]:
            best = {"lag_days": lag, "pearson_r": round(r, 3), "n": len(pairs)}
    return best


def ingest(paths: Paths, now: datetime, f_hist=anaapi.fetch_historical, f_tel=anaapi.fetch_telemetry, pause: float = 3.0) -> dict:
    today = now.date()
    errors, items = [], []
    target = read_json(paths.published / "outlook" / "dmh-2000086218.reconstructed.json") or {"observations": []}
    asu = {o[0]: o[1] for o in target.get("observations", [])}
    series = read_json(paths.published / "series" / "dmh-2000086218.json") or {"observations": []}
    asu.update({o["date"]: o["value"] for o in series["observations"]})
    for cfg in load_stations():
        sid = f"ana-{cfg['code']}"
        path = out_dir(paths) / "ana" / f"{sid}.json"
        prev_doc = read_json(path)
        prev = {d: (v, q) for d, v, q in prev_doc["observations"]} if prev_doc else {}
        try:
            merged = fetch_station(cfg["code"], prev, today, date.fromisoformat(str(cfg.get("history_start", "1995-01-01"))), f_hist, f_tel)
        except Exception as exc:
            errors.append(f"{cfg['code']}: {type(exc).__name__}")
            merged = prev
        time.sleep(pause)
        if not merged:
            continue
        obs = [[d, merged[d][0], merged[d][1]] for d in sorted(merged)]
        doc = {
            "id": sid, "source_id": "ana", "source_station_code": cfg["code"], "name": cfg["name"], "river": cfg["river"],
            "country": "Brasil", "location": {"lat": cfg["lat"], "lon": cfg["lon"], "note": "Coordenadas de ListaEstacoesTelemetricas (ANA)."},
            "unit": "m", "datum_note": "Cero de escala local; no comparable con el de las estaciones DMH.", "kind": "observado",
            "observations": obs, "qualities": QUALITIES["ana"], "latest": {"date": obs[-1][0], "value": obs[-1][1]},
            "limitations": LIMITATIONS["ana"], "attribution": ATTRIBUTIONS["ana"],
        }  # fmt: skip
        write_validated(path, "upstream-series", doc, compact=True)
        items.append({"id": sid, "name": cfg["name"], "river": cfg["river"], "date": obs[-1][0], "value_m": obs[-1][1],
                      "lag": lag_correlation({d: v for d, v, _ in obs}, asu)})  # fmt: skip
    if not items:
        raise RuntimeError(f"ANA sin datos: {errors[:3]}")
    if errors:
        print(f"external ana: {errors}")
    return {"data_until": max(i["date"] for i in items), "read": len(items), "latest": {"stations": items}}
