"""Error empírico de la extrapolación lineal de tendencia (backtest sobre la serie publicada).

Para cada día t con una ventana completa de `w` días consecutivos (w=3 o 7) se ajusta una recta por mínimos
cuadrados, se extrapola a t+h (h=1..14) y se compara con la observación real. Los cuantiles p10/p50/p90 del
error (real − predicho) por (w, h) son la banda de incertidumbre que usa la web. No es un modelo hidrológico.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

import numpy as np

from ..io import iso, read_json, write_validated
from ..paths import Paths

STATION_ID = "dmh-2000086218"
WINDOWS = (3, 7)
MAX_H = 14
TRAIN_FROM = date(2021, 1, 1)
TRAIN_TO = date(2025, 12, 31)
QUANTILES = (10, 50, 90)
# Tendencia amortiguada (vista ciudadana): nivel_h = último + pendiente · Σ φ^i (i=1..h); φ=1 es la recta sin freno.
DAMPED_WINDOW = 7
DAMPED_PHIS = (0.5, 0.7, 0.8, 0.9, 1.0)
DAMPED_SELECT_H = 7


def extrapolate(values: list[float], h: int) -> float:
    """Ajuste lineal sobre `values` (días consecutivos, x=0..n-1) extrapolado a x=n-1+h."""
    n = len(values)
    if n < 2:
        raise ValueError("se necesitan al menos 2 valores")
    x = np.arange(n, dtype=float)
    slope, intercept = np.polyfit(x, np.asarray(values, dtype=float), 1)
    return float(intercept + slope * (n - 1 + h))


def backtest(series: dict[date, float], window: int, max_h: int = MAX_H) -> dict[int, list[float]]:
    """Errores (real − predicho) por horizonte h. Solo cuenta días con ventana y objetivo observados."""
    errors: dict[int, list[float]] = {h: [] for h in range(1, max_h + 1)}
    for t in sorted(series):
        days = [t - timedelta(days=k) for k in range(window - 1, -1, -1)]
        if any(d not in series for d in days):
            continue
        vals = [series[d] for d in days]
        x = np.arange(window, dtype=float)
        slope, intercept = np.polyfit(x, np.asarray(vals), 1)
        for h in range(1, max_h + 1):
            target = series.get(t + timedelta(days=h))
            if target is not None:
                errors[h].append(target - float(intercept + slope * (window - 1 + h)))
    return errors


def damped_factor(h: int, phi: float) -> float:
    """Σ φ^i para i=1..h (suma de pasos amortiguados)."""
    return float(sum(phi**i for i in range(1, h + 1)))


def backtest_damped(
    series: dict[date, float], phi: float, window: int = DAMPED_WINDOW, max_h: int = MAX_H
) -> dict[int, list[float]]:
    """Errores (real − predicho) de la tendencia amortiguada: último + pendiente(ventana) · Σ φ^i."""
    errors: dict[int, list[float]] = {h: [] for h in range(1, max_h + 1)}
    factors = {h: damped_factor(h, phi) for h in range(1, max_h + 1)}
    for t in sorted(series):
        days = [t - timedelta(days=k) for k in range(window - 1, -1, -1)]
        if any(d not in series for d in days):
            continue
        slope = float(np.polyfit(np.arange(window, dtype=float), np.asarray([series[d] for d in days]), 1)[0])
        for h in range(1, max_h + 1):
            target = series.get(t + timedelta(days=h))
            if target is not None:
                errors[h].append(target - (series[t] + slope * factors[h]))
    return errors


def mae_at(errors: dict[int, list[float]], h: int) -> float:
    return float(np.mean(np.abs(np.asarray(errors[h]))))


def damped_block(series: dict[date, float]) -> dict:
    """Elige φ que minimiza el MAE a DAMPED_SELECT_H días y publica su tabla de bandas."""
    all_errors = {phi: backtest_damped(series, phi) for phi in DAMPED_PHIS}
    mae = {phi: mae_at(all_errors[phi], DAMPED_SELECT_H) for phi in DAMPED_PHIS}
    best = min(DAMPED_PHIS, key=lambda p: (mae[p], -p))  # empate: el más cercano a la recta
    return {
        "window": DAMPED_WINDOW,
        "phi": best,
        "select_horizon": DAMPED_SELECT_H,
        "phis_tested": list(DAMPED_PHIS),
        "mae_by_phi": {str(p): round(mae[p], 4) for p in DAMPED_PHIS},
        "bands": band_table(all_errors[best]),
    }


def band_table(errors: dict[int, list[float]], min_samples: int = 30) -> list[dict]:
    """p10/p50/p90 por h; el ancho se fuerza no decreciente con h (la incertidumbre no baja al alejarse)."""
    rows = []
    lo_prev, hi_prev = 0.0, 0.0
    for h in sorted(errors):
        e = np.asarray(errors[h])
        if len(e) < min_samples:
            raise ValueError(f"h={h}: solo {len(e)} muestras (<{min_samples})")
        p10, p50, p90 = (float(np.percentile(e, q)) for q in QUANTILES)
        lo_prev, hi_prev = min(p10, lo_prev), max(p90, hi_prev)
        rows.append(
            {
                "h": h,
                "n": int(len(e)),
                "p10": round(lo_prev, 3),
                "p50": round(p50, 3),
                "p90": round(hi_prev, 3),
            }
        )
    return rows


def build_trend(paths: Paths) -> dict:
    doc = read_json(paths.published / "series" / f"{STATION_ID}.json")
    if doc is None:
        raise RuntimeError(f"falta la serie publicada de {STATION_ID}")
    series = {
        date.fromisoformat(o["date"]): float(o["value"])
        for o in doc["observations"]
        if TRAIN_FROM <= date.fromisoformat(o["date"]) <= TRAIN_TO
    }
    out = {
        "station_id": STATION_ID,
        "method": (
            "Regresión lineal por mínimos cuadrados sobre los últimos w días consecutivos (w=3 y w=7), "
            "extrapolada h días; error = observado − extrapolado. Cuantiles empíricos p10/p50/p90 por (w, h) "
            "sobre todos los días de entrenamiento con ventana y objetivo completos. El ancho p10..p90 se fuerza "
            "no decreciente con h. Bloque `damped`: tendencia amortiguada (φ elegido por menor MAE a 7 días en el mismo backtest)."
        ),
        "training": {
            "from": TRAIN_FROM.isoformat(),
            "to": TRAIN_TO.isoformat(),
            "observations": len(series),
            "max_level_m": round(max(series.values()), 2),
            "source": f"series/{STATION_ID}.json (anuarios DMH 2021–2025)",
        },
        "horizons": list(range(1, MAX_H + 1)),
        "windows": {str(w): band_table(backtest(series, w)) for w in WINDOWS},
        "damped": damped_block(series),
        "warnings": [
            "Extrapolación de tendencia: el río puede frenar o acelerar; no es un modelo hidrológico.",
            "El entrenamiento (2021–2025) no incluye niveles tan altos como los actuales; la banda puede subestimar la incertidumbre.",
            "Los errores se calculan sobre toda la serie sin distinguir estación del año ni si el río sube o baja.",
        ],
        "generated_at": iso(datetime.now(UTC)),
    }
    write_validated(paths.published / "scenarios" / f"trend-error-{STATION_ID}.json", "trend-error", out)
    return out
