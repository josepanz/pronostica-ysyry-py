"""Pronóstico operativo: salvaguardas, conformal, selección sin mirar el test y contrato.

Todos los datos son SINTÉTICOS (generados acá, `synthetic`).
"""

import copy
import json
from datetime import UTC, date, datetime, timedelta

import numpy as np
import pytest

from pronostica_pipelines.forecast.evaluate import (
    HORIZONS,
    _rows,
    conformal_bounds,
    continuous_tail,
    evaluate_station,
    operational_max_lag,
)
from pronostica_pipelines.forecast.models import Frame, RidgeLags, build_capped_grids
from pronostica_pipelines.forecast.operational import (
    build_forecast,
    is_calibrated,
    long_run_mask,
    run_forecasts,
    select_models,
    verify_archive,
)
from pronostica_pipelines.io import validate
from pronostica_pipelines.paths import Paths

L = 6
ORIGIN = date(2026, 12, 20)
NOW = datetime(2026, 12, 20, 12, tzinfo=UTC)


def synth_level(i: int) -> float:
    return 3 + 1.5 * np.sin(2 * np.pi * i / 365) + 0.1 * np.sin(i / 3.0)


def write_series(root, sid="s-1", tail_len=15, tail_offset=0.0, tail_gap: int | None = None, tail_end=ORIGIN):
    """2021-01-01..2025-12-31 continuo + una cola reciente de `tail_len` días que termina en `tail_end`."""
    t0 = date(2021, 1, 1)
    days = [t0 + timedelta(days=i) for i in range((date(2025, 12, 31) - t0).days + 1)]
    vals = [synth_level(i) for i in range(len(days))]
    tail_days = [tail_end - timedelta(days=k) for k in range(tail_len - 1, -1, -1)]
    if tail_gap is not None:
        tail_days.pop(tail_gap)
    days += tail_days
    vals += [3 + tail_offset + 0.02 * k for k in range(len(tail_days))]
    obs = [
        {"date": d.isoformat(), "value": round(float(v), 3), "quality": "raw", "source_dataset": "synthetic",
         "raw_value": "x", "first_seen_at": "2026-01-01T00:00:00Z"}
        for d, v in zip(days, vals, strict=True)
    ]  # fmt: skip
    d = root / "data" / "published" / "v1" / "series"
    d.mkdir(parents=True, exist_ok=True)
    p = d / f"{sid}.json"
    p.write_text(
        json.dumps({"station_id": sid, "unit": "m", "time_resolution": "P1D", "timezone_original": "America/Asuncion",
                    "observations": obs, "gaps": [], "revisions": []}),
        encoding="utf-8",
    )  # fmt: skip
    return Paths(root), p


def fake_eval(mase: dict[int, float] | None = None, cov: float = 0.8, test_mae: float = 9.9) -> dict:
    mase = mase or {}
    metrics = []
    for h in HORIZONS:
        for period in ("backtest", "test"):
            metrics.append({
                "period": period, "model": "ridge_lags_capped", "horizon": h, "subset": "all",
                "mae": 0.1 if period == "backtest" else test_mae, "rmse": 0.1, "bias": 0.0,
                "mase": mase.get(h, 0.5), "n": 100, "coverage_p10_p90": cov if period == "test" else None,
            })  # fmt: skip
        metrics.append({
            "period": "backtest", "model": "persistence", "horizon": h, "subset": "all", "mae": 0.3, "rmse": 0.3,
            "bias": 0.0, "mase": 1.0, "n": 100, "coverage_p10_p90": None,
        })  # fmt: skip
    return {
        "protocol": {"horizons_days": HORIZONS, "max_lag": L, "interval": {"nominal_coverage": 0.8}},
        "metrics": metrics,
        "data_sha256": "ab" * 32,
    }


# ---------- conformal ----------


def test_conformal_rangos_a_mano():
    r = np.arange(1.0, 100.0)  # n = 99 → (n+1)·0.1 = 10 ; (n+1)·0.9 = 90
    assert conformal_bounds(r) == (10.0, 90.0)
    lo, hi = conformal_bounds(np.arange(1.0, 40.0))  # n = 39 → floor(4.0)=4 ; ceil(36.0)=36
    assert (lo, hi) == (4.0, 36.0)
    assert np.isnan(conformal_bounds(np.arange(10.0))[0])  # muestra chica → sin intervalo


def test_conformal_cobertura_en_datos_sinteticos_marcados():
    """synthetic: residuos iid N(0, σ) → cobertura ≈ 0,80 con calibración finita."""
    rng = np.random.default_rng(11)
    covs = []
    for _ in range(40):
        lo, hi = conformal_bounds(rng.normal(0, 0.3, 150))
        test = rng.normal(0, 0.3, 5000)
        covs.append(((test >= lo) & (test <= hi)).mean())
    assert abs(np.mean(covs) - 0.8) < 0.02  # promedio; la corrección de muestra finita evita subcubrir


def test_conformal_corrige_muestra_finita():
    """Con n chico el rango superior sube (ceil) y el inferior baja (floor): más ancho que el cuantil crudo."""
    rng = np.random.default_rng(2)
    r = rng.normal(0, 1, 59)
    lo, hi = conformal_bounds(r)
    assert lo <= np.quantile(r, 0.10) + 1e-12 and hi >= np.quantile(r, 0.90) - 1e-12


def test_calibrado_con_tolerancia():
    assert is_calibrated(0.75) and is_calibrated(0.85) and is_calibrated(0.8)
    assert not is_calibrated(0.74) and not is_calibrated(0.86) and not is_calibrated(None)


# ---------- selección de modelo ----------


def test_eleccion_de_modelo_no_mira_el_test():
    ev = fake_eval()
    base = select_models(ev)
    ev2 = copy.deepcopy(ev)
    for m in ev2["metrics"]:
        if m["period"] == "test":
            m["mae"] = 0.0001 if m["model"] == "persistence" else 50.0
            m["mase"] = 0.01
    ev2["metrics"] += [
        {"period": "test", "model": "persistence", "horizon": h, "subset": "all", "mae": 0.0, "rmse": 0.0,
         "bias": 0.0, "mase": 0.0, "n": 1, "coverage_p10_p90": None}
        for h in HORIZONS
    ]  # fmt: skip
    chosen = {h: s["model"] for h, s in select_models(ev2).items()}
    assert chosen == {h: s["model"] for h, s in base.items()} == {h: "ridge_lags_capped" for h in HORIZONS}
    # en cambio, si cambia el backtest, la elección cambia
    for m in ev2["metrics"]:
        if m["period"] == "backtest" and m["model"] == "persistence":
            m["mae"] = 0.01
    assert select_models(ev2)[1]["model"] == "persistence"


# ---------- modelos limitados y en diferencias ----------


def test_grillas_respetan_el_tope_de_rezagos():
    for cap in (3, 5, 10, 14):
        for mid, (_, grid) in build_capped_grids(cap).items():
            for p in grid:
                assert all(x <= cap for x in p.get("lags", ())), (mid, cap, p)
                assert p.get("p", 0) <= cap and p.get("k", 0) <= cap and p.get("w", 0) <= cap
    with pytest.raises(ValueError):
        build_capped_grids(2)


def test_variante_en_diferencias_no_depende_del_nivel_absoluto():
    rng = np.random.default_rng(5)
    y = 3 + np.cumsum(rng.normal(0, 0.1, 400))
    f1, f2 = Frame(y=y, doy=np.ones(400)), Frame(y=y + 7.0, doy=np.ones(400))
    v = f1.valid_input(6)
    fin = np.isfinite(y)
    rows = {h: _rows(v, fin, h, 300, 300) for h in HORIZONS}
    idx = np.arange(320, 340)
    # se entrena con el nivel original y se predice con la misma serie corrida +7 m (nivel nunca visto)
    diff = RidgeLags((1, 2, 3), 1.0, level=False).fit(f1, rows)
    assert np.allclose(diff.predict(f1, idx, 3) - f1.y[idx], diff.predict(f2, idx, 3) - f2.y[idx])
    lvl = RidgeLags((1, 2, 3), 1.0, level=True).fit(f1, rows)  # la variante con nivel sí lo ve
    assert not np.allclose(lvl.predict(f1, idx, 3) - f1.y[idx], lvl.predict(f2, idx, 3) - f2.y[idx])


def test_evaluacion_operativa_valida_y_determinista(tmp_path):
    paths, p = write_series(tmp_path, tail_len=12)
    assert continuous_tail(p) == 12 and operational_max_lag(p) == 11 and operational_max_lag(p, cap=6) == 6
    ids = ["persistence", "ridge_diff_capped", "ar_capped"]
    now = datetime(2027, 1, 1, tzinfo=UTC)
    a = evaluate_station(paths, "s-1", now, ids, max_lag=6)
    b = evaluate_station(paths, "s-1", now, ids, max_lag=6)
    assert a == b
    validate("evaluation", a)
    assert a["protocol"]["max_lag"] == 6 and a["protocol"]["data_cutoff"] == "2025-12-31"
    assert a["protocol"]["interval"]["method"].startswith("conformal")
    cands = [c for m in a["models"] for c in m["params"]["candidates"]]
    assert all(x <= 6 for c in cands for x in c.get("lags", ()))
    # intervalos conformal con cobertura medible
    assert any(m["coverage_p10_p90"] is not None for m in a["metrics"] if m["period"] == "test")


# ---------- salvaguardas ----------


def forecast(tmp_path, ev=None, now=NOW, **kw):
    paths, p = write_series(tmp_path, **kw)
    return build_forecast(ev or fake_eval(), p, "s-1", now)


def test_publica_cuando_todo_en_orden(tmp_path):
    fc = forecast(tmp_path)
    validate("forecast", fc)
    assert fc["status"] == "published" and fc["withheld_reasons"] == []
    assert [v["lead_days"] for v in fc["values"]] == HORIZONS
    assert fc["origin_date"] == "2026-12-20" and fc["values"][0]["valid_date"] == "2026-12-21"
    assert all(v["p10"] <= v["p50"] <= v["p90"] for v in fc["values"])
    assert fc["training_period"] == {"start": "2021-01-01", "end": "2025-12-31"}  # la cola corta no entrena
    assert fc["guards"]["window_continuous"] == {"ok": True, "required_days": L + 1, "observed_days": 15}


def test_salvaguarda_a_nivel_fuera_de_rango(tmp_path):
    fc = forecast(tmp_path, tail_offset=8.0)  # el nivel de la serie de entrenamiento llega a ~4,5 m
    validate("forecast", fc)
    assert fc["status"] == "withheld" and fc["values"] == []
    assert any("fuera del rango de entrenamiento (máx. entrenado" in r for r in fc["withheld_reasons"])
    g = fc["guards"]["level_in_range"]
    assert g["ok"] is False and g["origin_level"] > g["train_max"]
    assert fc["model_id"] is None


def test_salvaguarda_a_margen_del_10_por_ciento(tmp_path):
    paths, p = write_series(tmp_path)
    full = json.loads(p.read_text("utf-8"))
    train = [o["value"] for o in full["observations"] if o["date"] <= "2025-12-31"]
    rng_ = max(train) - min(train)
    just_in = build_forecast(
        fake_eval(),
        write_series(tmp_path / "a", tail_offset=max(train) + 0.09 * rng_ - 3 - 0.28)[1],
        "s",
        NOW,
    )
    just_out = build_forecast(
        fake_eval(),
        write_series(tmp_path / "b", tail_offset=max(train) + 0.12 * rng_ - 3 - 0.28)[1],
        "s",
        NOW,
    )
    assert just_in["guards"]["level_in_range"]["ok"] and not just_out["guards"]["level_in_range"]["ok"]


def test_salvaguarda_b_ventana_con_huecos(tmp_path):
    fc = forecast(tmp_path, tail_gap=10)  # hueco a 4 días del origen: quedan 4 días continuos < L+1
    assert fc["status"] == "withheld" and fc["values"] == []
    assert any("Ventana de entrada con huecos" in r for r in fc["withheld_reasons"])
    assert fc["guards"]["window_continuous"]["ok"] is False


def test_salvaguarda_c_mase_por_horizonte(tmp_path):
    fc = forecast(tmp_path, ev=fake_eval({3: 0.95, 7: 1.2}))
    assert fc["status"] == "published"
    assert [v["lead_days"] for v in fc["values"]] == [1, 2, 4, 5, 6]
    assert {w["lead_days"] for w in fc["guards"]["horizons_withheld"]} == {3, 7}
    assert any("MASE" in r for r in fc["withheld_reasons"])
    validate("forecast", fc)
    todo = forecast(tmp_path / "x", ev=fake_eval({h: 1.0 for h in HORIZONS}))
    assert todo["status"] == "withheld" and todo["values"] == []


def test_salvaguarda_d_observacion_vieja(tmp_path):
    fc = forecast(tmp_path, now=NOW + timedelta(days=3))
    assert fc["status"] == "withheld" and fc["values"] == []
    assert any("hace 3 días" in r for r in fc["withheld_reasons"])
    assert (
        forecast(tmp_path / "ok", now=NOW + timedelta(days=2))["status"] == "published"
    )  # 2 días: permitido


def test_intervalo_no_calibrado_se_marca(tmp_path):
    fc = forecast(tmp_path, ev=fake_eval(cov=0.62))
    assert fc["status"] == "published" and not any(v["interval_calibrated"] for v in fc["values"])
    assert all(v["interval_calibrated"] for v in forecast(tmp_path / "ok", ev=fake_eval(cov=0.8))["values"])


def test_long_run_mask():
    y = np.array([1.0] * 5 + [np.nan] + [2.0] * 3)
    assert long_run_mask(y, 5).tolist() == [True] * 5 + [False] * 4


# ---------- ejecución, archivo y verificación ----------


def test_run_forecasts_archiva_y_verifica(tmp_path):
    paths, p = write_series(tmp_path)
    evd = paths.published / "evaluation"
    evd.mkdir(parents=True)
    (evd / "s-1.operational.json").write_text(json.dumps(fake_eval()), encoding="utf-8")
    out = run_forecasts(paths, NOW)
    assert [f["status"] for f in out] == ["published"]
    d = paths.published / "forecasts" / "s-1"
    assert (d / "latest.json").exists() and (d / "2026-12-20.json").exists()
    validate("forecast", json.loads((d / "latest.json").read_text("utf-8")))
    # llegan 3 observaciones reales (días 21..23): se agrega la verificación al archivo
    s = json.loads(p.read_text("utf-8"))
    for k, v in ((1, 3.30), (2, 3.34), (3, 3.80)):
        s["observations"].append({"date": (ORIGIN + timedelta(days=k)).isoformat(), "value": v, "quality": "raw",
                                  "source_dataset": "synthetic", "raw_value": "x", "first_seen_at": "2026-12-24T00:00:00Z"})  # fmt: skip
    p.write_text(json.dumps(s), encoding="utf-8")
    assert verify_archive(paths, "s-1", NOW + timedelta(days=4)) == 1
    arch = json.loads((d / "2026-12-20.json").read_text("utf-8"))
    validate("forecast", arch)
    v = arch["verification"]
    assert v["complete"] is False and [i["lead_days"] for i in v["items"]] == [1, 2, 3]
    first = arch["values"][0]
    assert v["items"][0]["error"] == pytest.approx(first["p50"] - 3.30, abs=1e-3)
    assert v["items"][0]["inside_interval"] == (first["p10"] <= 3.30 <= first["p90"])
    assert verify_archive(paths, "s-1", NOW + timedelta(days=5)) == 0  # idempotente


def test_retenido_no_se_archiva(tmp_path):
    paths, _ = write_series(tmp_path, tail_offset=8.0)
    evd = paths.published / "evaluation"
    evd.mkdir(parents=True)
    (evd / "s-1.operational.json").write_text(json.dumps(fake_eval()), encoding="utf-8")
    out = run_forecasts(paths, NOW)
    assert out[0]["status"] == "withheld"
    assert [x.name for x in (paths.published / "forecasts" / "s-1").iterdir()] == ["latest.json"]


def test_contrato_rechaza_claves_extra(tmp_path):
    from pronostica_pipelines.io import ContractError

    fc = forecast(tmp_path)
    validate("forecast", fc)
    with pytest.raises(ContractError):
        validate("forecast", {**fc, "extra": 1})
    bad = copy.deepcopy(fc)
    bad["status"] = "maybe"
    with pytest.raises(ContractError):
        validate("forecast", bad)
