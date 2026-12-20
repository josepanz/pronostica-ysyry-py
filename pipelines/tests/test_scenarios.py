import json

import numpy as np
import pytest

from pronostica_pipelines.io import validate
from pronostica_pipelines.scenarios.build import is_main_river, seeds_from_geojson
from pronostica_pipelines.scenarios.connect import NODATA_LEVEL, aggregates, cell_area_km2, connect_level

pytestmark = pytest.mark.synthetic_fixture


def _seed_left(h, w):
    s = np.zeros((h, w), bool)
    s[:, 0] = True
    return s


def test_cubeta_aislada_no_se_inunda_hasta_superar_el_borde():
    # río (col 0) a 1 m; planicie a 2 m; borde (col 3) a 10 m; cubeta de 0 m detrás del borde.
    dem = np.array([[1, 2, 2, 10, 0, 0]] * 3, dtype="float32")
    lv = connect_level(dem, _seed_left(3, 6))
    assert list(lv[1]) == [1, 2, 2, 10, 10, 10]  # la cubeta recién se conecta al nivel del borde
    assert (lv[:, 4] > dem[:, 4]).all()


def test_conectividad_diagonal():
    # Único paso entre el río y la celda objetivo es diagonal; los vecinos ortogonales son altos.
    dem = np.full((3, 3), 50.0, dtype="float32")
    dem[0, 0] = 1  # semilla
    dem[1, 1] = 3  # paso diagonal
    dem[2, 2] = 2  # destino
    seeds = np.zeros((3, 3), bool)
    seeds[0, 0] = True
    lv = connect_level(dem, seeds)
    assert lv[1, 1] == 3 and lv[2, 2] == 3


def test_nodata_es_barrera_y_queda_marcado():
    dem = np.array([[1, np.nan, 2, 2]], dtype="float32")
    lv = connect_level(dem, np.array([[True, False, False, False]]))
    assert lv[0, 1] == NODATA_LEVEL
    assert lv[0, 2] == NODATA_LEVEL and lv[0, 3] == NODATA_LEVEL  # solo alcanzable cruzando el sin-dato
    dem2 = np.array([[1, -32767, 2]], dtype="float32")
    lv2 = connect_level(dem2, np.array([[True, False, False]]), nodata=-32767)
    assert lv2[0, 1] == NODATA_LEVEL and lv2[0, 2] == NODATA_LEVEL


def test_semilla_sin_dato_se_ignora_y_forma_distinta_falla():
    dem = np.array([[np.nan, 1]], dtype="float32")
    assert (connect_level(dem, np.array([[True, False]])) == NODATA_LEVEL).all()
    with pytest.raises(ValueError):
        connect_level(dem, np.zeros((2, 2), bool))


def test_coincide_con_relajacion_por_fuerza_bruta():
    rng = np.random.default_rng(7)
    dem = rng.uniform(0, 20, (12, 15)).astype("float32")
    dem[rng.random(dem.shape) < 0.08] = np.nan
    seeds = np.zeros(dem.shape, bool)
    seeds[5, 0] = seeds[0, 7] = True
    seeds &= ~np.isnan(dem)
    got = connect_level(dem, seeds)
    # Relajación: nivel[c] = max(elev[c], min(nivel[vecinos])) hasta converger.
    lv = np.where(seeds, dem, np.inf).astype("float64")
    for _ in range(500):
        new = lv.copy()
        for y in range(dem.shape[0]):
            for x in range(dem.shape[1]):
                if np.isnan(dem[y, x]) or seeds[y, x]:
                    continue
                nb = [lv[j, i] for j in range(max(0, y - 1), min(dem.shape[0], y + 2))
                      for i in range(max(0, x - 1), min(dem.shape[1], x + 2)) if (j, i) != (y, x)]  # fmt: skip
                new[y, x] = max(dem[y, x], min(nb))
        if np.array_equal(new, lv):
            break
        lv = new
    expected = np.where(np.isinf(lv), NODATA_LEVEL, lv).astype("float32")
    np.testing.assert_allclose(got, expected, rtol=0, atol=1e-5)


def test_agregados_monotonos_y_area_de_celda():
    lv = np.array([[1, 2, 3], [4, 5, NODATA_LEVEL]], dtype="float32")
    cotas, areas, cells = aggregates(lv, (-58.0, -26.0, -57.9997, -25.9998), 1.0, 5.0, 1.0)
    assert cotas == [1.0, 2.0, 3.0, 4.0, 5.0]
    assert cells == [1, 2, 3, 4, 5]
    assert areas == sorted(areas) and areas[0] > 0
    a = cell_area_km2(1000, 1000, (-58.0, -26.0, -57.0, -25.0))
    assert 0.010 < a[0] < 0.012  # 0,001° ≈ 111 m × 100 m ≈ 0,0111 km²


def test_semillas_solo_rio_paraguay():
    from rasterio.transform import from_origin

    line = {"type": "LineString", "coordinates": [[0.5, 4.5], [4.5, 4.5]]}
    other = {"type": "LineString", "coordinates": [[0.5, 0.5], [4.5, 0.5]]}
    fc = {"features": [
        {"type": "Feature", "properties": {"kind": "river", "name": "Río Paraguay"}, "geometry": line},
        {"type": "Feature", "properties": {"kind": "river", "name": "Arroyo Itay"}, "geometry": other},
        {"type": "Feature", "properties": {"kind": "stream", "name": "Paraguay"}, "geometry": other},
    ]}  # fmt: skip
    assert is_main_river({"kind": "river", "name": "Río Paraguay"})
    assert not is_main_river({"kind": "river"})
    mask, info = seeds_from_geojson(fc, (5, 5), from_origin(0, 5, 1, 1))
    assert mask[0].all() and not mask[4].any() and info["river_ways"] == 1


def test_manifest_publicado_cumple_contrato():
    from pronostica_pipelines.paths import Paths

    p = Paths().published / "scenarios" / "manifest.json"
    if not p.exists():
        pytest.skip("manifest de escenarios no generado")
    m = json.loads(p.read_text("utf-8"))
    validate("scenario-manifest", m)
    assert m["notice"].startswith("Escenario hipotético calculado solo con el relieve (DSM 30 m)")
    ar = m["aggregates"]["area_km2"]
    assert ar == sorted(ar)


def test_extrapolacion_lineal_exacta_y_banda_monotona():
    from pronostica_pipelines.scenarios.trend import extrapolate

    assert extrapolate([1.0, 2.0, 3.0], 2) == pytest.approx(5.0)
    assert extrapolate([5.0, 5.0], 10) == pytest.approx(5.0)
    with pytest.raises(ValueError):
        extrapolate([1.0], 1)


def test_backtest_serie_lineal_da_error_cero_y_serie_con_giro_ensancha():
    from datetime import date, timedelta

    from pronostica_pipelines.scenarios.trend import backtest, band_table

    d0 = date(2021, 1, 1)
    lineal = {d0 + timedelta(days=i): 0.1 * i for i in range(120)}
    err = backtest(lineal, 3, max_h=5)
    assert all(abs(e) < 1e-9 for es in err.values() for e in es) and len(err[1]) == 117
    ruidosa = {d0 + timedelta(days=i): 3 * np.sin(i / 9) + 0.05 * (i % 3) for i in range(400)}
    t = band_table(backtest(ruidosa, 7, max_h=10), min_samples=30)
    anchos = [r["p90"] - r["p10"] for r in t]
    assert anchos == sorted(anchos) and anchos[-1] > anchos[0] > 0
    assert all(r["p10"] <= r["p50"] <= r["p90"] for r in t)
    # huecos: una ventana con un día faltante no aporta muestras
    con_hueco = {k: v for k, v in lineal.items() if k != d0 + timedelta(days=50)}
    assert len(backtest(con_hueco, 3, max_h=1)[1]) < len(err[1])
    with pytest.raises(ValueError):
        band_table(backtest(lineal, 3, max_h=5), min_samples=500)


def test_trend_publicado_cumple_contrato():
    from pronostica_pipelines.paths import Paths

    p = Paths().published / "scenarios" / "trend-error-dmh-2000086218.json"
    if not p.exists():
        pytest.skip("trend-error no generado")
    m = json.loads(p.read_text("utf-8"))
    validate("trend-error", m)
    assert len(m["windows"]["7"]) == 14
    assert m["damped"]["phi"] in m["damped"]["phis_tested"]
    assert len(m["damped"]["bands"]) == 14
    assert m["damped"]["mae_by_phi"][str(m["damped"]["phi"])] == min(m["damped"]["mae_by_phi"].values())


def test_amortiguada_factor_y_eleccion_de_phi():
    from datetime import date, timedelta

    from pronostica_pipelines.scenarios.trend import (
        DAMPED_PHIS,
        backtest_damped,
        damped_block,
        damped_factor,
    )

    assert damped_factor(3, 1.0) == pytest.approx(3.0)
    assert damped_factor(2, 0.5) == pytest.approx(0.75)
    d0 = date(2021, 1, 1)
    # Serie lineal: la recta sin freno (φ=1) es exacta → error 0 y φ=1 gana.
    lineal = {d0 + timedelta(days=i): 0.1 * i for i in range(200)}
    assert all(abs(e) < 1e-9 for es in backtest_damped(lineal, 1.0, max_h=5).values() for e in es)
    assert damped_block(lineal)["phi"] == 1.0
    # Serie que se frena (saturación): un φ menor que 1 gana.
    osc = {d0 + timedelta(days=i): 3 * np.sin(i / 6) for i in range(500)}
    blk = damped_block(osc)
    assert blk["phi"] < 1.0 and blk["phi"] in DAMPED_PHIS
    assert blk["mae_by_phi"][str(blk["phi"])] == min(blk["mae_by_phi"].values())
    assert len(blk["bands"]) == 14
