"""Pronóstico corto (1–14 d) con lo que pasa río arriba y río abajo (S34).

Candidatos = (grupo de predictores, forma de modelo). Cada grupo suma, al nivel propio, los niveles y variaciones de
estaciones vecinas (DMH), de ANA/INA y el caudal GloFAS, con el rezago físico medido por correlación cruzada SOLO
antes del backtest. Los grupos «largos» entrenan además con la historia desde 1975 (observado DMH y, antes de 2021, la
reconstrucción por regresión ajustada con datos anteriores al backtest), que sí incluye crecidas grandes.

La evaluación usa el mismo walk-forward mensual, el mismo backtest y el mismo test 2025 que la variante operativa, y
siempre contra verdades OBSERVADAS por la DMH. Un candidato se adopta en un plazo solo si gana al modelo actual en
backtest Y en test sin empeorar la cobertura (ver `passes`).
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta

import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor

from .. import __version__
from ..io import iso, read_json, write_validated
from ..paths import Paths
from .evaluate import (
    MIN_TEST_OBS,
    OPERATIONAL_HORIZONS,
    TEST_END,
    TEST_START,
    VALIDATION_DAYS,
    _month_starts,
    conformal_bounds,
    evaluate_station,
    operational_max_lag,
)
from .models import SEED

HORIZONS = OPERATIONAL_HORIZONS
BACKTEST_START = date(2022, 9, 1)  # mismo backtest que la variante operativa
HISTORY_START = date(1975, 1, 1)  # incluye las crecidas de 1979, 1983 y 1992
OWN_LAGS = (1, 2, 3, 7, 14)
MAX_TRAVEL = 30  # días: tope del rezago físico buscado
FFILL_MAX = 3  # huecos ≤ 3 d se rellenan con el ÚLTIMO dato (causal: nunca con el siguiente)
MASE_LIMIT = 0.95
COVERAGE_TARGET, COVERAGE_TOL = 0.80, 0.05
MIN_COVERAGE_OF_REFERENCE = 0.75  # un candidato debe poder pronosticar ≥ 75 % de los pares del modelo actual
MIN_SOURCE_DAYS = 274  # días con dato en el test para poder medir una fuente (≈ 75 % del año)
MIN_GAIN = 0.02  # ganar = MAE ≥ 2 % menor (mismo umbral que la perspectiva a meses): menos que eso es ruido
ALPHAS = (1.0, 10.0, 100.0)
MODELS = ("ridge", "ridge_diff", "hgb_diff")
RAIN_AREA = "cuenca-aportante"
RAIN_WINDOWS = (3, 7, 15, 30)
RAIN_DELAY = 6  # días: el preliminar CHIRPS llega con hasta ~una semana de atraso
RECENT_FROM = date(2026, 12, 1)  # verificación informativa en la crecida actual (no elige nada)

# Río Paraguay, de aguas arriba a aguas abajo (DMH con serie de varios años).
RIVER_ORDER = (
    "dmh-2000086033",  # Bahía Negra
    "dmh-2000086010",  # Fuerte Olimpo
    "dmh-2000086088",  # Vallemí
    "dmh-2000086134",  # Concepción
    "dmh-2000086183",  # Rosario
    "dmh-2000086218",  # Asunción
    "dmh-2000086211",  # Villeta
    "dmh-2000086254",  # Alberdi
    "dmh-2000086255",  # Pilar
)
ASUNCION_ID = "dmh-2000086218"


@dataclass(frozen=True)
class Source:
    id: str
    name: str  # nombre para mostrar
    kind: str  # 'dmh' | 'upstream' | 'glofas' | 'lluvia' | 'auto'
    delay: int = 0  # días que tarda en estar disponible


UPSTREAM = {
    "ana-66825000": Source("ana-66825000", "Ladário (Brasil)", "upstream", 1),
    "ana-67100000": Source("ana-67100000", "Porto Murtinho (Brasil)", "upstream", 1),
    "ina-55": Source("ina-55", "Puerto Pilcomayo (Argentina)", "upstream"),
    "ina-57": Source("ina-57", "Formosa (Argentina)", "upstream"),
    "ina-19": Source("ina-19", "Corrientes (río Paraná)", "upstream"),
    "ina-16": Source("ina-16", "Itá Ibaté (río Paraná)", "upstream"),
}
GLOFAS_DELAY = 1
ANA = ("ana-66825000", "ana-67100000")


@dataclass(frozen=True)
class Group:
    name: str
    label: str
    long: bool  # historia 1975+ (observado + reconstrucción) o solo lo observado DMH
    sources: tuple[str, ...]  # ids de Source
    models: tuple[str, ...] = MODELS


def build_groups(upstream_dmh: Sequence[str], glofas: str | None, rain: bool, auto: Sequence[str] = ()) -> list[Group]:
    g = f"glofas-{glofas}" if glofas else None
    ana_g = (*ANA, g) if g else ANA
    out = [
        Group("propio", "historia larga del propio río", True, ()),
        Group("ana", "Ladário y Porto Murtinho", True, ANA),
        Group("ana_gf", "Ladário, Porto Murtinho y caudal GloFAS", True, ana_g),
        Group("abajo", "Ladário, Porto Murtinho, Pilcomayo y Formosa", True, (*ANA, "ina-55", "ina-57")),
        Group("parana", "Ladário, Porto Murtinho y remanso del Paraná (Corrientes, Itá Ibaté)", True, (*ANA, "ina-19", "ina-16")),
        Group("todo", "todo lo anterior", True, (*ana_g, "ina-55", "ina-57", "ina-19", "ina-16")),
    ]
    if upstream_dmh:
        out += [
            Group("dmh", "estaciones DMH aguas arriba", False, tuple(upstream_dmh)),
            Group("dmh_ana", "estaciones DMH aguas arriba y ANA", False, (*upstream_dmh, *ANA)),
        ]
    if rain:
        out.append(Group("lluvia", "DMH aguas arriba, ANA y lluvia CHIRPS de la cuenca aportante", False,
                         (*upstream_dmh, *ANA, RAIN_AREA), ("ridge", "ridge_diff")))  # fmt: skip
    if auto:
        out.append(Group("automaticas", "estaciones automáticas DMH (historia ≥ 1 año)", False, tuple(auto),
                         ("ridge", "ridge_diff")))  # fmt: skip
    return out


# ---------------------------------------------------------------- series

def ffill(a: np.ndarray, max_gap: int = FFILL_MAX) -> np.ndarray:
    out = a.copy()
    age = 0
    last = math.nan
    for i, v in enumerate(a):
        if math.isfinite(v):
            last, age = v, 0
        else:
            age += 1
            if age <= max_gap:
                out[i] = last
    return out


def delayed(a: np.ndarray, d: int) -> np.ndarray:
    if d <= 0:
        return a
    return np.concatenate([np.full(d, np.nan), a[:-d]])


def _daily(first: date, n: int, pairs) -> np.ndarray:
    a = np.full(n, np.nan)
    for d, v in pairs:
        i = (d - first).days
        if 0 <= i < n and v is not None:
            a[i] = v
    return a


def read_source(paths: Paths, sid: str, first: date, n: int) -> np.ndarray | None:
    """Serie diaria cruda (sin rellenar ni atrasar) o None si no hay archivo."""
    if sid.startswith("dmh-auto"):
        doc = read_json(paths.published / "automaticas" / "stations.json") or {"stations": []}
        st = next((s for s in doc["stations"] if s["id"] == sid), None)
        return None if st is None else _daily(first, n, [(date.fromisoformat(o["date"]), o["value"]) for o in st["observations"]])
    if sid.startswith("dmh-"):
        doc = read_json(paths.published / "series" / f"{sid}.json")
        return None if doc is None else _daily(first, n, [(date.fromisoformat(o["date"]), o["value"]) for o in doc["observations"]])
    if sid.startswith("glofas-"):
        doc = read_json(paths.published / "glofas" / f"{sid[7:]}.json")
        if doc is None:
            return None
        pairs = []
        for key in ("operational", "reanalysis"):  # la reanálisis pisa al archivo operativo
            pairs += [(date.fromisoformat(d), math.log(v)) for d, v in doc[key] if v and v > 0]
        return _daily(first, n, pairs)
    if sid == RAIN_AREA:
        pairs = []
        for suffix in (".prelim", ""):  # el final pisa al preliminar
            doc = read_json(paths.published / "rain" / f"{RAIN_AREA}{suffix}.json")
            if doc:
                pairs += [(date.fromisoformat(o["date"]), o["value"]) for o in doc["observations"]]
        return _daily(first, n, pairs) if pairs else None
    doc = read_json(paths.published / "upstream" / f"{sid}.json")
    return None if doc is None else _daily(first, n, [(date.fromisoformat(o[0]), o[1]) for o in doc["observations"]])


def source_info(paths: Paths, sid: str) -> Source:
    if sid in UPSTREAM:
        return UPSTREAM[sid]
    if sid == RAIN_AREA:
        return Source(sid, "lluvia en la cuenca aportante (CHIRPS)", "lluvia", RAIN_DELAY)
    if sid.startswith("glofas-"):
        return Source(sid, "caudal modelado GloFAS", "glofas", GLOFAS_DELAY)
    st = read_json(paths.published / "stations.json") or {"stations": []}
    name = next((s["name"] for s in st["stations"] if s["id"] == sid), sid)
    return Source(sid, name, "auto" if sid.startswith("dmh-auto") else "dmh")


@dataclass
class Data:
    first: date
    y_obs: np.ndarray  # nivel DMH observado (NaN en huecos)
    y_long: np.ndarray  # observado y, donde falta, reconstrucción (regresión ajustada antes de BACKTEST_START)
    x: dict[str, np.ndarray] = field(default_factory=dict)  # fuentes ya rellenadas (causal) y atrasadas
    sources: dict[str, Source] = field(default_factory=dict)

    @property
    def n(self) -> int:
        return len(self.y_obs)

    def day(self, i: int) -> date:
        return self.first + timedelta(days=int(i))

    def idx(self, d: date) -> int:
        return (d - self.first).days


def history_proxy(paths: Paths, station_id: str, first: date, n: int, y_obs: np.ndarray) -> np.ndarray:
    """Nivel largo: observado donde hay; si no, reconstrucción. Asunción: la serie reconstruida del proyecto
    (su offset previo a 2021 sale de extremos anuales, no de la DMH reciente). Otras: regresión sobre el proxy largo,
    ajustada SOLO con DMH anterior a BACKTEST_START."""
    from ..outlook.reconstruct import build
    from ..outlook.stations import load_proxies, search_proxy

    hist = np.full(n, np.nan)
    if station_id == ASUNCION_ID:
        rec = build(paths)
        if rec is not None:
            hist = _daily(first, n, [(rec.first + timedelta(days=i), float(v)) for i, v in enumerate(rec.value) if math.isfinite(v)])
    else:
        cut = (BACKTEST_START - first).days
        obs_i = np.nonzero(np.isfinite(y_obs[:cut]))[0]
        if len(obs_i) >= 365:
            a0 = int(obs_i[0])
            _, pick = search_proxy(first + timedelta(days=a0), y_obs[a0:cut], load_proxies(paths))
            if pick is not None:
                pfirst, pa, _sg = load_proxies(paths)[pick.proxy]
                off = (first - pfirst).days + pick.lag
                for i in range(n):
                    j = off + i
                    if 0 <= j < len(pa) and math.isfinite(pa[j]):
                        hist[i] = pick.a + pick.b * pa[j]
    return np.where(np.isfinite(y_obs), y_obs, hist)


def load_data(paths: Paths, station_id: str, source_ids: Sequence[str]) -> Data:
    series = read_json(paths.published / "series" / f"{station_id}.json")
    last = max(date.fromisoformat(o["date"]) for o in series["observations"])
    first = HISTORY_START
    n = (last - first).days + 1
    y_obs = read_source(paths, station_id, first, n)
    d = Data(first=first, y_obs=y_obs, y_long=history_proxy(paths, station_id, first, n, y_obs))
    for sid in dict.fromkeys(source_ids):
        raw = read_source(paths, sid, first, n)
        if raw is None or not np.isfinite(raw).any():
            continue
        info = source_info(paths, sid)
        if info.kind != "lluvia":
            raw = ffill(raw)
        d.x[sid] = delayed(raw, info.delay)
        d.sources[sid] = info
    return d


def travel_days(d: Data, sid: str, long: bool, until: date = BACKTEST_START) -> tuple[int, float]:
    """(rezago k ∈ 0..30 que maximiza corr(Δ3 fuente(t−k), Δ3 nivel(t)), r) SOLO con datos anteriores a `until`."""
    cut = d.idx(until)
    y = (d.y_long if long else ffill(d.y_obs))[:cut]
    x = d.x[sid][:cut]
    dy, dx = y[3:] - y[:-3], x[3:] - x[:-3]
    best, best_r = 0, -math.inf
    for k in range(MAX_TRAVEL + 1):
        a, b = dx[: len(dx) - k], dy[k:]
        ok = np.isfinite(a) & np.isfinite(b)
        if ok.sum() < 200 or a[ok].std() < 1e-9:
            continue
        r = float(np.corrcoef(a[ok], b[ok])[0, 1])
        if r > best_r:
            best, best_r = k, r
    return best, (round(best_r, 3) if math.isfinite(best_r) else 0.0)


# ---------------------------------------------------------------- rasgos y modelos

def _shift(a: np.ndarray, k: int) -> np.ndarray:
    return delayed(a, k)


def features(d: Data, y: np.ndarray, sources: Sequence[str], travel: dict[str, int], h: int, diff: bool) -> np.ndarray:
    """Matriz (n, p) alineada al eje; fila i usa solo datos disponibles en el día i. NaN donde falta algo."""
    cols: list[np.ndarray] = [] if diff else [y]
    cols += [y - _shift(y, k) for k in OWN_LAGS]
    for sid in sources:
        x = d.x[sid]
        if d.sources[sid].kind == "lluvia":
            cs = np.cumsum(np.where(np.isfinite(x), x, 0.0))
            bad = np.cumsum(~np.isfinite(x))
            for w in RAIN_WINDOWS:
                s, b = cs - np.concatenate([np.zeros(w), cs[:-w]]), bad - np.concatenate([np.zeros(w), bad[:-w]])
                s[b > 0] = np.nan
                s[:w] = np.nan
                cols.append(s)
            continue
        if not diff:
            cols.append(x)
        cols += [x - _shift(x, k) for k in (1, 3, 7)]
        lag = max(travel.get(sid, 0) - h, 0)  # el agua que llega a t+h salió de la fuente hace (viaje − h) días
        if lag:
            z = _shift(x, lag)
            cols += [z - _shift(z, k) for k in (3, 7)]
            if not diff:
                cols.append(z)
    if not diff:
        doy = np.array([d.day(i).timetuple().tm_yday for i in range(d.n)], dtype=float)
        ang = 2 * np.pi * doy / 365.25
        cols += [np.sin(ang), np.cos(ang)]
    return np.column_stack(cols)


def _ridge(Xtr: np.ndarray, ytr: np.ndarray, alpha: float):
    mu, sd = Xtr.mean(0), Xtr.std(0)
    sd = np.where(sd < 1e-9, 1.0, sd)
    Z = (Xtr - mu) / sd
    ym = ytr.mean()
    w = np.linalg.solve(Z.T @ Z + alpha * np.eye(Z.shape[1]), Z.T @ (ytr - ym))
    return lambda X: ((X - mu) / sd) @ w + ym


def _hgb(Xtr: np.ndarray, ytr: np.ndarray):
    m = HistGradientBoostingRegressor(
        max_iter=80, learning_rate=0.07, max_depth=3, min_samples_leaf=20, l2_regularization=1.0,
        early_stopping=False, random_state=SEED,
    ).fit(Xtr, ytr)  # fmt: skip
    return m.predict


def fit_window(
    model: str, F: np.ndarray, inc: np.ndarray, m: int, h: int
) -> tuple[object, np.ndarray] | None:
    """Ajusta con todo lo anterior al índice m (objetivo < m). Devuelve (predictor de incrementos, residuos).

    Residuos fuera de muestra: se ajusta con objetivo < m−180 y se miden en los orígenes de [m−180, m).
    """
    ok = np.isfinite(F).all(axis=1) & np.isfinite(inc)
    idx = np.nonzero(ok[: max(m - h, 0)])[0]
    v0 = m - VALIDATION_DAYS
    tr, va = idx[idx + h < v0], idx[idx >= v0]
    if len(tr) < 300 or len(va) < 30:
        return None
    if model.startswith("ridge"):
        best = None
        for a in ALPHAS:
            res = inc[va] - _ridge(F[tr], inc[tr], a)(F[va])
            score = np.abs(res).mean()
            if best is None or score < best[0]:
                best = (score, a, res)
        return _ridge(F[idx], inc[idx], best[1]), best[2]
    res = inc[va] - _hgb(F[tr], inc[tr])(F[va])
    return _hgb(F[idx], inc[idx]), res


@dataclass(frozen=True)
class Candidate:
    group: Group
    model: str

    @property
    def name(self) -> str:
        return f"{self.model}+{self.group.name}"


def usable(d: Data, g: Group) -> bool:
    """Todas sus fuentes existen y tienen dato en el test 2025 (si no, no hay cómo medirlo)."""
    a, b = d.idx(TEST_START), d.idx(TEST_END)
    return all(s in d.x and np.isfinite(d.x[s][a : b + 1]).sum() >= MIN_SOURCE_DAYS for s in g.sources)


def backtest_candidate(d: Data, c: Candidate, travel: dict[str, int], last: date) -> dict[int, dict[str, np.ndarray]]:
    """Walk-forward mensual desde BACKTEST_START hasta `last`. {h: {origin, pred, truth, y0, lo, hi}}.

    Los árboles (hgb) se reentrenan cada trimestre; los Ridge cada mes. Los orígenes exigen nivel observado ese día.
    """
    y = d.y_long if c.group.long else ffill(d.y_obs)
    src = c.group.sources
    fin_obs = np.isfinite(d.y_obs)
    months = [s for s in _month_starts(BACKTEST_START, last) if s >= BACKTEST_START]
    out: dict[int, dict[str, np.ndarray]] = {}
    for h in HORIZONS:
        F = features(d, y, src, travel, h, c.model.endswith("_diff"))
        inc = np.full(d.n, np.nan)
        inc[:-h] = y[h:] - y[:-h]
        fitted = None
        acc: dict[str, list] = {k: [] for k in ("origin", "pred", "truth", "y0", "lo", "hi")}
        for k, s in enumerate(months):
            m = d.idx(s)
            e = d.idx(date(s.year + (s.month == 12), s.month % 12 + 1, 1))
            if fitted is None or not c.model.startswith("hgb") or (s.month - 1) % 3 == 0 or k == 0:
                fitted = fit_window(c.model, F, inc, m, h)
            if fitted is None:
                continue
            pred, res = fitted
            o = np.arange(m, min(e, d.n - h))
            # mismo corte que la variante operativa: el backtest no usa verdades del test
            if s < TEST_START:
                o = o[o + h < d.idx(TEST_START)]
            elif s <= TEST_END:
                o = o[o + h <= d.idx(TEST_END)]
            o = o[fin_obs[o] & fin_obs[o + h] & np.isfinite(F[o]).all(axis=1)]
            if len(o) == 0:
                continue
            lo, hi = conformal_bounds(res)
            p = d.y_obs[o] + pred(F[o])
            for key, val in zip(acc, (o, p, d.y_obs[o + h], d.y_obs[o], p + lo, p + hi), strict=True):
                acc[key].append(val)
        if acc["origin"]:
            out[h] = {k: np.concatenate(v) for k, v in acc.items()}
    return out


# ---------------------------------------------------------------- comparación

def _periods(d: Data, origin: np.ndarray) -> dict[str, np.ndarray]:
    t0, t1 = d.idx(TEST_START), d.idx(TEST_END)
    return {"backtest": origin < t0, "test": (origin >= t0) & (origin <= t1), "recent": origin >= d.idx(RECENT_FROM)}


def _score(pred, truth, y0, lo, hi) -> dict:
    err = np.abs(pred - truth)
    base = np.abs(truth - y0).mean()
    ok = np.isfinite(lo).all()
    return {
        "n": int(len(pred)), "mae": round(float(err.mean()), 4),
        "mase": round(float(err.mean() / base), 3) if base > 0 else None,
        "persistence_mae": round(float(base), 4),
        "coverage": round(float(((truth >= lo) & (truth <= hi)).mean()), 3) if ok else None,
    }  # fmt: skip


def compare(d: Data, cand: dict[str, np.ndarray], ref: dict[str, np.ndarray] | None) -> dict[str, dict]:
    """Métricas del candidato y de la referencia sobre los MISMOS orígenes. Sin referencia se usa la persistencia."""
    out: dict[str, dict] = {}
    per = _periods(d, cand["origin"])
    for p, mask in per.items():
        if not mask.any():
            continue
        o = cand["origin"][mask]
        if ref is None or p == "recent":
            k = np.ones(mask.sum(), bool)
            r = None
        else:
            common, ci, ri = np.intersect1d(o, ref["origin"], return_indices=True)
            if len(common) == 0:
                continue
            k = ci
            r = _score(ref["pred"][ri], ref["truth"][ri], ref["y0"][ri], ref["lo"][ri], ref["hi"][ri])
        row = _score(*(cand[key][mask][k] for key in ("pred", "truth", "y0", "lo", "hi")))
        if r is None:
            r = {"n": row["n"], "mae": row["persistence_mae"], "coverage": None}
        else:
            r = {"n": int(np.isin(ref["origin"], _window(d, ref["origin"], p)).sum()), "mae": r["mae"], "coverage": r["coverage"]}
        out[p] = {**row, "ref_mae": r["mae"], "ref_coverage": r["coverage"], "ref_n": r["n"]}
    return out


def _window(d: Data, origin: np.ndarray, period: str) -> np.ndarray:
    return origin[_periods(d, origin)[period]]


def coverage_not_worse(cov: float | None, ref: float | None) -> bool:
    """La distancia a 0,80 no supera la de la referencia (o queda dentro de la tolerancia 0,75–0,85)."""
    if cov is None:
        return False
    limit = COVERAGE_TOL if ref is None else max(abs(ref - COVERAGE_TARGET), COVERAGE_TOL)
    return abs(cov - COVERAGE_TARGET) <= limit + 1e-9


def passes(row: dict) -> bool:
    """Gana (≥ 2 %) al modelo actual en backtest Y en test 2025, supera la salvaguarda MASE y no empeora la
    cobertura."""
    b, t = row.get("backtest"), row.get("test")
    if not b or not t or b["mase"] is None:
        return False
    return (
        b["mase"] < MASE_LIMIT
        and b["mae"] <= (1 - MIN_GAIN) * b["ref_mae"]
        and t["mae"] <= (1 - MIN_GAIN) * t["ref_mae"]
        and t["n"] >= MIN_COVERAGE_OF_REFERENCE * t["ref_n"]
        and coverage_not_worse(t["coverage"], t["ref_coverage"])
    )


def rank_adopted(results: dict[str, dict[int, dict]], horizons: Sequence[int] = HORIZONS) -> dict[int, list[str]]:
    """{h: candidatos que pasan, ordenados por MAE de BACKTEST (el primero se usa; los demás son reemplazo)}."""
    out = {}
    for h in horizons:
        ok = [(rows[h]["backtest"]["mae"], name) for name, rows in results.items() if h in rows and passes(rows[h])]
        if ok:
            out[h] = [name for _, name in sorted(ok)]
    return out


# ---------------------------------------------------------------- evaluación de una estación

def auto_eligible(paths: Paths, station_id: str, min_days: int | None = None) -> list[str]:
    """Estaciones automáticas DMH que ya acumularon `min_days` lecturas (config: `eval_min_days`, 365)."""
    from ..automaticas import eval_min_days, load_config

    min_days = eval_min_days() if min_days is None else min_days
    doc = read_json(paths.published / "automaticas" / "stations.json") or {"stations": []}
    have = {s["id"]: len(s["observations"]) for s in doc["stations"]}
    companions = {station_id, *RIVER_ORDER[: RIVER_ORDER.index(station_id)]} if station_id in RIVER_ORDER else {station_id}
    return [
        c["id"] for c in load_config()
        if have.get(c["id"], 0) >= min_days and c.get("companion_station_id") in {None, *companions}
    ]  # fmt: skip


def upstream_dmh(paths: Paths, station_id: str) -> list[str]:
    """Estaciones DMH aguas arriba con dato suficiente en el test 2025 (las demás no se pueden medir)."""
    out = []
    for sid in RIVER_ORDER[: RIVER_ORDER.index(station_id)]:
        doc = read_json(paths.published / "series" / f"{sid}.json")
        if doc and sum(o["date"].startswith(str(TEST_START.year)) for o in doc["observations"]) >= MIN_TEST_OBS:
            out.append(sid)
    return out


def eligible_stations(paths: Paths) -> list[str]:
    out = []
    for sid in RIVER_ORDER:
        doc = read_json(paths.published / "series" / f"{sid}.json")
        if doc and sum(o["date"].startswith(str(TEST_START.year)) for o in doc["observations"]) >= MIN_TEST_OBS:
            out.append(sid)
    return out


def _reference(paths: Paths, station_id: str, now: datetime) -> tuple[dict[int, dict], dict[int, str]]:
    """Predicciones del modelo ACTUAL (variante operativa, elegido por backtest por horizonte). Escribe
    `evaluation/{id}.operational.json`. Sin serie continua suficiente no hay modelo actual: ({}, {})."""
    from .operational import select_models

    spath = paths.published / "series" / f"{station_id}.json"
    collect: dict = {}
    try:
        ev = evaluate_station(paths, station_id, now, max_lag=operational_max_lag(spath), collect=collect)
    except (ValueError, StopIteration):
        return {}, {}
    write_validated(paths.published / "evaluation" / f"{station_id}.operational.json", "evaluation", ev)
    sel = select_models(ev)
    preds, names = {}, {}
    first = HISTORY_START
    for h, s in sel.items():
        parts = [collect[(p, s["model"], h)] for p in ("backtest", "test") if (p, s["model"], h) in collect]
        if not parts:
            continue
        origin = np.concatenate([(p["day"] - np.datetime64(first)).astype(int) for p in parts])
        preds[h] = {"origin": origin, **{k: np.concatenate([p[k] for p in parts]) for k in ("pred", "truth", "y0", "lo", "hi")}}
        names[h] = s["model"]
    return preds, names


def evaluate_exog(paths: Paths, station_id: str, now: datetime | None = None, log=print) -> dict:
    """Evalúa todos los candidatos de la estación contra el modelo actual y escribe `evaluation-exog/{id}.json`."""
    from ..outlook.stations import STATIONS

    now = now or datetime.now(UTC)
    updmh = upstream_dmh(paths, station_id)
    auto = auto_eligible(paths, station_id)
    spec = STATIONS.get(station_id)
    glofas = spec.glofas if spec else None
    rain = (paths.published / "rain" / f"{RAIN_AREA}.json").exists()
    groups = build_groups(updmh, glofas, rain, auto)
    d = load_data(paths, station_id, [s for g in groups for s in g.sources])
    ref, ref_names = _reference(paths, station_id, now)
    last = d.day(d.n - 1)
    travel: dict[bool, dict[str, tuple[int, float]]] = {}
    for long in (True, False):
        travel[long] = {sid: travel_days(d, sid, long) for sid in d.x if d.sources[sid].kind != "lluvia"}
    results: dict[str, dict[int, dict]] = {}
    meta: dict[str, dict] = {}
    skipped: list[str] = []
    for g in groups:
        if not usable(d, g):
            skipped.append(g.name)
            continue
        tv = {s: travel[g.long].get(s, (0, 0.0))[0] for s in g.sources}
        for model in g.models:
            c = Candidate(g, model)
            preds = backtest_candidate(d, c, tv, last)
            rows = {h: compare(d, p, ref.get(h)) for h, p in preds.items()}
            results[c.name] = rows
            meta[c.name] = {"group": g.name, "model": model, "long_history": g.long, "sources": list(g.sources), "travel_days": tv}
            log(f"  {station_id} {c.name}: " + " ".join(
                f"h{h}={rows[h]['test']['mae']:.3f}/{rows[h]['test']['ref_mae']:.3f}"
                for h in (1, 3, 7, 14) if h in rows and "test" in rows[h]
            ))  # fmt: skip
    adopted = rank_adopted(results)
    out = {
        "station_id": station_id,
        "generated_at": iso(now),
        "code_version": __version__,
        "horizons_days": HORIZONS,
        "backtest_start": BACKTEST_START.isoformat(),
        "test_period": {"start": TEST_START.isoformat(), "end": TEST_END.isoformat()},
        "history_start": HISTORY_START.isoformat(),
        "reference_models": [{"horizon": h, "model": m} for h, m in sorted(ref_names.items())],
        "sources": [
            {"id": s.id, "name": s.name, "kind": s.kind, "delay_days": s.delay,
             "travel_days": travel[True].get(s.id, (None, None))[0], "travel_r": travel[True].get(s.id, (None, None))[1]}
            for s in d.sources.values()
        ],  # fmt: skip
        "skipped_groups": skipped,
        "candidates": [{"id": n, **meta[n]} for n in results],
        "results": [
            {"candidate": n, "horizon": h, "period": p, **row, "passes": passes(rows[h])}
            for n, rows in results.items() for h in rows for p, row in rows[h].items()
        ],  # fmt: skip
        "adopted": [{"horizon": h, "candidates": v} for h, v in adopted.items()],
    }
    write_validated(paths.published / "evaluation-exog" / f"{station_id}.json", "exog-evaluation", out, compact=True)
    return out


# ---------------------------------------------------------------- pronóstico de hoy

RANGE_MARGIN = 0.10


def _in_range(value: float, train: np.ndarray) -> bool:
    lo, hi = float(np.min(train)), float(np.max(train))
    margin = RANGE_MARGIN * (hi - lo)
    return lo - margin <= value <= hi + margin


class Forecaster:
    """Pronostica con los candidatos adoptados de `evaluation-exog/{id}.json`, en orden; si a uno le falta un dato
    (o hoy está fuera de lo que vio al entrenar) se pasa al siguiente. Sin ninguno, el llamador usa el modelo actual."""

    def __init__(self, paths: Paths, station_id: str) -> None:
        self.doc = read_json(paths.published / "evaluation-exog" / f"{station_id}.json")
        self.adopted = {a["horizon"]: a["candidates"] for a in (self.doc or {}).get("adopted", [])}
        self.meta = {c["id"]: c for c in (self.doc or {}).get("candidates", [])}
        self.skipped: list[str] = []
        self.data: Data | None = None
        if self.adopted:
            ids = [s for names in self.adopted.values() for n in names for s in self.meta[n]["sources"]]
            self.data = load_data(paths, station_id, ids)

    def result(self, name: str, h: int, period: str) -> dict | None:
        return next(
            (r for r in self.doc["results"] if r["candidate"] == name and r["horizon"] == h and r["period"] == period),
            None,
        )  # fmt: skip

    def predict(self, h: int, origin: date) -> dict | None:
        for name in self.adopted.get(h, []):
            out = self._predict_one(name, h, origin)
            if out is not None:
                return out
            self.skipped.append(f"{name} (h={h} d): falta un dato de entrada o está fuera de lo visto al entrenar.")
        return None

    def _predict_one(self, name: str, h: int, origin: date) -> dict | None:
        d, c = self.data, self.meta[name]
        if d is None or any(s not in d.x for s in c["sources"]):
            return None
        i0 = d.idx(origin)
        if not 0 <= i0 < d.n or not math.isfinite(d.y_obs[i0]):
            return None
        long = c["long_history"]
        y = d.y_long if long else ffill(d.y_obs)
        travel = c["travel_days"]
        F = features(d, y, c["sources"], travel, h, c["model"].endswith("_diff"))
        if not np.isfinite(F[i0]).all():
            return None
        inc = np.full(d.n, np.nan)
        inc[:-h] = y[h:] - y[:-h]
        inc[i0 - h + 1 :] = np.nan  # nada posterior al origen
        used = np.nonzero(np.isfinite(F[: i0 - h + 1]).all(axis=1) & np.isfinite(inc[: i0 - h + 1]))[0]
        # «visto al entrenar» = hasta el 31-12-2025 (años completos, como el modelo actual): las semanas de la crecida
        # en curso no convierten en conocido un nivel que el modelo casi nunca vio.
        seen = used[used <= d.idx(TEST_END)]
        if len(seen) == 0 or not _in_range(float(y[i0]), y[seen]):
            return None
        for sid in c["sources"]:
            if d.sources[sid].kind != "lluvia" and not _in_range(float(d.x[sid][i0]), d.x[sid][seen]):
                return None
        fitted = fit_window(c["model"], F, inc, i0 + 1, h)
        if fitted is None:
            return None
        pred, res = fitted
        lo, hi = conformal_bounds(res)
        if not math.isfinite(lo):
            return None
        p50 = float(d.y_obs[i0] + pred(F[i0 : i0 + 1])[0])
        test, back = self.result(name, h, "test"), self.result(name, h, "backtest")
        inputs = []
        for sid in c["sources"]:
            s = d.sources[sid]
            lag = 0 if s.kind == "lluvia" else max(travel.get(sid, 0) - h, 0)
            days = sorted({s.delay, s.delay + lag})
            inputs.append({"id": sid, "name": s.name, "days_before": days})
        return {
            "model_id": name, "p50": p50, "p10": min(p50 + lo, p50), "p90": max(p50 + hi, p50),
            "coverage_test": test["coverage"], "mase_backtest": back["mase"], "mae_test": test["mae"],
            "persistence_mae_test": test["persistence_mae"], "inputs": inputs, "long_history": long,
            "train_start": d.day(int(used[0])), "train_end": d.day(int(used[-1])),
            "max_lag": max(max(OWN_LAGS), *(max(i["days_before"]) for i in inputs)) if inputs else max(OWN_LAGS),
        }  # fmt: skip
