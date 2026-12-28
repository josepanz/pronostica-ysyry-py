"""Modelos de perspectiva estacional: cuantiles p10/p50/p90 del nivel en origen + h días.

Todos los modelos usan SOLO filas de entrenamiento cuyo objetivo (origen + h) cae antes del corte que se les da.
Se ajustan por estación del año: origen en el mes M ⇒ filas con día del año a ≤ 45 días del centro de M.
Línea base: `persist`, `clim`, `clim_change`. Candidatos: `analog`, `ridge_loc`, `ridge_up`.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta

import numpy as np
from sklearn.linear_model import Ridge
from sklearn.preprocessing import StandardScaler

QS = (0.1, 0.5, 0.9)
SEASON_MONTHS = (10, 11, 12, 1, 2, 3)  # temporada evaluada: origen entre octubre y marzo
WINDOW_DAYS = 45
RIDGE_ALPHA = 10.0
ANALOG_K = 20
GRID_H = (7, 14, 21, 30, 45, 60, 75, 90, 100, 110, 130, 150, 175, 200)
BASELINES = ("persist", "clim", "clim_change")
CANDIDATES = ("analog", "ridge_loc", "ridge_up", "ridge_glofas")
# S34: retadores con vecinas; solo reemplazan a lo elegido si lo superan ≥ 2 % en selección Y en confirmación.
CHALLENGERS = ("ridge_up_dmh", "ridge_up_pn")
MODELS = BASELINES + CANDIDATES + CHALLENGERS
MODEL_LABELS = {
    "persist": "Persistencia (el nivel de hoy + variación histórica de cualquier época)",
    "clim": "Climatología (nivel típico de esa fecha, sin mirar el nivel actual)",
    "clim_change": "Cambio climatológico (nivel de hoy + cambio típico de la temporada)",
    "analog": "Años análogos (años con nivel y tendencia parecidos en la misma fecha)",
    "ridge_loc": "Regresión con el propio río (nivel y tendencias de 7, 30 y 90 días)",
    "ridge_up": "Regresión con el propio río + niveles aguas arriba (Ladário, Porto Murtinho)",
    "ridge_glofas": "Regresión con el propio río + caudal modelado GloFAS de hoy en la estación (desde 1997)",
    "ridge_up_dmh": "Regresión con Ladário, Porto Murtinho y las dos estaciones DMH aguas arriba (series reconstruidas)",
    "ridge_up_pn": "Regresión con Ladário, Porto Murtinho y el río Paraná (Corrientes, Itá Ibaté: remanso)",
}
MONTH_CENTER_DOY = {m: (date(2001, m, 15) - date(2001, 1, 1)).days + 1 for m in range(1, 13)}


@dataclass
class Data:
    """Series alineadas en un eje diario común (`first` = índice 0)."""

    first: date
    x: np.ndarray  # nivel reconstruido de Asunción
    lad: np.ndarray  # Ladário (cero de escala ANA)
    pm: np.ndarray  # Porto Murtinho (cero de escala ANA)
    lq: np.ndarray | None = None  # ln del caudal GloFAS de Asunción (reanálisis, luego archivo operativo); NaN antes de 1997
    rain1: np.ndarray | None = None  # lluvia areal (mm) del último mes completo, cuenca alta del río Paraguay (CHIRPS v3; S20)
    rain3: np.ndarray | None = None  # ídem, suma de los últimos 3 meses completos
    u0: np.ndarray | None = None  # DMH aguas arriba (reconstruida): la segunda más cercana (S34)
    u1: np.ndarray | None = None  # DMH aguas arriba (reconstruida): la más cercana
    co: np.ndarray | None = None  # Corrientes (río Paraná), cero local
    ib: np.ndarray | None = None  # Itá Ibaté (río Paraná), cero local

    @property
    def n(self) -> int:
        return len(self.x)

    def doy(self) -> np.ndarray:
        return np.array([(self.first + timedelta(days=i)).timetuple().tm_yday for i in range(self.n)], dtype=float)

    def year(self) -> np.ndarray:
        return np.array([(self.first + timedelta(days=i)).year for i in range(self.n)])

    def month(self) -> np.ndarray:
        return np.array([(self.first + timedelta(days=i)).month for i in range(self.n)])


def _d(a: np.ndarray, o: np.ndarray, k: int) -> np.ndarray:
    out = np.full(len(o), np.nan)
    ok = o - k >= 0
    out[ok] = a[o[ok]] - a[o[ok] - k]
    return out


def features(d: Data, o: np.ndarray) -> dict[str, np.ndarray]:
    extra: dict[str, np.ndarray] = {}
    for k in ("u0", "u1", "co", "ib"):
        a = getattr(d, k)
        extra[k] = a[o] if a is not None else np.full(len(o), np.nan)
        extra[f"{k}_d30"] = _d(a, o, 30) if a is not None else np.full(len(o), np.nan)
    return {
        **extra,
        "lvl": d.x[o], "d7": _d(d.x, o, 7), "d30": _d(d.x, o, 30), "d90": _d(d.x, o, 90),
        "lad_lvl": d.lad[o], "lad_d30": _d(d.lad, o, 30), "lad_d90": _d(d.lad, o, 90),
        "lq": d.lq[o] if d.lq is not None else np.full(len(o), np.nan),
        "pm_lvl": d.pm[o], "pm_d10": _d(d.pm, o, 10), "pm_d30": _d(d.pm, o, 30),
        "rain1": d.rain1[o] if d.rain1 is not None else np.full(len(o), np.nan),
        "rain3": d.rain3[o] if d.rain3 is not None else np.full(len(o), np.nan),
    }  # fmt: skip


FEATS = {
    "loc": ("lvl", "d7", "d30", "d90"),
    "up": ("lvl", "d7", "d30", "d90", "lad_lvl", "lad_d30", "lad_d90", "pm_lvl", "pm_d10", "pm_d30"),
    "gf": ("lvl", "d7", "d30", "d90", "lq"),
    "up_dmh": ("lvl", "d7", "d30", "d90", "lad_lvl", "lad_d30", "lad_d90", "pm_lvl", "pm_d10", "pm_d30", "u0", "u0_d30", "u1", "u1_d30"),
    "up_pn": ("lvl", "d7", "d30", "d90", "lad_lvl", "lad_d30", "lad_d90", "pm_lvl", "pm_d10", "pm_d30", "co", "co_d30", "ib", "ib_d30"),
    # S20 (experimental, solo en el análisis `analyze outlook-rain`; no entra en MODELS ni en el pronóstico diario)
    "loc_rain": ("lvl", "d7", "d30", "d90", "rain1", "rain3"),
    "up_rain": ("lvl", "d7", "d30", "d90", "lad_lvl", "lad_d30", "lad_d90", "pm_lvl", "pm_d10", "pm_d30", "rain1", "rain3"),
}


def _mat(f: dict[str, np.ndarray], names: tuple[str, ...]) -> np.ndarray:
    return np.column_stack([f[k] for k in names])


def _circ(doy_a: np.ndarray, c: float) -> np.ndarray:
    dd = np.abs(doy_a - c)
    return np.minimum(dd, 365 - dd)


def target_change(d: Data, o: np.ndarray, h: int) -> np.ndarray:
    t = o + h
    out = np.full(len(o), np.nan)
    ok = t < d.n
    out[ok] = d.x[t[ok]] - d.x[o[ok]]
    return out


def _wq(vals: np.ndarray) -> np.ndarray:
    return np.quantile(vals, QS)


def _ridge_fit_predict(Xtr, ytr, Xte, years_tr):
    sc = StandardScaler().fit(Xtr)
    m = Ridge(alpha=RIDGE_ALPHA).fit(sc.transform(Xtr), ytr)
    return m.predict(sc.transform(Xte)), (sc, m)


def predict_models(
    d: Data, train_o: np.ndarray, test_o: np.ndarray, h: int, month: int, models: tuple[str, ...] = MODELS,
    doy: np.ndarray | None = None, year: np.ndarray | None = None,
) -> dict[str, np.ndarray]:
    """Devuelve {modelo: matriz (len(test_o), 3)} con p10, p50, p90 del nivel en origen+h (NaN si no se puede).

    `train_o` ya debe cumplir origen + h < corte. Se usan las filas de entrenamiento de la ventana estacional del mes.
    """
    doy = d.doy() if doy is None else doy
    year = d.year() if year is None else year
    c = MONTH_CENTER_DOY[month]
    y_all = target_change(d, train_o, h)
    ftr = features(d, train_o)
    win = _circ(doy[train_o], c) <= WINDOW_DAYS
    base_ok = win & np.isfinite(y_all) & np.isfinite(ftr["lvl"])
    fte = features(d, test_o)
    lvl_te = d.x[test_o]
    out: dict[str, np.ndarray] = {}
    nte = len(test_o)

    if "persist" in models:
        # cambio de CUALQUIER época del año (la persistencia no sabe de estaciones): cuantiles de todo el entrenamiento
        ch = target_change(d, train_o, h)
        ch = ch[np.isfinite(ch)]
        q = _wq(ch) if len(ch) > 30 else np.full(3, np.nan)
        out["persist"] = lvl_te[:, None] + np.where(np.arange(3) == 1, 0.0, q)[None, :]  # mediana = persistencia pura
    if "clim_change" in models:
        ch = y_all[base_ok]
        q = _wq(ch) if len(ch) > 30 else np.full(3, np.nan)
        out["clim_change"] = lvl_te[:, None] + q[None, :]
    if "clim" in models:
        t_all = train_o + h
        ok = np.isfinite(d.x[np.minimum(t_all, d.n - 1)]) & (t_all < d.n)
        res = np.full((nte, 3), np.nan)
        for k in range(nte):
            m = ok & (_circ(doy[train_o], doy[test_o[k]]) <= 10)
            if m.sum() > 30:
                res[k] = _wq(d.x[t_all[m]])
        out["clim"] = res
    if "analog" in models:
        names = ("lvl", "d30")
        F = _mat(ftr, names)
        good = base_ok & np.isfinite(F).all(axis=1)
        idx = np.nonzero(good)[0]
        res = np.full((nte, 3), np.nan)
        if len(idx) > 100:
            Fz = F[idx]
            mu, sd = Fz.mean(0), Fz.std(0) + 1e-9
            Fz = (Fz - mu) / sd
            yrs = year[train_o[idx]]
            uy = np.unique(yrs)
            slots = max(int(np.bincount(np.searchsorted(uy, yrs)).max()), 1)
            R = np.full((len(uy), slots), -1)
            cnt = np.zeros(len(uy), dtype=int)
            for j, yy in enumerate(np.searchsorted(uy, yrs)):
                R[yy, cnt[yy]] = j
                cnt[yy] += 1
            Ft = (_mat(fte, names) - mu) / sd
            dd_doy = _circ(doy[train_o[idx]][None, :], doy[test_o][:, None]) / 30.0
            for k in range(nte):
                if not np.isfinite(Ft[k]).all():
                    continue
                dist = np.sqrt(((Fz - Ft[k]) ** 2).sum(1) + dd_doy[k] ** 2)
                Dm = np.where(R >= 0, dist[np.maximum(R, 0)], np.inf)
                best = Dm.argmin(1)
                bd = Dm[np.arange(len(uy)), best]
                keep = np.argsort(bd)[:ANALOG_K]
                rows = idx[R[keep, best[keep]]]
                res[k] = lvl_te[k] + _wq(y_all[rows])
        out["analog"] = res
    for name, key in (
        ("ridge_loc", "loc"), ("ridge_up", "up"), ("ridge_glofas", "gf"), ("ridge_up_dmh", "up_dmh"), ("ridge_up_pn", "up_pn"),
        ("ridge_loc_rain", "loc_rain"), ("ridge_up_rain", "up_rain"),
    ):  # fmt: skip
        if name not in models:
            continue
        names = FEATS[key]
        F = _mat(ftr, names)
        good = base_ok & np.isfinite(F).all(axis=1)
        res = np.full((nte, 3), np.nan)
        if good.sum() > 400:
            Xtr, ytr = F[good], y_all[good]
            yrs = year[train_o[good]]
            # residuos fuera de muestra: validación cruzada por bloques de años (5 pliegues)
            uy = np.unique(yrs)
            folds = np.arange(len(uy)) % 5
            fold_of = folds[np.searchsorted(uy, yrs)]
            oos = np.full(len(ytr), np.nan)
            for fk in range(5):
                te = fold_of == fk
                if te.sum() == 0 or (~te).sum() < 200:
                    continue
                p, _ = _ridge_fit_predict(Xtr[~te], ytr[~te], Xtr[te], None)
                oos[te] = ytr[te] - p
            oos = oos[np.isfinite(oos)]
            qres = _wq(oos)
            Xte = _mat(fte, names)
            Xte = np.clip(Xte, Xtr.min(axis=0), Xtr.max(axis=0))  # sin extrapolar fuera de lo visto en el entrenamiento
            okte = np.isfinite(Xte).all(axis=1)
            if okte.any():
                p, _ = _ridge_fit_predict(Xtr, ytr, Xte[okte], None)
                res[okte] = lvl_te[okte, None] + p[:, None] + qres[None, :]
        out[name] = res
    for k, v in out.items():
        out[k] = np.sort(v, axis=1)  # cuantiles no cruzados (NaN al final: se re-marcan abajo)
        out[k][np.isnan(v).any(axis=1)] = np.nan
    return out


def analog_detail(d: Data, origin: int, horizons: tuple[int, ...], k_list: int = 8, doy: np.ndarray | None = None,
                  year: np.ndarray | None = None) -> list[dict]:
    """Años más parecidos al origen (mismo criterio que `analog`: nivel, tendencia de 30 días y fecha) con su recorrido."""
    doy = d.doy() if doy is None else doy
    year = d.year() if year is None else year
    hmax = max(horizons)
    month = int(d.month()[origin])
    c = MONTH_CENTER_DOY[month]
    train = np.arange(100, d.n - hmax)
    train = train[(_circ(doy[train], c) <= WINDOW_DAYS) & (train % 1 == 0)]
    f = features(d, train)
    f0 = features(d, np.array([origin]))
    F = np.column_stack([f["lvl"], f["d30"]])
    path_ok = np.ones(len(train), dtype=bool)
    for h in horizons:
        path_ok &= np.isfinite(d.x[train + h])
    ok = np.isfinite(F).all(axis=1) & path_ok
    F, rows = F[ok], train[ok]
    mu, sd = F.mean(0), F.std(0) + 1e-9
    z = (F - mu) / sd
    t = (np.array([f0["lvl"][0], f0["d30"][0]]) - mu) / sd
    dist = np.sqrt(((z - t) ** 2).sum(1) + (_circ(doy[rows], doy[origin]) / 30.0) ** 2)
    best: dict[int, tuple[float, int]] = {}
    for r, dd in zip(rows, dist, strict=True):
        yy = int(year[r])
        if yy not in best or dd < best[yy][0]:
            best[yy] = (float(dd), int(r))
    top = sorted(best.items(), key=lambda kv: kv[1][0])[:k_list]
    out = []
    for yy, (dd, r) in top:
        out.append({
            "year": yy, "origin_date": (d.first + timedelta(days=r)).isoformat(), "distance": round(dd, 3),
            "level_m": round(float(d.x[r]), 2), "change_30d_m": round(float(d.x[r] - d.x[r - 30]), 2),
            "levels_at_horizon_m": {str(h): round(float(d.x[r + h]), 2) for h in horizons},
        })  # fmt: skip
    return out
