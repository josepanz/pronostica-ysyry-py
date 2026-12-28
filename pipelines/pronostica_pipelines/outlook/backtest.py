"""Backtest rolling-origin de la perspectiva estacional (origen en octubre–marzo, h hasta 110 días).

Bloques de 5 años: el entrenamiento de cada bloque usa solo filas cuyo objetivo cae antes del inicio del bloque.
Selección por horizonte con orígenes de nov–ene 2010–2017 (comunes a todos los modelos); 2018+ confirma.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

import numpy as np

from .models import (
    BASELINES,
    CANDIDATES,
    CHALLENGERS,
    GRID_H,
    MODELS,
    QS,
    SEASON_MONTHS,
    Data,
    predict_models,
)

FIRST_TEST_YEAR = 1945
BLOCK_YEARS = 5
TEST_STRIDE, TRAIN_STRIDE = 3, 2
MIN_GAIN = 0.02  # un candidato debe mejorar ≥ 2 % la pérdida de la mejor línea base
REPORT_H = (7, 14, 30, 60, 90, 100)


def pinball(y: np.ndarray, q: np.ndarray) -> np.ndarray:
    """Pérdida pinball media sobre p10/p50/p90 (≈ 2·CRPS aproximado por 3 cuantiles), en metros."""
    loss = 0.0
    for k, tau in enumerate(QS):
        e = y - q[:, k]
        loss = loss + np.maximum(tau * e, (tau - 1) * e)
    return loss / len(QS)


def run_backtest(d: Data, horizons: tuple[int, ...] = GRID_H, first_test_year: int = FIRST_TEST_YEAR,
                 last_year: int | None = None, models: tuple[str, ...] = MODELS) -> dict:
    doy, year, month = d.doy(), d.year(), d.month()
    last_year = last_year or int(year[-1])
    rows: dict[tuple[str, int], list] = {}
    idx_all = np.arange(d.n)
    in_season = np.isin(month, SEASON_MONTHS)
    for y0 in range(first_test_year, last_year + 1, BLOCK_YEARS):
        y1 = min(y0 + BLOCK_YEARS - 1, last_year)
        start = (date(y0, 1, 1) - d.first).days
        test_all = idx_all[(year >= y0) & (year <= y1) & in_season & (idx_all >= 100) & (idx_all % TEST_STRIDE == 0)]
        train_all = idx_all[(idx_all >= 100) & (idx_all % TRAIN_STRIDE == 0) & np.isfinite(d.x)]
        for h in horizons:
            tgt = test_all + h
            tests = test_all[(tgt < d.n)]
            tests = tests[np.isfinite(d.x[tests]) & np.isfinite(d.x[tests + h])]
            train = train_all[train_all + h < start]
            if len(tests) == 0 or len(train) < 2000:
                continue
            for m in SEASON_MONTHS:
                te = tests[month[tests] == m]
                if len(te) == 0:
                    continue
                preds = predict_models(d, train, te, h, m, models, doy=doy, year=year)
                for name, q in preds.items():
                    ok = np.isfinite(q).all(axis=1)
                    for k in np.nonzero(ok)[0]:
                        rows.setdefault((name, h), []).append((te[k], d.x[te[k] + h], q[k, 0], q[k, 1], q[k, 2]))
    return {k: np.array(v) for k, v in rows.items()}


PERIODS = {  # (desde, hasta) año de origen
    "larga": (1945, 2009),  # sin GloFAS (el reanálisis empieza en 1997)
    "seleccion": (2010, 2017),
    "confirmacion": (2018, 2026),
}
SUBSETS = {"nov_ene": (11, 12, 1), "dic": (12,), "oct_mar": (10, 11, 12, 1, 2, 3)}
CAL_FROM_YEAR = 1990  # el margen de calibración se estima con el régimen reciente
COVER_TARGET = 0.80
MIN_COVERAGE = 0.70  # por debajo, en `confirmacion`, el plazo es «menos confiable» (y si es el primero, no se publica nada)


def _common_origins(res: dict, h: int, names: tuple[str, ...]) -> set[int]:
    sets = [set(res[(m, h)][:, 0].astype(int)) for m in names if (m, h) in res]
    return set.intersection(*sets) if sets else set()


def conformal_margin(arr: np.ndarray, d: Data, from_year: int = CAL_FROM_YEAR, until_year: int = 9999) -> float | None:
    """Margen CQR (m) para llevar la cobertura p10–p90 a 80 %: cuantil de max(q10 − y, y − q90) en nov–ene."""
    year, month = d.year(), d.month()
    o = arr[:, 0].astype(int)
    m = np.isin(month[o], SUBSETS["nov_ene"]) & (year[o] >= from_year) & (year[o] <= until_year)
    if m.sum() < 60:
        return None
    sc = np.maximum(arr[m, 2] - arr[m, 1], arr[m, 1] - arr[m, 4])
    n = len(sc)
    k = min(int(np.ceil((n + 1) * COVER_TARGET)), n)
    return float(np.sort(sc)[k - 1])


def holdout_margin(arr: np.ndarray, d: Data) -> float | None:
    """Margen CQR que NO mira el periodo de confirmación (orígenes 2010–2017; si no alcanzan, 1990–2017).

    Es el que se prueba en `confirmacion` y el mismo que se publica: la banda publicada es la banda evaluada.
    """
    delta = conformal_margin(arr, d, 2010, 2017)
    return delta if delta is not None else conformal_margin(arr, d, 1990, 2017)


def holdout_coverage(summary: dict, h: int, model: str) -> float | None:
    """Fracción de observaciones de `confirmacion` (nov–ene, 2018+) dentro de la banda calibrada sin ese periodo."""
    m = summary.get(("nov_ene", "confirmacion", h), {}).get(model)
    return None if m is None else m["coverage_cal"]


def reliable(coverage: float | None) -> bool:
    return coverage is not None and coverage >= MIN_COVERAGE


@dataclass(frozen=True)
class HorizonCheck:
    """Un plazo evaluado con el modelo que REALMENTE se usa hoy."""

    horizon: int
    coverage: float | None  # cobertura p10–p90 en `confirmacion`
    beats_reference: bool  # el modelo es un candidato que le gana a la mejor línea base


def horizon_plan(checks: list[HorizonCheck]) -> tuple[int | None, str | None]:
    """(horizonte máximo publicable en días, motivo de retención).

    Se retiene si el primer plazo no es confiable, o si ningún plazo es a la vez confiable y mejor que la referencia.
    Si no, se publica hasta el ÚLTIMO plazo que cumple ambas; los intermedios que no cumplen la cobertura se marcan.
    """
    if not checks or not reliable(checks[0].coverage):
        return None, "coverage"
    good = [c.horizon for c in checks if reliable(c.coverage) and c.beats_reference]
    return (max(good), None) if good else (None, "reference")


def low_confidence_days(checks: list[HorizonCheck], hmax: int) -> dict[int, float]:
    """{día h: cobertura} de los días publicados que dependen de un plazo poco confiable.

    Un día entre dos plazos de la grilla se interpola entre ambos: basta que uno falle para marcarlo (se informa la peor).
    """
    pts = sorted((c.horizon, c.coverage) for c in checks if c.horizon <= hmax and c.coverage is not None)
    out: dict[int, float] = {}
    for h in range(1, hmax + 1):
        below = max((p for p in pts if p[0] <= h), default=None)
        above = min((p for p in pts if p[0] >= h), default=None)
        bad = [p[1] for p in (below, above) if p is not None and not reliable(p[1])]
        if bad:
            out[h] = min(bad)
    return out


def apply_margin(q: np.ndarray, delta: float | None) -> np.ndarray:
    if delta is None:
        return q
    out = q.copy()
    out[:, 0] -= delta
    out[:, 2] += delta
    return out


def summarize(res: dict, d: Data, horizons: tuple[int, ...]) -> dict:
    """Métricas por (subset, periodo, h, modelo) sobre orígenes comunes a los modelos del periodo.

    Para `larga`, los modelos sin GloFAS; para `seleccion`/`confirmacion`, todos. Cada métrica va sin calibrar y
    con el margen CQR (`pinball_cal`, `coverage_cal`): en `confirmacion` el margen sale de orígenes ≤ 2017 (holdout).
    """
    year, month = d.year(), d.month()
    out: dict = {}
    main = tuple(m for m in MODELS if m not in CHALLENGERS)  # los retadores no achican los orígenes comunes
    no_gf = tuple(m for m in main if m != "ridge_glofas")
    for h in horizons:
        for pname, (ya, yb) in PERIODS.items():
            names = no_gf if pname == "larga" else main
            common = _common_origins(res, h, names)
            if not common:
                continue
            for sname, ms in SUBSETS.items():
                for name in names:
                    if (name, h) not in res:
                        continue
                    arr = res[(name, h)]
                    o = arr[:, 0].astype(int)
                    m = np.isin(o, list(common)) & np.isin(month[o], ms) & (year[o] >= ya) & (year[o] <= yb)
                    if m.sum() < 20:
                        continue
                    delta = conformal_margin(arr, d, 1945, 2009) if pname == "larga" else holdout_margin(arr, d)
                    out.setdefault((sname, pname, h), {})[name] = _metrics(arr[m], delta)
    return out


def _metrics(rows: np.ndarray, delta: float | None) -> dict:
    y, q = rows[:, 1], rows[:, 2:5]
    qc = apply_margin(q, delta)
    return {
        "n": int(len(y)), "mae": float(np.mean(np.abs(y - q[:, 1]))),
        "pinball": float(np.mean(pinball(y, q))), "coverage": float(np.mean((y >= q[:, 0]) & (y <= q[:, 2]))),
        "width": float(np.mean(q[:, 2] - q[:, 0])),
        "pinball_cal": float(np.mean(pinball(y, qc))), "coverage_cal": float(np.mean((y >= qc[:, 0]) & (y <= qc[:, 2]))),
        "width_cal": float(np.mean(qc[:, 2] - qc[:, 0])),
    }  # fmt: skip


def challenge(res: dict, d: Data, summary: dict, sel: dict[int, dict]) -> dict[int, dict]:
    """S34: un retador con vecinas reemplaza lo elegido en un plazo solo si, sobre los MISMOS orígenes nov–ene, su
    pérdida es ≥ 2 % menor en `seleccion` y en `confirmacion` sin perder cobertura. Agrega sus métricas a `summary`."""
    year, month = d.year(), d.month()
    for h, choice in sel.items():
        current = choice["model"]
        best: tuple[float, str, dict] | None = None
        for name in CHALLENGERS:
            if (name, h) not in res or (current, h) not in res:
                continue
            common = _common_origins(res, h, (name, current))
            tables = {}
            for pname in ("seleccion", "confirmacion"):
                ya, yb = PERIODS[pname]
                pair = {}
                for m in (name, current):
                    arr = res[(m, h)]
                    o = arr[:, 0].astype(int)
                    k = np.isin(o, list(common)) & np.isin(month[o], SUBSETS["nov_ene"]) & (year[o] >= ya) & (year[o] <= yb)
                    if k.sum() >= 20:
                        pair[m] = _metrics(arr[k], holdout_margin(arr, d))
                if len(pair) == 2:
                    tables[pname] = pair
            if len(tables) != 2:
                continue
            wins = all(t[name]["pinball"] <= (1 - MIN_GAIN) * t[current]["pinball"] for t in tables.values())
            conf = tables["confirmacion"]
            if wins and conf[name]["coverage_cal"] >= min(MIN_COVERAGE, conf[current]["coverage_cal"]):
                score = tables["seleccion"][name]["pinball"]
                if best is None or score < best[0]:
                    best = (score, name, tables)
        if best:
            _, name, tables = best
            for pname, t in tables.items():
                summary.setdefault(("nov_ene", pname, h), {})[name] = t[name]
            choice["model"] = name
            choice["reason"] = f"supera a {current} (≥ 2 %) en selección y en confirmación (retador con vecinas)"
    return sel


def select(summary: dict, horizons: tuple[int, ...]) -> dict[int, dict]:
    """Modelo por horizonte (nov–ene): la mejor línea base, salvo que un candidato la supere ≥ 2 % en `seleccion`
    y no la empeore en `confirmacion` (orígenes comunes a todos los modelos)."""
    sel: dict[int, dict] = {}
    for h in horizons:
        s = summary.get(("nov_ene", "seleccion", h))
        c = summary.get(("nov_ene", "confirmacion", h))
        if not s:
            continue
        best_base = min((m for m in BASELINES if m in s), key=lambda m: s[m]["pinball"])
        chosen, reason = best_base, "ningún candidato supera a la línea base en la selección"
        cands = [m for m in CANDIDATES if m in s and s[m]["pinball"] <= (1 - MIN_GAIN) * s[best_base]["pinball"]]
        if c:
            cands = [m for m in cands if m in c and best_base in c and c[m]["pinball"] <= c[best_base]["pinball"]]
        if cands:
            chosen = min(cands, key=lambda m: s[m]["pinball"])
            reason = f"supera a {best_base} en selección (≥ 2 %) y no empeora en confirmación"
        sel[h] = {"model": chosen, "best_baseline": best_base, "reason": reason}
    return sel
