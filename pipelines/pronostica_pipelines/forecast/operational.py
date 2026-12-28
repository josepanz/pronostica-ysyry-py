"""Pronóstico operativo EXPERIMENTAL de nivel (h = 1..14 d) con salvaguardas.

Flujo por estación: evaluación operativa publicada (`evaluation/{id}.operational.json`) → modelo elegido por
horizonte SOLO con métricas de backtest → salvaguardas → ajuste con los tramos continuos largos de la serie →
pronóstico p10/p50/p90 (conformal split) desde la última observación. Si una salvaguarda falla, se publica
`status = withheld` con los motivos y ninguna cifra.
"""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import numpy as np

from .. import __version__
from ..io import iso, read_json, write_validated
from ..paths import Paths
from .evaluate import (
    MAX_LAG_CAP,
    MIN_CALIBRATION,
    VALIDATION_DAYS,
    conformal_bounds,
    fit_select,
    load_series,
)
from .exog import OWN_LAGS, Forecaster
from .models import Frame, build_capped_grids

MAX_AGE_DAYS = 2  # (d) antigüedad máxima de la última observación
RANGE_MARGIN = 0.10  # (a) margen sobre el rango de entrenamiento, fracción del rango
MASE_LIMIT = 0.95  # (c) un horizonte con MASE de backtest ≥ este valor no se publica
COVERAGE_TARGET, COVERAGE_TOL = 0.80, 0.05
MIN_TRAIN_RUN = 365  # un tramo continuo cuenta como entrenamiento solo si dura ≥ 1 año
MIN_TRAIN_ORIGINS = 2 * VALIDATION_DAYS
KEEP_DECIMALS = 3

LIMITATIONS = [
    "Pronóstico experimental de nivel en la escala hidrométrica de la estación; no es profundidad de agua en ningún barrio.",
    "No es una alerta oficial ni sustituye indicaciones de las autoridades (DMH, SEN).",
    "Modelos estadísticos simples: no extrapolan a niveles que no vieron al entrenar (en esos casos se retienen). Los que usan vecinas con historia larga se entrenan desde 1975, con años previos a 2021 reconstruidos (no medidos por la DMH).",
    "La evaluación retrospectiva (backtest y test 2025) es la única medida de habilidad; los intervalos son empíricos, sin garantía de cobertura.",
]


def _fmt(x: float, d: int = 2) -> str:
    return f"{x:.{d}f}".replace(".", ",")


def select_models(ev: dict) -> dict[int, dict]:
    """Mejor modelo por horizonte usando SOLO métricas de backtest (subset all, menor MAE; empate → id).

    Devuelve {h: {model, mae, mase, coverage_test}}; el test 2025 solo se lee para *informar* la cobertura.
    """
    out: dict[int, dict] = {}
    for h in ev["protocol"]["horizons_days"]:
        bt = [
            m
            for m in ev["metrics"]
            if m["period"] == "backtest" and m["subset"] == "all" and m["horizon"] == h
        ]
        if not bt:
            continue
        best = min(bt, key=lambda m: (m["mae"], m["model"]))
        test = next(
            (m for m in ev["metrics"]
             if m["period"] == "test" and m["subset"] == "all" and m["horizon"] == h and m["model"] == best["model"]),
            None,
        )  # fmt: skip
        out[h] = {
            "model": best["model"], "mae": best["mae"], "mase": best["mase"],
            "coverage_test": test["coverage_p10_p90"] if test else None,
        }  # fmt: skip
    return out


def is_calibrated(coverage: float | None) -> bool:
    return coverage is not None and abs(coverage - COVERAGE_TARGET) <= COVERAGE_TOL + 1e-9


def long_run_mask(y: np.ndarray, min_len: int = MIN_TRAIN_RUN) -> np.ndarray:
    """True en las posiciones que pertenecen a un tramo continuo de ≥ `min_len` días finitos."""
    ok = np.isfinite(y)
    mask = np.zeros(len(y), dtype=bool)
    i = 0
    while i < len(y):
        if not ok[i]:
            i += 1
            continue
        j = i
        while j < len(y) and ok[j]:
            j += 1
        if j - i >= min_len:
            mask[i:j] = True
        i = j
    return mask


def _last_date(path: Path) -> date:
    return max(date.fromisoformat(o["date"]) for o in json.loads(path.read_bytes())["observations"])


def _model_lags(mid: str, params: dict) -> set[int]:
    if "lags" in params:
        return set(params["lags"])
    if "p" in params:
        return set(range(1, params["p"]))
    if "k" in params:
        return set(range(1, params["k"]))
    if "window" in params:
        return set(range(1, params["window"]))
    return set()


def _tail_run(y: np.ndarray, i0: int) -> int:
    n = 0
    while i0 - n >= 0 and np.isfinite(y[i0 - n]):
        n += 1
    return n


def build_forecast(
    ev: dict | None, series_path: Path, station_id: str, now: datetime, exog: Forecaster | None = None
) -> dict:
    """Pronóstico (publicado o retenido) de una estación.

    Por horizonte: primero el modelo con estaciones vecinas adoptado en `evaluation-exog` (si tiene todos sus datos);
    si no, el modelo actual (solo nivel propio) de la evaluación operativa, con sus salvaguardas.
    """
    horizons = sorted({*(ev["protocol"]["horizons_days"] if ev else []), *(exog.adopted if exog else [])})
    L = int(ev["protocol"]["max_lag"]) if ev else MAX_LAG_CAP
    sel = select_models(ev) if ev else {}
    f, days, _ = load_series(series_path, cutoff=_last_date(series_path))
    first = days[0].astype(date)
    fin = np.isfinite(f.y)
    i0 = int(np.nonzero(fin)[0][-1])
    origin_date = first + timedelta(days=i0)
    origin_level = float(f.y[i0])
    age = (now.date() - origin_date).days
    tf = Frame(y=np.where(long_run_mask(f.y), f.y, np.nan), doy=f.doy)
    tfin = np.isfinite(tf.y)
    tr_min = float(tf.y[tfin].min()) if tfin.any() else None
    tr_max = float(tf.y[tfin].max()) if tfin.any() else None
    tr_period = None
    if tfin.any():
        idx = np.nonzero(tfin)[0]
        tr_period = (first + timedelta(days=int(idx[0])), first + timedelta(days=int(idx[-1])))

    local_reasons: list[str] = []  # salvaguardas del modelo actual (solo nivel propio)
    # (a) nivel fuera del rango de entrenamiento con margen del 10 % del rango
    level_ok = False
    if tr_min is not None and tr_max is not None:
        margin = RANGE_MARGIN * (tr_max - tr_min)
        level_ok = tr_min - margin <= origin_level <= tr_max + margin
        if not level_ok:
            local_reasons.append(
                f"Nivel actual fuera del rango de entrenamiento (máx. entrenado {_fmt(tr_max)} m; "
                f"nivel en el origen {_fmt(origin_level)} m)."
            )
    else:
        local_reasons.append("Sin tramos continuos de entrenamiento suficientes.")
    # (b) ventana de entrada continua
    run = _tail_run(f.y, i0)
    window_ok = run >= L + 1
    if not window_ok:
        local_reasons.append(f"Ventana de entrada con huecos: se necesitan {L + 1} días seguidos y hay {run}.")
    # (d) antigüedad de la última observación: vale para todos los modelos
    age_ok = age <= MAX_AGE_DAYS
    stale = [] if age_ok else [f"La última observación es de hace {age} días (máximo permitido: {MAX_AGE_DAYS})."]

    guards: dict = {
        "level_in_range": {
            "ok": level_ok, "origin_level": round(origin_level, KEEP_DECIMALS), "train_min": tr_min,
            "train_max": tr_max, "margin_fraction": RANGE_MARGIN,
        },
        "window_continuous": {"ok": window_ok, "required_days": L + 1, "observed_days": run},
        "last_observation_age_days": {"ok": age_ok, "value": age, "max_allowed": MAX_AGE_DAYS},
        "horizons_withheld": [],
    }  # fmt: skip
    mase = {h: {"lead_days": h, "model_id": s["model"], "mase": s["mase"]} for h, s in sel.items()}
    cover = {h: {"lead_days": h, "model_id": s["model"], "coverage": s["coverage_test"]} for h, s in sel.items()}
    values: list[dict] = []
    held: list[dict] = []
    lags_used: set[int] = set()
    train_starts, train_ends = [], []
    max_lag = L

    local_ok = ev is not None and level_ok and window_ok
    grids = build_capped_grids(L) if local_ok else {}
    valid_t = tf.valid_input(L) if local_ok else None
    cands = np.nonzero(valid_t[:-1] & tfin[1:])[0] if local_ok else []
    fitted: dict[str, tuple] = {}

    for h in horizons if age_ok else []:
        x = exog.predict(h, origin_date) if exog else None
        if x is not None:
            values.append({
                "valid_date": (origin_date + timedelta(days=h)).isoformat(), "lead_days": h, "model_id": x["model_id"],
                "p10": round(x["p10"], KEEP_DECIMALS), "p50": round(x["p50"], KEEP_DECIMALS),
                "p90": round(x["p90"], KEEP_DECIMALS), "interval_calibrated": is_calibrated(x["coverage_test"]),
                "inputs": x["inputs"], "mae_test_m": x["mae_test"],
            })  # fmt: skip
            mase[h] = {"lead_days": h, "model_id": x["model_id"], "mase": x["mase_backtest"]}
            cover[h] = {"lead_days": h, "model_id": x["model_id"], "coverage": x["coverage_test"]}
            train_starts.append(x["train_start"])
            train_ends.append(x["train_end"])
            lags_used |= set(OWN_LAGS) | {d for i in x["inputs"] for d in i["days_before"] if d > 0}
            max_lag = max(max_lag, x["max_lag"])
            continue
        if not local_ok:
            continue
        s = sel.get(h)
        if s is None:
            held.append({"lead_days": h, "reason": "Sin métricas de backtest para este horizonte."})
            continue
        if s["mase"] is None or s["mase"] >= MASE_LIMIT:
            txt = "n/d" if s["mase"] is None else _fmt(s["mase"])
            held.append({"lead_days": h, "reason": f"Horizonte {h} d: el mejor modelo no supera con claridad a la persistencia en el backtest (MASE {txt} ≥ {_fmt(MASE_LIMIT)})."})  # fmt: skip
            continue
        if len(cands) < MIN_TRAIN_ORIGINS:
            held.append({"lead_days": h, "reason": "Datos de entrenamiento insuficientes para calibrar el intervalo."})
            continue
        mid = s["model"]
        if mid not in fitted:
            cls, grid = grids[mid]
            model, params, res = fit_select(tf, valid_t, tfin, int(cands[-VALIDATION_DAYS]), tf.n, cls, grid, ev["protocol"]["horizons_days"])  # fmt: skip
            fitted[mid] = (model, params, res)
        model, params, res = fitted[mid]
        lo, hi = conformal_bounds(res[h])
        if not np.isfinite(lo) or len(res[h]) < MIN_CALIBRATION:
            held.append({"lead_days": h, "reason": f"Horizonte {h} d: calibración del intervalo insuficiente."})
            continue
        p50 = float(model.predict(f, np.array([i0]), h)[0])
        p10, p90 = min(p50 + lo, p50), max(p50 + hi, p50)
        lags_used |= _model_lags(mid, params)
        if tr_period:
            train_starts.append(tr_period[0])
            train_ends.append(tr_period[1])
        mae = next((m["mae"] for m in ev["metrics"] if m["period"] == "test" and m["subset"] == "all" and m["model"] == mid and m["horizon"] == h), None)  # fmt: skip
        values.append({
            "valid_date": (origin_date + timedelta(days=h)).isoformat(), "lead_days": h, "model_id": mid,
            "p10": round(p10, KEEP_DECIMALS), "p50": round(p50, KEEP_DECIMALS), "p90": round(p90, KEEP_DECIMALS),
            "interval_calibrated": is_calibrated(s["coverage_test"]), "inputs": [], "mae_test_m": mae,
        })  # fmt: skip

    reasons = list(stale)
    if age_ok:
        done = {v["lead_days"] for v in values} | {w["lead_days"] for w in held}
        rest = [h for h in horizons if h not in done]
        if not values:
            reasons += local_reasons
        else:  # hay cifras en otros plazos: el motivo del modelo actual va por plazo
            held += [{"lead_days": h, "reason": f"Horizonte {h} d: sin modelo con vecinas que gane al actual. {' '.join(local_reasons)}".strip()} for h in rest]  # fmt: skip
        held.sort(key=lambda w: w["lead_days"])
        if not values:
            reasons.append("Ningún horizonte supera las salvaguardas de habilidad y calibración.")
        reasons += [w["reason"] for w in held]
    else:
        reasons = local_reasons + stale
    guards["horizons_withheld"] = held

    status = "published" if values else "withheld"
    ids = [v["model_id"] for v in values]
    model_id = max(set(ids), key=lambda m: (ids.count(m), m)) if ids else None
    if values:
        tr_period = (min(train_starts), max(train_ends)) if train_starts else tr_period
    return {
        "station_id": station_id,
        "issued_at": iso(now),
        "origin_date": origin_date.isoformat(),
        "model_id": model_id,
        "model_version": f"eval-{ev['data_sha256'][:12]}" if ev else f"exog-{exog.doc['generated_at'][:10]}",
        "code_version": __version__,
        "training_period": {"start": tr_period[0].isoformat(), "end": tr_period[1].isoformat()} if tr_period else None,
        "max_lag": max_lag,
        "lags_used": sorted(x for x in lags_used if x > 0),
        "status": status,
        "withheld_reasons": reasons,
        "guards": guards,
        "values": values,
        "skill_summary": {
            "nominal_coverage": ev["protocol"]["interval"]["nominal_coverage"] if ev else 0.8,
            "mase_backtest": [mase[h] for h in sorted(mase)],
            "coverage_test": [cover[h] for h in sorted(cover)],
        },
        "limitations": LIMITATIONS,
    }


def verify_archive(paths: Paths, station_id: str, now: datetime) -> int:
    """Agrega/actualiza `verification` en los pronósticos archivados cuando llegan las observaciones reales."""
    d = paths.published / "forecasts" / station_id
    series = read_json(paths.published / "series" / f"{station_id}.json")
    if not d.exists() or series is None:
        return 0
    obs = {o["date"]: o["value"] for o in series["observations"]}
    changed = 0
    for p in sorted(d.glob("????-??-??.json")):
        fc = read_json(p)
        if fc["status"] != "published" or fc.get("verification", {}).get("complete"):
            continue
        items = []
        for v in fc["values"]:
            if v["valid_date"] in obs:
                y = obs[v["valid_date"]]
                items.append({
                    "valid_date": v["valid_date"], "lead_days": v["lead_days"], "observed": y,
                    "error": round(v["p50"] - y, KEEP_DECIMALS), "inside_interval": v["p10"] <= y <= v["p90"],
                })  # fmt: skip
        if not items:
            continue
        old = fc.get("verification")
        if old and len(old["items"]) == len(items):
            continue
        fc["verification"] = {
            "checked_at": iso(now),
            "complete": len(items) == len(fc["values"]),
            "items": items,
        }
        write_validated(p, "forecast", fc)
        changed += 1
    return changed


def run_forecasts(paths: Paths, now: datetime | None = None, only: str | None = None) -> list[dict]:
    """Emite el pronóstico de cada estación con evaluación operativa publicada y verifica los archivados."""
    now = now or datetime.now(UTC)
    out = []
    pub = paths.published
    ids = {p.name.removesuffix(".operational.json") for p in (pub / "evaluation").glob("*.operational.json")}
    ids |= {p.stem for p in (pub / "evaluation-exog").glob("*.json") if (read_json(p) or {}).get("adopted")}
    for sid in sorted(ids):
        if only and sid != only:
            continue
        ev = read_json(pub / "evaluation" / f"{sid}.operational.json")
        fc = build_forecast(ev, pub / "series" / f"{sid}.json", sid, now, Forecaster(paths, sid))
        d = pub / "forecasts" / sid
        verify_archive(paths, sid, now)
        write_validated(d / "latest.json", "forecast", fc)
        arch = d / f"{fc['origin_date']}.json"
        if fc["status"] == "published" and not arch.exists():
            write_validated(arch, "forecast", fc)
        out.append(fc)
    return out


def format_report(results: list[dict]) -> str:
    if not results:
        return "forecast run: sin evaluaciones operativas publicadas (ejecutar `evaluate operational`)"
    lines = []
    for fc in results:
        head = (
            f"forecast {fc['station_id']}: {fc['status']} origen={fc['origin_date']} modelo={fc['model_id']}"
        )
        lines.append(head + (f" horizontes={[v['lead_days'] for v in fc['values']]}" if fc["values"] else ""))
        lines += [f"  - {r}" for r in fc["withheld_reasons"]]
    return "\n".join(lines)
