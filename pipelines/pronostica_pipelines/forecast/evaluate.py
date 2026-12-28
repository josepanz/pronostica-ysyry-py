"""Evaluación retrospectiva honesta: rolling-origin con reentrenamiento mensual y train expandible.

Cada mes M es un fold: el train son las filas cuyo objetivo cae antes de M; los hiperparámetros se eligen
con un bloque de validación (últimos `VALIDATION_DAYS` días del train) y los escaladores se ajustan solo con
filas de train. Luego se predice desde cada origen diario de M. El test (2025) se reporta aparte.
"""

from __future__ import annotations

import hashlib
import json
import math
import platform
from collections import Counter
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import numpy as np
import sklearn

from .. import __version__
from ..io import iso, read_json, write_validated
from ..paths import Paths
from .conclusion import build_conclusion
from .models import GRIDS, MAX_LAG, MIN_CAPPED_LAG, SEED, Frame, build_capped_grids

HORIZONS = list(range(1, 8))  # baselines S7 y criterio de elección de hiperparámetros
OPERATIONAL_HORIZONS = list(range(1, 15))  # S34: la variante operativa llega a 14 días
VALIDATION_DAYS = 180
MIN_TRAIN_DAYS = 600
FLOOD_Q = 0.90
Q_LO, Q_HI = 0.10, 0.90
TEST_START, TEST_END = date(2025, 1, 1), date(2025, 12, 31)
MODEL_ORDER = list(GRIDS)
MIN_RUN_DAYS = 1095
MIN_TEST_OBS = 330


def _r(x: float) -> float:
    return round(float(x), 6)


def load_series(path: Path, cutoff: date = TEST_END) -> tuple[Frame, np.ndarray, str]:
    """Serie diaria continua hasta `cutoff` (NaN en huecos, sin interpolar) y sha256 del archivo."""
    raw = path.read_bytes()
    obs = {date.fromisoformat(o["date"]): o["value"] for o in json.loads(raw)["observations"]}
    obs = {d: v for d, v in obs.items() if d <= cutoff}
    first = min(obs)
    n = (cutoff - first).days + 1
    days = np.array([np.datetime64(first + timedelta(days=i)) for i in range(n)], dtype="datetime64[D]")
    y = np.full(n, np.nan)
    for d, v in obs.items():
        y[(d - first).days] = v
    doy = np.array([(first + timedelta(days=i)).timetuple().tm_yday for i in range(n)], dtype=float)
    return Frame(y=y, doy=doy), days, hashlib.sha256(raw).hexdigest()


def is_eligible(path: Path) -> bool:
    """≥3 años continuos de serie diaria y 2025 casi completo (el test final necesita observaciones)."""
    try:
        f, days, _ = load_series(path)
    except ValueError:  # sin observaciones hasta el corte
        return False
    ok = np.isfinite(f.y)
    best = run = 0
    for v in ok:
        run = run + 1 if v else 0
        best = max(best, run)
    in_test = ok[days >= np.datetime64(TEST_START)].sum()
    return best >= MIN_RUN_DAYS and in_test >= MIN_TEST_OBS


def _month_starts(first: date, last: date) -> list[date]:
    out, d = [], date(first.year, first.month, 1)
    while d <= last:
        out.append(d)
        d = date(d.year + (d.month == 12), d.month % 12 + 1, 1)
    return out


class _Acc:
    """Acumula pares (predicción, verdad, nivel de origen, crecida, intervalo) por período/modelo/horizonte."""

    def __init__(self) -> None:
        self.rec: dict[tuple, dict[str, list]] = {}

    def add(self, key: tuple, **cols: np.ndarray) -> None:
        d = self.rec.setdefault(key, {k: [] for k in cols})
        for k, v in cols.items():
            d[k].append(v)

    def cat(self, key: tuple) -> dict[str, np.ndarray]:
        return {k: np.concatenate(v) for k, v in self.rec[key].items()}


def _rows(
    valid: np.ndarray, fin: np.ndarray, h: int, origin_lt: int, target_lt: int, origin_ge: int = 0
) -> np.ndarray:
    idx = np.nonzero(valid[:origin_lt])[0]
    idx = idx[idx >= origin_ge]
    return idx[(idx + h < target_lt) & fin[idx + h]]


MIN_CALIBRATION = 30


def conformal_bounds(resid: np.ndarray, lo_q: float = Q_LO, hi_q: float = Q_HI) -> tuple[float, float]:
    """Conformal split con residuos firmados (verdad − pronóstico) y corrección de muestra finita.

    Con n residuos de calibración, el límite superior es el residuo ordenado de rango ceil((n+1)·hi_q) y el
    inferior el de rango floor((n+1)·lo_q); si el rango cae fuera de 1..n no hay garantía y se devuelve NaN.
    El intervalo es pronóstico + [lo, hi]. Cubre ≥ hi_q − lo_q solo si los residuos son intercambiables.
    """
    n = len(resid)
    k_lo, k_hi = math.floor((n + 1) * lo_q + 1e-9), math.ceil((n + 1) * hi_q - 1e-9)
    if n < MIN_CALIBRATION or k_lo < 1 or k_hi > n:
        return float("nan"), float("nan")
    srt = np.sort(resid)
    return float(srt[k_lo - 1]), float(srt[k_hi - 1])


def empirical_bounds(resid: np.ndarray) -> tuple[float, float]:
    """Cuantiles empíricos simples (protocolo S7)."""
    if len(resid) < MIN_CALIBRATION:
        return float("nan"), float("nan")
    return float(np.quantile(resid, Q_LO)), float(np.quantile(resid, Q_HI))


def fit_select(
    f: Frame, valid: np.ndarray, fin: np.ndarray, v0: int, m: int, cls: type, grid: list[dict],
    horizons: list[int] = HORIZONS,
):  # fmt: skip
    """Elige hiperparámetros con el bloque de validación [v0, m) y reajusta con todo el train anterior a m.

    Devuelve (modelo final, params elegidos, residuos de validación por horizonte: verdad − pronóstico).
    """
    best, best_score, best_res = None, np.inf, None
    for params in grid:
        mdl = cls(**params).fit(f, {h: _rows(valid, fin, h, v0, v0) for h in horizons})
        maes, res = [], {}
        for h in horizons:
            vi = _rows(valid, fin, h, m, m, origin_ge=v0)
            err = f.y[vi + h] - mdl.predict(f, vi, h)
            if h in HORIZONS:  # la elección de hiperparámetros se hace a 1–7 d (misma que antes de S34)
                maes.append(np.abs(err).mean())
            res[h] = err
        score = float(np.mean(maes))
        if score < best_score:
            best, best_score, best_res = params, score, res
    assert best is not None and best_res is not None
    final = cls(**best).fit(f, {h: _rows(valid, fin, h, m, m) for h in horizons})
    return final, best, best_res


def run_fold(
    f: Frame, valid: np.ndarray, m: int, e: int, truth_limit: int, model_ids: list[str],
    grids: dict | None = None, interval: str = "empirical", horizons: list[int] = HORIZONS,
) -> tuple[dict, dict, dict]:  # fmt: skip
    """Un fold mensual [m, e). Devuelve (predicciones por (modelo, h), elecciones, omitidos)."""
    fin = np.isfinite(f.y)
    v0 = m - VALIDATION_DAYS
    p90 = float(np.quantile(f.y[:m][fin[:m]], FLOOD_Q))
    origins = np.arange(m, min(e, f.n))
    skipped = {"missing_input": int((~valid[origins]).sum()), "missing_truth": 0, "beyond_period_end": 0}
    ok_origins = origins[valid[origins]]
    preds: dict[tuple[str, int], dict[str, np.ndarray]] = {}
    chosen: dict[str, dict] = {}
    # origen-horizonte con verdad disponible (mismo conjunto para todos los modelos)
    truth_idx: dict[int, np.ndarray] = {}
    for h in horizons:
        beyond = ok_origins + h >= truth_limit
        miss = ~beyond & ~fin[np.minimum(ok_origins + h, f.n - 1)]
        skipped["beyond_period_end"] += int(beyond.sum())
        skipped["missing_truth"] += int(miss.sum())
        truth_idx[h] = ok_origins[~beyond & ~miss]
    grids = grids or GRIDS
    bounds = conformal_bounds if interval == "conformal" else empirical_bounds
    for mid in model_ids:
        cls, grid = grids[mid]
        final, best, best_res = fit_select(f, valid, fin, v0, m, cls, grid, horizons)
        chosen[mid] = best
        for h in horizons:
            ti = truth_idx[h]
            if len(ti) == 0:
                continue
            p = final.predict(f, ti, h)
            r = best_res[h]
            lo, hi = bounds(r)
            preds[(mid, h)] = {
                "pred": p, "truth": f.y[ti + h], "y0": f.y[ti], "flood": f.y[ti] >= p90,
                "lo": p + lo, "hi": p + hi, "origin": ti,
            }  # fmt: skip
    return preds, chosen, skipped


def _metrics(
    period: str, mid: str, h: int, d: dict[str, np.ndarray], mask: np.ndarray, subset: str
) -> dict | None:
    if mask.sum() == 0:
        return None
    err = d["pred"][mask] - d["truth"][mask]
    base = np.abs(d["truth"][mask] - d["y0"][mask]).mean()
    mae = np.abs(err).mean()
    inside = (d["truth"][mask] >= d["lo"][mask]) & (d["truth"][mask] <= d["hi"][mask])
    has_int = np.isfinite(d["lo"][mask]).all()
    return {
        "period": period, "model": mid, "horizon": h, "subset": subset,
        "mae": _r(mae), "rmse": _r(np.sqrt((err**2).mean())), "bias": _r(err.mean()),
        "mase": _r(mae / base) if base > 0 else None, "n": int(mask.sum()),
        "coverage_p10_p90": _r(inside.mean()) if has_int else None,
    }  # fmt: skip


MAX_LAG_CAP = 14  # tope inicial de rezagos de la variante operativa


def continuous_tail(path: Path) -> int:
    """Días continuos finitos al final de la serie publicada (hasta su última observación)."""
    obs = sorted(date.fromisoformat(o["date"]) for o in json.loads(path.read_bytes())["observations"])
    run = 1
    for a, b in zip(reversed(obs[:-1]), reversed(obs[1:]), strict=True):
        if (b - a).days != 1:
            break
        run += 1
    return run


def operational_max_lag(path: Path, cap: int = MAX_LAG_CAP) -> int:
    """L = rezago máximo = días continuos disponibles al final de la serie menos 1 (ventana de origen), con tope."""
    return min(cap, continuous_tail(path) - 1)


OPERATIONAL_MODEL_ORDER = list(build_capped_grids(MAX_LAG_CAP))


def evaluate_station(
    paths: Paths, station_id: str, now: datetime | None = None, model_ids: list[str] | None = None,
    max_lag: int | None = None, collect: dict | None = None,
) -> dict:  # fmt: skip
    """Evaluación S7 (`max_lag=None`: rezagos hasta 28, intervalos empíricos) o variante operativa
    (`max_lag=L`: rezagos ≤ L, variantes en diferencias, intervalos por conformal split)."""
    operational = max_lag is not None
    grids = build_capped_grids(max_lag) if operational else GRIDS
    model_ids = model_ids or (list(grids) if operational else MODEL_ORDER)
    interval = "conformal" if operational else "empirical"
    window = max_lag if operational else MAX_LAG
    horizons = OPERATIONAL_HORIZONS if operational else HORIZONS
    spath = paths.published / "series" / f"{station_id}.json"
    f, days, sha = load_series(spath)
    first = days[0].astype(date)
    valid = f.valid_input(window)
    fin = np.isfinite(f.y)
    idx_of = lambda d: (d - first).days  # noqa: E731
    test_i = idx_of(TEST_START)
    # primer fold: el primer mes con ≥ MIN_TRAIN_DAYS días observados antes
    starts = _month_starts(first, TEST_END)
    bt_first = next(s for s in starts if fin[: idx_of(s)].sum() >= MIN_TRAIN_DAYS)
    acc, sel, skipped = _Acc(), {}, Counter()
    for s in starts:
        if s < bt_first:
            continue
        period = "test" if s >= TEST_START else "backtest"
        m = idx_of(s)
        e = idx_of(date(s.year + (s.month == 12), s.month % 12 + 1, 1))
        limit = f.n if period == "test" else test_i
        preds, chosen, sk = run_fold(f, valid, m, e, limit, model_ids, grids, interval, horizons)
        for (mid, h), d in preds.items():
            acc.add((period, mid, h), **d)
        for mid, params in chosen.items():
            sel.setdefault(mid, {}).setdefault(period, Counter())[json.dumps(params, sort_keys=True)] += 1
        for reason, c in sk.items():
            skipped[(period, reason)] += c
    metrics = []
    for period in ("backtest", "test"):
        for mid in model_ids:
            for h in horizons:
                if (period, mid, h) not in acc.rec:
                    continue
                d = acc.cat((period, mid, h))
                if collect is not None:  # S34: pares origen–verdad para comparar con los modelos con vecinas
                    collect[(period, mid, h)] = {**d, "day": days[d["origin"]]}
                for subset, mask in (
                    ("all", np.ones(len(d["pred"]), bool)), ("crecida", d["flood"]), ("normal", ~d["flood"]),
                ):  # fmt: skip
                    row = _metrics(period, mid, h, d, mask, subset)
                    if row:
                        metrics.append(row)
    st = read_json(paths.published / "stations.json") or {"stations": []}
    name = next((s["name"] for s in st["stations"] if s["id"] == station_id), station_id)
    models = [
        {
            "id": mid,
            "params": {
                "candidates": grids[mid][1],
                "selected_folds": {p: dict(sorted(c.items())) for p, c in sel.get(mid, {}).items()},
            },
        }
        for mid in model_ids
    ]
    reasons = ("missing_input", "missing_truth", "beyond_period_end")
    skipped_out = [
        {"period": p, "reason": r, "unit": "origin" if r == "missing_input" else "origin_horizon",
         "count": skipped[(p, r)]}
        for p in ("backtest", "test") for r in reasons
    ]  # fmt: skip
    out = {
        "station_id": station_id,
        "generated_at": iso(now or datetime.now(UTC)),
        "code_version": __version__,
        "data_sha256": sha,
        "protocol": {
            "horizons_days": horizons,
            "origin_scheme": (
                "Rolling-origin: reentrenamiento el primer día de cada mes con train expandible (solo filas cuyo "
                "objetivo cae antes de ese día); se evalúa desde cada origen diario del mes."
            ),
            "backtest_period": {
                "start": bt_first.isoformat(),
                "end": (TEST_START - timedelta(days=1)).isoformat(),
            },
            "min_train_days": MIN_TRAIN_DAYS,
            "validation_days": VALIDATION_DAYS,
            "interval": {
                "lower_quantile": Q_LO,
                "upper_quantile": Q_HI,
                "nominal_coverage": Q_HI - Q_LO,
                "residual_source": "residuos fuera de muestra del bloque de validación (últimos 180 días del train del fold), por horizonte",
                **(
                    {"method": "conformal split con residuos firmados y corrección de muestra finita"}
                    if operational
                    else {}
                ),
            },  # fmt: skip
            "flood_threshold": {
                "quantile": FLOOD_Q,
                "computed_on": "observaciones del train del fold",
                "applied_to": "nivel en el día de origen",
            },  # fmt: skip
            "skill_reference": "MASE = MAE del modelo / MAE de la persistencia, mismas filas y horizonte",
            "bias_sign": "pronóstico − observado (positivo = sobreestima)",
            "seed": SEED,
            "libraries": {
                "python": platform.python_version(),
                "numpy": np.__version__,
                "scikit-learn": sklearn.__version__,
            },
            "data_cutoff": TEST_END.isoformat(),
            **({"max_lag": max_lag} if operational else {}),
            "notes": [
                f"Los huecos no se interpolan: un origen con algún día faltante en los {window} días previos se omite, y también cada par origen–horizonte sin observación real.",
                "Los datos posteriores a 2025-12-31 se descartan (hueco 2026-01 a 2026-12-05 y ventana reciente).",
                "Ridge, AR y HistGradientBoosting predicen el incremento respecto del nivel actual; el AR es recursivo.",
                "Los orígenes del backtest solo usan verdades anteriores a 2025.",
                *(
                    [
                        f"Variante operativa: ningún modelo usa rezagos ni ventanas mayores que {max_lag} días. "
                        "Las variantes *_diff predicen y[t+h] − y[t] solo con diferencias (sin nivel absoluto ni estacionalidad).",
                        "Intervalos por conformal split: residuos firmados del bloque de validación de cada fold con corrección de muestra finita.",
                    ]
                    if operational
                    else []
                ),
            ],
        },
        "models": models,
        "metrics": metrics,
        "test_period": {"start": TEST_START.isoformat(), "end": TEST_END.isoformat()},
        "skipped_origins": skipped_out,
        "conclusion_text": build_conclusion(metrics, name, horizons, "2025", max_lag),
    }
    return out


def run_baselines(paths: Paths, only: str | None = None) -> list[tuple[str, dict]]:
    sdir = paths.published / "series"
    out = []
    for p in sorted(sdir.glob("*.json")):
        if only and p.stem != only:
            continue
        if not is_eligible(p):
            continue
        res = evaluate_station(paths, p.stem)
        write_validated(paths.published / "evaluation" / f"{p.stem}.json", "evaluation", res)
        out.append((p.stem, res))
    return out


def run_operational_eval(
    paths: Paths, only: str | None = None, cap: int = MAX_LAG_CAP
) -> list[tuple[str, dict]]:
    """Evaluación ampliada de la variante operativa → evaluation/{id}.operational.json."""
    from .exog import eligible_stations  # S34: también las que tienen test 2025 aunque su serie tenga huecos

    extra = set(eligible_stations(paths))
    out = []
    for p in sorted((paths.published / "series").glob("*.json")):
        if only and p.stem != only:
            continue
        if not (is_eligible(p) or p.stem in extra):
            continue
        try:
            lag = operational_max_lag(p, cap)
            if lag < MIN_CAPPED_LAG:
                continue
            res = evaluate_station(paths, p.stem, max_lag=lag)
        except ValueError:
            continue
        write_validated(paths.published / "evaluation" / f"{p.stem}.operational.json", "evaluation", res)
        out.append((p.stem, res))
    return out
