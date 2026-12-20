"""Texto de conclusión generado por reglas fijas desde las métricas de test (nunca redactado a mano)."""

from __future__ import annotations

MODEL_LABEL = {
    "persistence": "persistencia",
    "persistence_trend": "persistencia con tendencia",
    "moving_average": "media móvil",
    "ridge_lags": "Ridge con rezagos",
    "ar": "AR",
    "hist_gradient_boosting": "HistGradientBoosting",
    "ridge_lags_capped": "Ridge con rezagos limitados",
    "ridge_diff_capped": "Ridge en diferencias",
    "ar_capped": "AR con rezagos limitados",
    "hgb_capped": "HistGradientBoosting con rezagos limitados",
    "hgb_diff_capped": "HistGradientBoosting en diferencias",
}
BETTER, WORSE = 0.95, 1.05  # umbrales fijos sobre MASE: <0,95 mejora; >1,05 empeora; entre medio, equivalente


def _fmt(x: float) -> str:
    return f"{x:.3f}".replace(".", ",")


def classify(mase: float | None) -> str:
    if mase is None:
        return "sin referencia"
    return "mejora" if mase < BETTER else "empeora" if mase > WORSE else "equivalente"


def build_conclusion(
    metrics: list[dict], station_name: str, horizons: list[int], test_year: str, max_lag: int | None = None
) -> str:
    rows = [m for m in metrics if m["period"] == "test" and m["subset"] == "all"]
    parts = [
        f"Evaluación retrospectiva en {station_name} sobre {test_year}"
        + (
            f", variante operativa con rezagos de hasta {max_lag} d y intervalos conformal"
            if max_lag
            else ", sin pronóstico operativo"
        )
        + ". "
        f"Se compara cada modelo con la persistencia (MASE = MAE del modelo ÷ MAE de la persistencia; "
        f"mejora si < {_fmt(BETTER)}, empeora si > {_fmt(WORSE)}, equivalente en el medio)."
    ]
    verdicts: dict[str, list[int]] = {"mejora": [], "equivalente": [], "empeora": []}
    for h in horizons:
        cand = [m for m in rows if m["horizon"] == h and m["model"] != "persistence"]
        if not cand:
            continue
        best = min(cand, key=lambda m: (m["mae"], m["model"]))
        v = classify(best["mase"])
        verdicts.setdefault(v, []).append(h)
        parts.append(
            f"A {h} d el mejor modelo es {MODEL_LABEL.get(best['model'], best['model'])} "
            f"(MAE {_fmt(best['mae'])} m, MASE {_fmt(best['mase']) if best['mase'] is not None else 'n/d'}): {v}."
        )
    if verdicts["mejora"]:
        parts.append("Supera a la persistencia a " + ", ".join(map(str, verdicts["mejora"])) + " d.")
    else:
        parts.append("Ningún modelo supera a la persistencia en ningún horizonte.")
    best_cov = [m for m in rows if m["coverage_p10_p90"] is not None and m["model"] != "persistence"]
    if best_cov:
        lo = min(m["coverage_p10_p90"] for m in best_cov)
        hi = max(m["coverage_p10_p90"] for m in best_cov)
        parts.append(
            f"La cobertura medida del intervalo p10–p90 (nominal 0,80) varía entre {_fmt(lo)} y {_fmt(hi)}."
        )
    fl = [m for m in metrics if m["period"] == "test" and m["subset"] == "crecida"]
    if fl:
        n = sum(m["n"] for m in fl if m["model"] == "persistence")
        parts.append(
            f"En crecida (nivel ≥ P90 del train) hay {n} casos origen–horizonte: leer esas métricas con cautela."
        )
    return " ".join(parts)
