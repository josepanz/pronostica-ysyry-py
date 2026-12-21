"""Relación empírica caudal GloFAS ↔ nivel DMH en el solapamiento (artefacto de EVALUACIÓN, no de pronóstico).

Para cada punto GloFAS asociado a una estación DMH: correlación (Pearson y Spearman), mejor rezago y ajuste
monótono (regresión isotónica creciente) con error residual en metros. El ajuste se evalúa también con corte
temporal (se entrena con la primera mitad de los días y se mide en la segunda) para no engañarse con el
error dentro de la muestra. Si el ajuste es pobre, el veredicto lo dice.
"""

from __future__ import annotations

from datetime import date, timedelta

import numpy as np
from scipy.stats import spearmanr
from sklearn.isotonic import IsotonicRegression

from .io import read_json, write_validated
from .paths import Paths

LAGS = range(-5, 61)
REANALYSIS_END = "2025-05-31"  # fin de consolidated_v4; lo posterior es el archivo operativo forecast_v4
MIN_SUB_N = 60
MAX_KNOTS = 60
MIN_N = 100


def discharge_series(doc: dict) -> dict[str, float]:
    """Caudal diario: reanálisis donde existe y archivo operativo para los días posteriores."""
    q = {d: v for d, v in doc["operational"]}
    q.update({d: v for d, v in doc["reanalysis"]})
    return q


def _pairs(level: dict[str, float], q: dict[str, float], lag: int) -> tuple[list[str], np.ndarray, np.ndarray]:
    ds, x, y = [], [], []
    for d, lv in level.items():
        qd = (date.fromisoformat(d) - timedelta(days=lag)).isoformat()
        if qd in q:
            ds.append(d)
            x.append(q[qd])
            y.append(lv)
    return ds, np.array(x), np.array(y)


def _isotonic(x: np.ndarray, y: np.ndarray) -> IsotonicRegression:
    return IsotonicRegression(increasing=True, out_of_bounds="clip").fit(x, y)


def _subperiod(level: dict[str, float], q: dict[str, float], label: str, lo: str, hi: str) -> dict | None:
    sub = {d: v for d, v in level.items() if lo <= d <= hi}
    best = None
    for lag in LAGS:
        ds, x, y = _pairs(sub, q, lag)
        if len(x) >= MIN_SUB_N:
            rho = float(spearmanr(x, y)[0])
            if best is None or rho > best[0]:
                best = (rho, lag, ds, x, y)
    if best is None:
        return None
    rho, lag, ds, x, y = best
    return {"label": label, "from": min(ds), "to": max(ds), "n": len(ds), "best_lag_days": lag,
            "pearson_r": round(float(np.corrcoef(x, y)[0, 1]), 4), "spearman_rho": round(rho, 4)}  # fmt: skip


def fit_station(station_series: dict, glofas_doc: dict) -> dict | None:
    level = {o["date"]: o["value"] for o in station_series["observations"] if o["quality"] != "suspect"}
    q = discharge_series(glofas_doc)
    search = []
    for lag in LAGS:
        _, x, y = _pairs(level, q, lag)
        if len(x) >= MIN_N:
            search.append({"lag": lag, "spearman_rho": round(float(spearmanr(x, y)[0]), 4)})
    if not search:
        return None
    best = max(search, key=lambda s: s["spearman_rho"])["lag"]
    ds, x, y = _pairs(level, q, best)
    order = np.argsort(ds)
    ds, x, y = [ds[i] for i in order], x[order], y[order]
    n = len(ds)
    iso = _isotonic(x, y)
    pred = iso.predict(x)
    res = pred - y
    half = n // 2  # corte temporal: primeras `half` fechas entrenan, las demás evalúan
    iso_t = _isotonic(x[:half], y[:half])
    res_t = iso_t.predict(x[half:]) - y[half:]
    base_test = float(np.mean(np.abs(y[half:] - y[:half].mean())))
    mae_test = float(np.mean(np.abs(res_t)))
    knots_x = np.unique(iso.X_thresholds_ if hasattr(iso, "X_thresholds_") else x)
    kx = knots_x if len(knots_x) <= MAX_KNOTS else np.quantile(knots_x, np.linspace(0, 1, MAX_KNOTS))
    kx = np.unique(kx)
    skill = 1 - mae_test / base_test if base_test > 0 else float("nan")
    r = float(np.corrcoef(x, y)[0, 1])
    rho = float(spearmanr(x, y)[0])
    if skill < 0.3:
        verdict = f"AJUSTE POBRE: con corte temporal el error medio ({mae_test:.2f} m) apenas mejora al de predecir el promedio ({base_test:.2f} m); no usar para convertir caudal en nivel."
    elif mae_test > 0.5:
        verdict = f"AJUSTE MODERADO: error medio con corte temporal {mae_test:.2f} m (predecir el promedio daría {base_test:.2f} m); útil como tendencia, no como cifra de nivel."
    else:
        verdict = f"AJUSTE ACEPTABLE para perspectiva: error medio con corte temporal {mae_test:.2f} m (predecir el promedio daría {base_test:.2f} m); sigue siendo una estimación."
    return {
        "station_id": station_series["station_id"], "point_id": glofas_doc["point_id"], "kind": "evaluacion",
        "method": "Pares (nivel DMH del día t, caudal GloFAS del día t−lag); rezago elegido por máxima correlación de Spearman entre -5 y 60 días; ajuste isotónico creciente nivel = f(caudal) con extremos recortados al rango de entrenamiento; corte temporal 50/50 para el error fuera de muestra.",  # noqa: E501
        "overlap": {"from": ds[0], "to": ds[-1]}, "n": n,
        "pearson_r": round(r, 4), "spearman_rho": round(rho, 4), "best_lag_days": best, "lag_search": search,
        "fit": {
            "type": "isotonic",
            "discharge_m3s": [round(float(v), 1) for v in kx],
            "level_m": [round(float(v), 3) for v in iso.predict(kx)],
            "discharge_range_m3s": [round(float(x.min()), 1), round(float(x.max()), 1)],
        },
        "residual": {
            "mae_m": round(float(np.mean(np.abs(res))), 3), "rmse_m": round(float(np.sqrt(np.mean(res**2))), 3),
            "bias_m": round(float(np.mean(res)), 3), "mae_m_train_half": round(float(np.mean(np.abs(iso.predict(x[:half]) - y[:half]))), 3),
            "mae_m_test_half": round(mae_test, 3), "n_test": int(n - half),
        },  # fmt: skip
        "subperiods": [
            sp for sp in (
                _subperiod(level, q, "hasta 2025-05-31 (reanálisis consolidada)", "0000", REANALYSIS_END),
                _subperiod(level, q, "desde 2025-06-01 (archivo operativo)", "2025-06-01", "9999"),
            ) if sp
        ],  # fmt: skip
        "verdict": verdict,
        "limitations": [
            "Evaluación retrospectiva sobre el solapamiento disponible; el solapamiento incluye solo los días con nivel DMH publicado (anuarios 2021–2025 y acumulación diaria).",
            "La relación caudal-nivel real tiene histéresis y cambia con el lecho; el ajuste monótono la ignora. Fuera del rango de entrenamiento el ajuste se recorta (no extrapola).",
            "El caudal GloFAS es modelado y puede tener sesgo respecto del caudal real en la sección de la estación.",
            "No es un pronóstico: es una evaluación de si el caudal modelado sirve para estimar nivel.",
        ],
    }  # fmt: skip


def run_fits(paths: Paths) -> list[tuple[str, dict | None]]:
    out = []
    for gf in sorted((paths.published / "glofas").glob("*.json")):
        if gf.name.endswith(".forecast.json"):
            continue
        gdoc = read_json(gf)
        if not gdoc.get("station_id"):
            continue
        ser = read_json(paths.published / "series" / f"{gdoc['station_id']}.json")
        if not ser:
            continue
        res = fit_station(ser, gdoc)
        if res:
            write_validated(paths.published / "glofas-fit" / f"{gdoc['station_id']}.json", "glofas-fit", res)
        out.append((gdoc["station_id"], res))
    return out
