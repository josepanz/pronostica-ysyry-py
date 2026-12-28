"""S34: estaciones vecinas — sin fuga de futuro, rezago físico, criterio de adopción y automáticas."""

import json
from datetime import date, timedelta

import numpy as np

from pronostica_pipelines.forecast import exog
from pronostica_pipelines.paths import Paths

N = 900
FIRST = date(2021, 1, 1)


def _data(lag: int = 5, seed: int = 1) -> exog.Data:
    rng = np.random.default_rng(seed)
    up = np.cumsum(rng.normal(0, 0.05, N + lag)) + 3
    y = up[:N].copy()  # el nivel de abajo repite al de arriba `lag` días después
    x = up[lag:]
    d = exog.Data(first=FIRST, y_obs=y, y_long=y.copy())
    d.x["arriba"] = x
    d.sources["arriba"] = exog.Source("arriba", "Arriba", "dmh")
    return d


def test_ffill_es_causal_y_con_tope():
    a = np.array([1.0, np.nan, np.nan, np.nan, np.nan, 2.0])
    out = exog.ffill(a, max_gap=3)
    assert out[1:4].tolist() == [1.0, 1.0, 1.0] and np.isnan(out[4]) and out[5] == 2.0


def test_delayed_atrasa_sin_mirar_adelante():
    out = exog.delayed(np.array([1.0, 2.0, 3.0]), 1)
    assert np.isnan(out[0]) and out[1:].tolist() == [1.0, 2.0]


def test_rasgos_no_ven_el_futuro():
    d = _data()
    base = exog.features(d, d.y_obs, ["arriba"], {"arriba": 5}, 2, diff=False)
    d2 = _data()
    d2.y_obs[501:] += 7
    d2.x["arriba"][501:] += 7
    cambiado = exog.features(d2, d2.y_obs, ["arriba"], {"arriba": 5}, 2, diff=False)
    np.testing.assert_allclose(base[:501], cambiado[:501])


def test_rezago_fisico_por_correlacion_solo_antes_del_corte():
    d = _data(lag=5)
    k, r = exog.travel_days(d, "arriba", long=False, until=FIRST + timedelta(days=600))
    assert k == 5 and r > 0.9
    d.x["arriba"][600:] = 0  # lo posterior al corte no influye
    assert exog.travel_days(d, "arriba", long=False, until=FIRST + timedelta(days=600))[0] == 5


def test_con_la_vecina_de_arriba_el_error_baja():
    d = _data(lag=5)
    F = exog.features(d, d.y_obs, ["arriba"], {"arriba": 5}, 3, diff=True)
    G = exog.features(d, d.y_obs, [], {}, 3, diff=True)
    inc = np.full(N, np.nan)
    inc[:-3] = d.y_obs[3:] - d.y_obs[:-3]
    err = {}
    for name, M in (("con", F), ("sin", G)):
        pred, _ = exog.fit_window("ridge_diff", M, inc, 700, 3)
        test = np.arange(700, N - 3)
        err[name] = np.abs(pred(M[test]) - inc[test]).mean()
    assert err["con"] < 0.5 * err["sin"]


def _row(mae, ref, cov=0.8, ref_cov=0.75, mase=0.7, n=365):
    return dict(mae=mae, ref_mae=ref, coverage=cov, ref_coverage=ref_cov, mase=mase, n=n, ref_n=365)


def test_adopta_solo_si_gana_en_backtest_y_test_sin_empeorar_cobertura():
    gana = {"backtest": _row(0.09, 0.10), "test": _row(0.09, 0.10)}
    assert exog.passes(gana)
    assert not exog.passes({**gana, "test": _row(0.11, 0.10)})
    assert not exog.passes({**gana, "backtest": _row(0.11, 0.10)})
    assert not exog.passes({**gana, "test": _row(0.09, 0.10, cov=0.60)})  # cobertura peor
    assert not exog.passes({**gana, "backtest": _row(0.09, 0.10, mase=0.96)})  # no le gana a la persistencia
    assert not exog.passes({**gana, "test": _row(0.09, 0.10, n=100)})  # casi no pudo pronosticar
    otro = {"backtest": _row(0.08, 0.10), "test": _row(0.095, 0.10)}
    assert exog.rank_adopted({"a": {1: gana}, "b": {1: otro}}, [1, 2]) == {1: ["b", "a"]}  # por backtest


def _paths(tmp_path, days: int):
    d = tmp_path / "data" / "published" / "v1" / "automaticas"
    d.mkdir(parents=True)
    obs = [{"date": (FIRST + timedelta(days=i)).isoformat(), "value": 1.0} for i in range(days)]
    from pronostica_pipelines.automaticas import load_config

    stations = [{"id": c["id"], "observations": obs} for c in load_config()]
    (d / "stations.json").write_text(json.dumps({"stations": stations}), encoding="utf-8")
    return Paths(tmp_path)


def test_automaticas_entran_solas_al_cumplir_el_umbral(tmp_path):
    paths = _paths(tmp_path, 364)
    assert exog.auto_eligible(paths, exog.ASUNCION_ID) == []
    assert exog.auto_eligible(paths, exog.ASUNCION_ID, min_days=364)  # umbral configurable
    ok = exog.auto_eligible(_paths(tmp_path / "b", 365), exog.ASUNCION_ID)
    assert ok and all(i.startswith("dmh-auto") for i in ok)
    groups = exog.build_groups(["dmh-2000086134"], "asuncion", rain=False, auto=ok)
    assert any(g.name == "automaticas" and g.sources == tuple(ok) for g in groups)
