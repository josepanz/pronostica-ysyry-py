"""Evaluación retrospectiva de baselines. Todos los datos son SINTÉTICOS (generados acá, `synthetic`)."""

import json
from datetime import date, timedelta

import numpy as np
import pytest

from pronostica_pipelines.forecast import conclusion
from pronostica_pipelines.forecast.evaluate import (
    HORIZONS,
    VALIDATION_DAYS,
    _metrics,
    _rows,
    evaluate_station,
    is_eligible,
    run_fold,
)
from pronostica_pipelines.forecast.models import (
    MAX_LAG,
    AutoRegressive,
    Frame,
    MovingAverage,
    RidgeLags,
    TrendPersistence,
    _features,
)
from pronostica_pipelines.paths import Paths


def synth_frame(n: int = 500, seed: int = 3, gap_at: int | None = None) -> Frame:
    rng = np.random.default_rng(seed)
    t = np.arange(n)
    y = 3 + 1.5 * np.sin(2 * np.pi * t / 365) + np.cumsum(rng.normal(0, 0.05, n))
    if gap_at is not None:
        y[gap_at] = np.nan
    return Frame(y=y, doy=(t % 365 + 1).astype(float))


def test_modelos_a_mano():
    f = Frame(y=np.array([1.0, 2.0, 3.0, 4.0]), doy=np.ones(4))
    idx = np.array([3])
    assert TrendPersistence(3).predict(f, idx, 2)[0] == pytest.approx(4 + 1.0 * 2)  # pendiente 1 m/día
    assert MovingAverage(3).predict(f, idx, 5)[0] == pytest.approx(3.0)
    ar = AutoRegressive(1)
    ar.coef = np.array([0.0, 0.5])
    assert ar.predict(f, idx, 2)[0] == pytest.approx(4 * 0.25)
    ar2 = AutoRegressive(2)
    ar2.coef = np.array([1.0, 0.5, 0.25])  # y' = 1 + .5 y0 + .25 y1
    assert ar2.predict(f, idx, 1)[0] == pytest.approx(1 + 0.5 * 4 + 0.25 * 3)
    assert ar2.predict(f, idx, 2)[0] == pytest.approx(1 + 0.5 * 3.75 + 0.25 * 4)


def test_filas_de_train_cronologicas():
    f = synth_frame()
    valid, fin = f.valid_input(), np.isfinite(f.y)
    m = 300
    v0 = m - VALIDATION_DAYS
    for h in HORIZONS:
        fit = _rows(valid, fin, h, v0, v0)
        val = _rows(valid, fin, h, m, m, origin_ge=v0)
        assert (fit + h < v0).all() and fit.max() < v0
        assert (val >= v0).all() and (val + h < m).all()
        assert fit.max() < val.min()  # el bloque de validación es posterior al de ajuste


def test_scaler_solo_con_train():
    f = synth_frame()
    valid, fin = f.valid_input(), np.isfinite(f.y)
    rows = {h: _rows(valid, fin, h, 200, 200) for h in HORIZONS}
    mdl = RidgeLags((1, 2, 3), 1.0).fit(f, rows)
    train_x = _features(f, rows[1], (1, 2, 3), seasonal=False)
    all_x = _features(f, np.arange(MAX_LAG, f.n), (1, 2, 3), seasonal=False)
    assert np.allclose(mdl.scalers[1].mean_, train_x.mean(axis=0))
    assert not np.allclose(mdl.scalers[1].mean_, all_x.mean(axis=0))


@pytest.mark.parametrize("model", ["persistence", "ridge_lags", "ar", "hist_gradient_boosting"])
def test_sin_fuga_del_futuro(model):
    """Cambiar datos posteriores a lo que el fold puede ver no altera ninguna predicción."""
    m, e = 300, 330
    a = synth_frame(520)
    y2 = a.y.copy()
    y2[e + 7 + 1 :] += 100.0  # más allá de la última verdad usada (origen e-1 + h 7)
    b = Frame(y=y2, doy=a.doy)
    pa, _, _ = run_fold(a, a.valid_input(), m, e, a.n, [model])
    pb, _, _ = run_fold(b, b.valid_input(), m, e, b.n, [model])
    assert pa.keys() == pb.keys()
    for k in pa:
        assert np.array_equal(pa[k]["pred"], pb[k]["pred"])
        assert np.array_equal(pa[k]["lo"], pb[k]["lo"], equal_nan=True)


def test_metricas_contra_valores_a_mano():
    d = {
        "pred": np.array([1.0, 2.0, 4.0]),
        "truth": np.array([1.5, 2.0, 3.0]),
        "y0": np.array([1.0, 1.0, 1.0]),
        "flood": np.array([False, False, True]),
        "lo": np.array([0.8, 1.9, 3.5]),
        "hi": np.array([1.2, 2.2, 3.9]),
    }
    r = _metrics("test", "x", 1, d, np.ones(3, bool), "all")
    assert r["mae"] == pytest.approx(0.5)  # (0.5+0+1)/3
    assert r["rmse"] == pytest.approx(np.sqrt((0.25 + 0 + 1) / 3), abs=1e-6)
    assert r["bias"] == pytest.approx(1 / 6, abs=1e-6)  # (-0.5+0+1)/3
    assert r["mase"] == pytest.approx(0.5 / ((0.5 + 1 + 2) / 3), abs=1e-6)
    assert r["n"] == 3
    assert r["coverage_p10_p90"] == pytest.approx(1 / 3, abs=1e-6)  # solo la 2.ª cae dentro
    c = _metrics("test", "x", 1, d, d["flood"], "crecida")
    assert (c["n"], c["mae"], c["bias"]) == (1, 1.0, 1.0)
    assert _metrics("test", "x", 1, d, np.zeros(3, bool), "normal") is None


def test_conteo_de_huecos():
    g, m, e = 310, 300, 330
    f = synth_frame(500, gap_at=g)
    _, _, sk = run_fold(f, f.valid_input(), m, e, f.n, ["persistence"])
    # orígenes con el hueco dentro de sus 28 días previos: g..e-1
    assert sk["missing_input"] == e - g
    # orígenes válidos g-h (h=1..7) cuya verdad es el día faltante
    assert sk["missing_truth"] == 7
    assert sk["beyond_period_end"] == 0
    # el hueco jamás se interpola: ningún par usa el día g como origen ni como verdad
    preds, _, _ = run_fold(f, f.valid_input(), m, e, f.n, ["persistence"])
    assert all(np.isfinite(d["truth"]).all() and np.isfinite(d["pred"]).all() for d in preds.values())
    # y el mismo conjunto de filas para cualquier modelo
    p2, _, _ = run_fold(f, f.valid_input(), m, e, f.n, ["persistence", "ar"])
    for h in HORIZONS:
        assert np.array_equal(p2[("persistence", h)]["truth"], p2[("ar", h)]["truth"])


def test_hgb_determinista():
    f = synth_frame(450)
    a, _, _ = run_fold(f, f.valid_input(), 330, 350, f.n, ["hist_gradient_boosting"])
    b, _, _ = run_fold(f, f.valid_input(), 330, 350, f.n, ["hist_gradient_boosting"])
    for k in a:
        assert np.array_equal(a[k]["pred"], b[k]["pred"])


def write_synth_station(root, sid="synth-1", gap: date | None = None):
    t0, t1 = date(2021, 1, 1), date(2025, 12, 31)
    rng = np.random.default_rng(7)
    n = (t1 - t0).days + 1
    y = 3 + 1.5 * np.sin(2 * np.pi * np.arange(n) / 365) + np.cumsum(rng.normal(0, 0.05, n))
    obs = [
        {"date": (t0 + timedelta(days=i)).isoformat(), "value": round(float(v), 2), "quality": "raw",
         "source_dataset": "synthetic", "raw_value": "x", "first_seen_at": "2026-01-01T00:00:00Z"}
        for i, v in enumerate(y)
        if gap is None or (t0 + timedelta(days=i)) != gap
    ]  # fmt: skip
    d = root / "data" / "published" / "v1" / "series"
    d.mkdir(parents=True)
    (d / f"{sid}.json").write_text(
        json.dumps({"station_id": sid, "unit": "m", "time_resolution": "P1D",
                    "timezone_original": "America/Asuncion", "observations": obs, "gaps": [], "revisions": []}),
        encoding="utf-8",
    )  # fmt: skip
    return Paths(root)


def test_evaluacion_completa_determinista_y_valida(tmp_path):
    from datetime import UTC, datetime

    from pronostica_pipelines.io import validate

    paths = write_synth_station(tmp_path, gap=date(2025, 6, 15))
    assert is_eligible(paths.published / "series" / "synth-1.json")
    now = datetime(2026, 1, 1, tzinfo=UTC)
    ids = ["persistence", "persistence_trend", "moving_average", "ridge_lags", "ar"]
    a = evaluate_station(paths, "synth-1", now, ids)
    b = evaluate_station(paths, "synth-1", now, ids)
    assert a == b
    validate("evaluation", a)
    assert a["test_period"] == {"start": "2025-01-01", "end": "2025-12-31"}
    per = {(s["period"], s["reason"]): s["count"] for s in a["skipped_origins"]}
    assert per[("test", "missing_input")] == 29  # 15-jun y los 28 días siguientes
    assert per[("test", "missing_truth")] == 7
    assert per[("backtest", "missing_input")] == 0
    # el backtest no usa verdades de 2025
    assert per[("backtest", "beyond_period_end")] == 28
    # mismas filas para todos los modelos en cada horizonte/subconjunto/período
    ns = {}
    for m in a["metrics"]:
        ns.setdefault((m["period"], m["horizon"], m["subset"]), set()).add(m["n"])
    assert all(len(v) == 1 for v in ns.values())
    # la persistencia tiene MASE 1 contra sí misma
    assert all(m["mase"] == 1.0 for m in a["metrics"] if m["model"] == "persistence")


def test_conclusion_por_reglas():
    assert conclusion.classify(0.5) == "mejora"
    assert conclusion.classify(1.0) == "equivalente"
    assert conclusion.classify(1.2) == "empeora"
    assert conclusion.classify(None) == "sin referencia"
    base = {"period": "test", "subset": "all", "horizon": 1, "coverage_p10_p90": 0.8, "n": 10}
    ms = [
        {**base, "model": "persistence", "mae": 0.2, "mase": 1.0},
        {**base, "model": "ar", "mae": 0.1, "mase": 0.5},
    ]
    txt = conclusion.build_conclusion(ms, "X", [1], "2025")
    assert "A 1 d el mejor modelo es AR" in txt and "Supera a la persistencia a 1 d." in txt
    ms[1]["mase"] = 1.3
    assert "Ningún modelo supera" in conclusion.build_conclusion(ms, "X", [1], "2025")
