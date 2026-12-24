"""Tablas generadas de la documentación, en español e inglés. Datos SINTÉTICOS."""

import importlib.util
from types import SimpleNamespace

from pronostica_pipelines.paths import REPO_ROOT

spec = importlib.util.spec_from_file_location(
    "build_forecast_docs", REPO_ROOT / "pipelines" / "scripts" / "build_forecast_docs.py"
)
docs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(docs)


def test_reason_en_translates_known_and_keeps_unknown():
    known = (
        "Nivel actual fuera del rango de entrenamiento (máx. entrenado 6,52 m; nivel en el origen 9,65 m)."
    )
    assert docs.reason_en(known) == (
        "Current level outside the training range (max. trained 6.52 m; level at the origin 9.65 m)."
    )
    assert docs.reason_en("Motivo nuevo.") == "Motivo nuevo."


def test_blocks_in_both_languages(monkeypatch):
    ev = {"protocol": {"max_lag": 5, "horizons_days": [1]}, "generated_at": "x", "data_sha256": "a" * 64}
    fc = {
        "origin_date": "2000-01-01",
        "status": "withheld",
        "withheld_reasons": ["Sin tramos continuos de entrenamiento suficientes."],
    }
    monkeypatch.setattr(docs, "_load", lambda paths: [("s", "Sintética", ev, fc)])
    monkeypatch.setattr(
        docs, "select_models", lambda ev: {1: {"model": "ar_capped", "mase": 0.5, "coverage_test": 0.8}}
    )
    monkeypatch.setattr(docs, "_test_mase", lambda ev, model, h: None)
    paths = SimpleNamespace()
    es, en = docs.forecasting_block(paths), docs.forecasting_block(paths, "en")
    assert "| 1 | AR con rezagos limitados | 0,500 | n/d | 0,800 | calibrado |" in es
    assert "| 1 | AR with limited lags | 0.500 | n/a | 0.800 | calibrated |" in en
    assert "Reasons: Not enough continuous training stretches." in en
    assert "| Sintética | 5 | 0,80 |" in docs.validation_block(paths)
    assert "| Sintética | 5 | 0.80 |" in docs.validation_block(paths, "en")
