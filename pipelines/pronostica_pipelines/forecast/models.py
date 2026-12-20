"""Baselines de nivel a 1..7 días. Todos predicen sobre el mismo marco `Frame`, sin interpolar.

Convención: el origen `i` es el último día observado; se predice `y[i+h]`. Ridge y HGB predicen el
incremento `y[i+h] - y[i]` y suman el nivel actual. Escaladores y modelos se ajustan solo con las filas
que se les pasan (el llamador garantiza que su objetivo cae antes del corte del fold).
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.linear_model import Ridge
from sklearn.preprocessing import StandardScaler

SEED = 20261220
LAGS_ALL = (1, 2, 3, 7, 14, 21, 28)
MAX_LAG = max(LAGS_ALL)


@dataclass(frozen=True)
class Frame:
    """Serie diaria continua: `y` con NaN en los huecos, `day` = día del año de cada posición."""

    y: np.ndarray
    doy: np.ndarray

    @property
    def n(self) -> int:
        return len(self.y)

    def valid_input(self) -> np.ndarray:
        """Origen válido si y[i-l] es finito para l = 0..MAX_LAG (mismo criterio para todos los modelos)."""
        ok = np.isfinite(self.y)
        out = np.zeros(self.n, dtype=bool)
        for i in range(MAX_LAG, self.n):
            out[i] = bool(ok[i - MAX_LAG : i + 1].all())
        return out


def _features(f: Frame, idx: np.ndarray, lags: tuple[int, ...], seasonal: bool) -> np.ndarray:
    cols = [f.y[idx]] + [f.y[idx] - f.y[idx - lag] for lag in lags]
    if seasonal:
        ang = 2 * np.pi * f.doy[idx] / 365.25
        cols += [np.sin(ang), np.cos(ang)]
    return np.column_stack(cols)


class Persistence:
    id = "persistence"

    def __init__(self, **_: object) -> None:
        self.params: dict = {}

    def fit(self, f: Frame, rows: dict[int, np.ndarray]) -> Persistence:
        return self

    def predict(self, f: Frame, idx: np.ndarray, h: int) -> np.ndarray:
        return f.y[idx].copy()


class TrendPersistence:
    """y[i] + pendiente OLS de los últimos k días × h."""

    id = "persistence_trend"

    def __init__(self, k: int) -> None:
        self.k = k
        self.params = {"k": k}

    def fit(self, f: Frame, rows: dict[int, np.ndarray]) -> TrendPersistence:
        return self

    def predict(self, f: Frame, idx: np.ndarray, h: int) -> np.ndarray:
        x = np.arange(self.k, dtype=float)
        xc = x - x.mean()
        win = np.column_stack([f.y[idx - self.k + 1 + j] for j in range(self.k)])
        slope = (win * xc).sum(axis=1) / (xc**2).sum()
        return f.y[idx] + slope * h


class MovingAverage:
    id = "moving_average"

    def __init__(self, w: int) -> None:
        self.w = w
        self.params = {"window": w}

    def fit(self, f: Frame, rows: dict[int, np.ndarray]) -> MovingAverage:
        return self

    def predict(self, f: Frame, idx: np.ndarray, h: int) -> np.ndarray:
        return np.column_stack([f.y[idx - j] for j in range(self.w)]).mean(axis=1)


class RidgeLags:
    id = "ridge_lags"

    def __init__(self, lags: tuple[int, ...], alpha: float) -> None:
        self.lags, self.alpha = lags, alpha
        self.params = {"lags": list(lags), "alpha": alpha}
        self.scalers: dict[int, StandardScaler] = {}
        self.models: dict[int, Ridge] = {}

    def fit(self, f: Frame, rows: dict[int, np.ndarray]) -> RidgeLags:
        for h, idx in rows.items():
            x = _features(f, idx, self.lags, seasonal=False)
            sc = StandardScaler().fit(x)  # solo filas de train
            self.scalers[h] = sc
            self.models[h] = Ridge(alpha=self.alpha).fit(sc.transform(x), f.y[idx + h] - f.y[idx])
        return self

    def predict(self, f: Frame, idx: np.ndarray, h: int) -> np.ndarray:
        x = self.scalers[h].transform(_features(f, idx, self.lags, seasonal=False))
        return f.y[idx] + self.models[h].predict(x)


class AutoRegressive:
    """AR(p) sobre niveles por MCO con intercepto, ajustado a 1 paso y pronosticado de forma recursiva."""

    id = "ar"

    def __init__(self, p: int) -> None:
        self.p = p
        self.params = {"p": p}
        self.coef: np.ndarray | None = None

    def _design(self, f: Frame, idx: np.ndarray) -> np.ndarray:
        return np.column_stack([np.ones(len(idx))] + [f.y[idx - j] for j in range(self.p)])

    def fit(self, f: Frame, rows: dict[int, np.ndarray]) -> AutoRegressive:
        idx = rows[1]
        self.coef = np.linalg.lstsq(self._design(f, idx), f.y[idx + 1], rcond=None)[0]
        return self

    def predict(self, f: Frame, idx: np.ndarray, h: int) -> np.ndarray:
        assert self.coef is not None
        hist = np.column_stack([f.y[idx - j] for j in range(self.p)])  # col 0 = más reciente
        pred = hist[:, 0]
        for _ in range(h):
            pred = self.coef[0] + hist @ self.coef[1:]
            hist = np.column_stack([pred, hist[:, :-1]]) if self.p > 1 else pred[:, None]
        return pred


class HistGB:
    id = "hist_gradient_boosting"

    def __init__(self, max_iter: int = 150, learning_rate: float = 0.05, max_depth: int = 3) -> None:
        self.kw = {"max_iter": max_iter, "learning_rate": learning_rate, "max_depth": max_depth}
        self.params = dict(self.kw)
        self.models: dict[int, HistGradientBoostingRegressor] = {}

    def fit(self, f: Frame, rows: dict[int, np.ndarray]) -> HistGB:
        for h, idx in rows.items():
            m = HistGradientBoostingRegressor(
                min_samples_leaf=20, l2_regularization=1.0, early_stopping=False, random_state=SEED, **self.kw
            )
            self.models[h] = m.fit(_features(f, idx, LAGS_ALL, seasonal=True), f.y[idx + h] - f.y[idx])
        return self

    def predict(self, f: Frame, idx: np.ndarray, h: int) -> np.ndarray:
        return f.y[idx] + self.models[h].predict(_features(f, idx, LAGS_ALL, seasonal=True))


# id → (clase, lista de candidatos). Los candidatos se eligen por fold SOLO con validación dentro del train.
GRIDS: dict[str, tuple[type, list[dict]]] = {
    "persistence": (Persistence, [{}]),
    "persistence_trend": (TrendPersistence, [{"k": k} for k in (3, 5, 7, 14)]),
    "moving_average": (MovingAverage, [{"w": w} for w in (2, 3, 5, 7, 14)]),
    "ridge_lags": (
        RidgeLags,
        [
            {"lags": lags, "alpha": a}
            for lags in ((1, 2, 3), (1, 2, 3, 7), (1, 2, 3, 7, 14), LAGS_ALL)
            for a in (0.1, 1.0, 10.0, 100.0)
        ],
    ),
    "ar": (AutoRegressive, [{"p": p} for p in (1, 2, 3, 5, 7)]),
    "hist_gradient_boosting": (HistGB, [{}]),
}
