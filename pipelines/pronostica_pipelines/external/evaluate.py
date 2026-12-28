"""¿Alguna fuente externa mejora el pronóstico? Backtest independiente (no toca el modelo publicado).

Objetivo: cambio del nivel de Asunción (serie reconstruida) a 30, 60, 90 y 110 días. Regresión ridge con las mismas
ideas del proyecto: entrenamiento solo con objetivos anteriores al año evaluado y filas de la misma época del año
(±45 días). Se compara «base» contra «base + variable nueva» sobre los mismos orígenes (nov–ene).
Selección 2010–2017, confirmación 2018+. Se acepta solo si gana ≥ 2 % en selección y no empeora en confirmación.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import date, datetime, timedelta

import numpy as np

from ..io import read_json, write_validated
from ..outlook.reconstruct import build
from ..paths import Paths
from .common import NOTICE, out_dir

HORIZONS = (30, 60, 90, 110)
SELECTION, CONFIRMATION = (2010, 2017), (2018, 2100)
MIN_GAIN = 0.02
ALPHA = 10.0
WINDOW_DAYS = 45
QS = np.array((0.1, 0.5, 0.9))
TEST_MONTHS = (11, 12, 1)
STRIDE = 3

Feature = Callable[[date], tuple[float, ...] | None]  # valores conocidos en el día de origen (None = sin dato)


def _doy_distance(a: np.ndarray, b: int) -> np.ndarray:
    d = np.abs(a - b)
    return np.minimum(d, 365 - d)


def _ridge(xtr: np.ndarray, ytr: np.ndarray, xte: np.ndarray) -> np.ndarray:
    """p10/p50/p90 del cambio: media ridge + cuantiles del residuo de entrenamiento."""
    mu, sd = xtr.mean(0), xtr.std(0) + 1e-9
    a, b = (xtr - mu) / sd, (xte - mu) / sd
    ym = ytr.mean()
    w = np.linalg.solve(a.T @ a + ALPHA * np.eye(a.shape[1]), a.T @ (ytr - ym))
    res = ytr - ym - a @ w
    return (ym + b @ w)[:, None] + np.quantile(res, QS)[None, :]


def _pinball(y: np.ndarray, q: np.ndarray) -> float:
    e = y[:, None] - q
    return float(np.mean(np.maximum(QS * e, (QS - 1) * e)))


class Series:
    """Ejes diarios comunes: nivel de Asunción y, para la base «aguas arriba», Ladário y Porto Murtinho."""

    def __init__(self, first: date, x: np.ndarray, lad: np.ndarray, pm: np.ndarray):
        self.first, self.x, self.lad, self.pm = first, x, lad, pm
        self.days = [first + timedelta(days=i) for i in range(len(x))]
        self.year = np.array([d.year for d in self.days])
        self.month = np.array([d.month for d in self.days])
        self.doy = np.array([d.timetuple().tm_yday for d in self.days])

    def base(self, idx: np.ndarray, kind: str) -> np.ndarray:
        def diff(a: np.ndarray, k: int) -> np.ndarray:
            return np.where(idx >= k, a[idx] - a[np.maximum(idx - k, 0)], np.nan)

        cols = [self.x[idx], diff(self.x, 7), diff(self.x, 30), diff(self.x, 90)]
        if kind == "up":
            cols += [self.lad[idx], diff(self.lad, 30), diff(self.lad, 90), self.pm[idx], diff(self.pm, 10), diff(self.pm, 30)]
        return np.column_stack(cols)


def load_series(paths: Paths, now: datetime) -> Series:
    from ..outlook.data import LADARIO, PORTO_MURTINHO, _upstream

    rec = build(paths, now)
    if rec is None:
        raise RuntimeError("sin serie reconstruida de Asunción")
    n = len(rec.value)
    return Series(rec.first, rec.value, _upstream(paths, LADARIO, rec.first, n), _upstream(paths, PORTO_MURTINHO, rec.first, n))


def feature_matrix(s: Series, feature: Feature) -> np.ndarray:
    values = [feature(d) if i % STRIDE == 0 else None for i, d in enumerate(s.days)]
    width = next((len(v) for v in values if v is not None), 1)
    return np.array([v if v is not None else (np.nan,) * width for v in values], dtype=float)


def predictions(s: Series, extra: np.ndarray, base: str, h: int, train_from: int = 1950) -> dict[str, np.ndarray]:
    """Orígenes de nov–ene 2010+ comunes a la base y a la candidata: {year, y, base (n,3), cand (n,3)}."""
    n = len(s.x)
    grid = np.arange(100, n - h, 1)
    grid = grid[grid % STRIDE == 0]
    xb = s.base(grid, base)
    xc = np.column_stack([xb, extra[grid]])
    y = s.x[grid + h] - s.x[grid]
    ok = np.isfinite(xc).all(1) & np.isfinite(y)
    target_year = s.year[grid + h]
    out: dict[str, list] = {"year": [], "y": [], "base": [], "cand": []}
    for year in range(SELECTION[0], int(s.year[-1]) + 1):
        for month in TEST_MONTHS:
            te = ok & (s.year[grid] == year) & (s.month[grid] == month)
            if not te.any():
                continue
            center = date(2001, month, 15).timetuple().tm_yday
            start = date(year if month > 6 else year - 1, 10, 1)  # nada de la temporada evaluada en el entrenamiento
            tr = ok & (grid + h < (start - s.first).days) & (target_year >= train_from) & (_doy_distance(s.doy[grid], center) <= WINDOW_DAYS)
            if tr.sum() < 150:
                continue
            out["year"] += list(s.year[grid][te])
            out["y"] += list(y[te])
            out["base"] += list(_ridge(xb[tr], y[tr], xb[te]))
            out["cand"] += list(_ridge(xc[tr], y[tr], xc[te]))
    return {k: np.array(v) for k, v in out.items()}


def score(p: dict[str, np.ndarray]) -> dict:
    out = {}
    for name, (a, b) in (("seleccion", SELECTION), ("confirmacion", CONFIRMATION)):
        m = (p["year"] >= a) & (p["year"] <= b) if len(p["year"]) else np.zeros(0, bool)
        if m.sum() < 20:
            out[name] = None
            continue
        y = p["y"][m]
        pb, pc = _pinball(y, p["base"][m]), _pinball(y, p["cand"][m])
        out[name] = {
            "n": int(m.sum()), "years": int(len(set(p["year"][m].tolist()))),
            "mae_base_m": round(float(np.mean(np.abs(y - p["base"][m, 1]))), 3),
            "mae_cand_m": round(float(np.mean(np.abs(y - p["cand"][m, 1]))), 3),
            "gain_pct": round(100 * (1 - pc / pb), 1) if pb else 0.0,
        }  # fmt: skip
    return out


def accepted(scores: dict) -> bool | None:
    s, c = scores.get("seleccion"), scores.get("confirmacion")
    if s is None or c is None:
        return None
    return s["gain_pct"] >= MIN_GAIN * 100 and c["gain_pct"] >= 0


def evaluate_feature(s: Series, feature: Feature) -> list[dict]:
    extra = feature_matrix(s, feature)
    rows = []
    for base in ("loc", "up"):
        for h in HORIZONS:
            sc = score(predictions(s, extra, base, h))
            rows.append({"base": base, "horizon_days": h, "accepted": accepted(sc), **sc})
    return rows


def verdict(rows: list[dict]) -> dict:
    """Decide contra la base fuerte («up»): {status: mejora|no_mejora|sin_datos, horizons: […], text}."""
    up = [r for r in rows if r["base"] == "up" and r["accepted"] is not None]
    if not up:
        return {"status": "sin_datos", "horizons": [], "text": "No hay años suficientes para probarlo con honestidad."}
    good = [r["horizon_days"] for r in up if r["accepted"]]
    detail = "; ".join(f"{r['horizon_days']} d: {r['seleccion']['gain_pct']:+.1f} % / {r['confirmacion']['gain_pct']:+.1f} %" for r in up)
    if good:
        text = f"Mejora en las pruebas a {', '.join(map(str, good))} días (queda como candidata, no está en el pronóstico). "
        return {"status": "mejora", "horizons": good, "text": text + f"Ganancia selección / confirmación: {detail}."}
    return {"status": "no_mejora", "horizons": [], "text": f"No mejora el pronóstico. Ganancia selección / confirmación: {detail}."}


# --- variables candidatas -------------------------------------------------------------------------------------------


def month_back(d: date, k: int) -> str:
    y, m = divmod(d.year * 12 + d.month - 1 - k, 12)
    return f"{y}-{m + 1:02d}"


def era5_feature(rows: list[list], columns: tuple[str, ...]) -> Feature:
    """Anomalías contra el mismo mes 1981–2010 del último mes completo disponible (latencia ≈ 8 días).
    `sm` humedad 0–100 cm, `ro3` escurrimiento 3 meses, `tp6` lluvia 6 meses."""
    idx = {"sm": (1, 1), "ro3": (2, 3), "tp6": (3, 6)}
    table = {r[0]: r for r in rows}
    clim: dict[tuple[int, str], float] = {}
    for i in (1, 2, 3):
        for m in range(1, 13):
            vals = [r[i] for r in rows if int(r[0][5:]) == m and "1981" <= r[0][:4] <= "2010"]
            clim[(i, f"{m:02d}")] = float(np.mean(vals)) if vals else float("nan")

    def f(d: date) -> tuple[float, ...] | None:
        lag = 1 if d.day >= 8 else 2
        out = []
        for c in columns:
            col, span = idx[c]
            keys = [month_back(d, lag + k) for k in range(span)]
            if not all(k in table for k in keys):
                return None
            out.append(sum(table[k][col] - clim[(col, k[5:])] for k in keys))
        return tuple(out)

    return f


def seas5_feature(rows: list[list]) -> Feature:
    """Anomalía de lluvia prevista (plazos 1–3) del último inicio publicado (día 6 de cada mes)."""
    table = {r[0]: r[1] for r in rows}

    def f(d: date) -> tuple[float, ...] | None:
        v = table.get(month_back(d, 0 if d.day >= 6 else 1))
        return None if v is None else (v,)

    return f


def glofas_feature(runs: dict[date, list[tuple[int, float]]], h: int) -> Feature:
    """ln(caudal previsto para origen+h / caudal previsto para el primer día) del último inicio (día 6 en adelante)."""

    def f(d: date) -> tuple[float, ...] | None:
        init = date(d.year, d.month, 1)
        if d.day < 6:
            init = date.fromisoformat(month_back(d, 1) + "-01")
        leads = runs.get(init)
        if not leads:
            return None
        x, y = np.array(leads).T
        want = (d - init).days + h
        if want > x.max() or y.min() <= 0:
            return None
        return (float(np.log(np.interp(want, x, y) / y[0])),)

    return f


def evaluate_glofas(s: Series, runs: dict[date, list[tuple[int, float]]]) -> tuple[list[dict], list[dict]]:
    """Ridge con la señal GloFAS por plazo, más la correlación simple cambio previsto ↔ cambio observado."""
    rows, corr = [], []
    for h in HORIZONS:
        extra = feature_matrix(s, glofas_feature(runs, h))
        for base in ("loc", "up"):
            sc = score(predictions(s, extra, base, h, train_from=1981))
            rows.append({"base": base, "horizon_days": h, "accepted": accepted(sc), **sc})
        pairs = []
        for init in runs:
            i = (init - s.first).days + 5
            v = glofas_feature(runs, h)(init + timedelta(days=5))
            if v and 0 <= i < len(s.x) - h and np.isfinite(s.x[i]) and np.isfinite(s.x[i + h]):
                pairs.append((v[0], s.x[i + h] - s.x[i]))
        if len(pairs) >= 60:
            a, b = np.array(pairs).T
            corr.append({"horizon_days": h, "n": len(pairs), "pearson_r": round(float(np.corrcoef(a, b)[0, 1]), 3)})
    return rows, corr


def ana_feature(s: Series, doc: dict) -> Feature:
    """Nivel de la regla ANA y su cambio en 30 días, con 5 días de latencia."""
    obs = {o[0]: o[1] for o in doc["observations"]}

    def recent(day: date) -> float | None:
        for k in range(6):
            v = obs.get((day - timedelta(days=k)).isoformat())
            if v is not None:
                return v
        return None

    def f(d: date) -> tuple[float, ...] | None:
        now, before = recent(d - timedelta(days=5)), recent(d - timedelta(days=35))
        return None if now is None or before is None else (now, now - before)

    return f


def run(paths: Paths, now: datetime, glofas_runs: dict | None = None) -> dict:
    """Evalúa todo lo que ya esté publicado y escribe `external/evaluation.json` (conserva lo que no se recalcula)."""
    s = load_series(paths, now)
    path = out_dir(paths) / "evaluation.json"
    tests = {t["id"]: t for t in (read_json(path) or {}).get("tests", [])}

    def add(tid: str, source: str, label: str, rows: list[dict], **extra) -> None:
        tests[tid] = {"id": tid, "source_id": source, "feature": label, "rows": rows, "verdict": verdict(rows), **extra}

    era = read_json(out_dir(paths) / "era5land.json")
    if era:
        for tid, cols, label in (("era5-sm", ("sm",), "humedad del suelo"), ("era5-ro3", ("ro3",), "escurrimiento 3 meses"),
                                 ("era5-tp6", ("tp6",), "lluvia 6 meses")):  # fmt: skip
            add(tid, "era5-land", label, evaluate_feature(s, era5_feature(era["rows"], cols)))
    seas = read_json(out_dir(paths) / "seas5.json")
    if seas:
        add("seas5-precip", "seas5", "lluvia prevista 1–3 meses", evaluate_feature(s, seas5_feature(seas["rows"])))
    if glofas_runs:
        rows, corr = evaluate_glofas(s, glofas_runs)
        add("glofas-seasonal", "glofas-seasonal", "cambio de caudal previsto", rows, correlations=corr)
    for f in sorted((out_dir(paths) / "ana").glob("*.json")):
        doc = read_json(f)
        add(f"ana-{doc['source_station_code']}", "ana-pantanal", f"regla ANA {doc['name']}", evaluate_feature(s, ana_feature(s, doc)))
    out = {
        "kind": "evaluacion", "target": "cambio del nivel de Asunción (serie reconstruida)",
        "selection_years": list(SELECTION), "confirmation_from": CONFIRMATION[0], "min_gain_pct": MIN_GAIN * 100,
        "tests": [tests[k] for k in sorted(tests)],
        "limitations": [
            "Pocos años independientes: una mejora chica puede ser casualidad, más cuando se prueban muchas variables.",
            "Las reanálisis y hindcasts se calculan hoy con datos que en su momento llegaban más tarde o no existían.",
            NOTICE,
        ],
    }  # fmt: skip
    write_validated(path, "external-evaluation", out, compact=True)
    return out
