"""S24: perfil del río entre estaciones, calibración con agua observada, quemado de cauces, calles y agua óptica."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest
from rasterio.transform import from_origin

from pronostica_pipelines.flood import calibrate as C
from pronostica_pipelines.flood import optical, roads, terrain
from pronostica_pipelines.flood import profile as P
from pronostica_pipelines.io import validate
from pronostica_pipelines.scenarios.connect import NODATA_LEVEL, connect_level

REPO = Path(__file__).resolve().parents[2]
PUB = REPO / "data" / "published" / "v1"


# ---------------------------------------------------------------- perfil


def test_regress_recupera_la_relacion_entre_escalas():
    x = np.linspace(0, 9, 200)
    y = 0.6 + 0.9 * x + np.random.default_rng(1).normal(0, 0.05, 200)
    r = P.regress(list(x), list(y))
    assert r.a == pytest.approx(0.6, abs=0.05)
    assert r.b == pytest.approx(0.9, abs=0.02)
    assert 0.03 < r.sigma < 0.08


def test_regress_con_pocos_dias_falla_en_vez_de_inventar():
    with pytest.raises(ValueError):
        P.regress([1.0] * 10, [2.0] * 10)


def test_cero_estimado_con_la_cadena_de_supuestos():
    reg = P.Regression(a=1.18, b=0.787, sigma=0.52, n=1800)
    # DEM aplana el agua a 66,5 m en la estación; en Asunción el DEM dice 54,0 y el cero medido es 54,04 → L_A0 = −0,04
    zero, sigma = P.estimate_zero(66.5, 54.0, 54.04, reg)
    assert zero == pytest.approx(66.5 - (1.18 + 0.787 * -0.04), abs=0.01)
    assert 1.1 < sigma < 1.4  # incertidumbre ~±1,2 m, dominada por la época del DEM


def test_perfil_monotono_no_decreciente_hacia_el_norte():
    lats = np.array([-26.0, -25.9, -25.5, -25.4, -25.0, -24.9])
    z = np.array([50.0, 50.5, 54.0, 53.0, 56.0, 57.0])  # un valor «ruidoso» (53 después de 54)
    plat, pz = P.monotone_profile(lats, z, bin_deg=0.1)
    assert all(b >= a for a, b in zip(pz[:-1], pz[1:], strict=True))


KNOTS = [P.Knot(lat=-25.28, z=62.1, d=54.0), P.Knot(lat=-24.45, z=67.9, d=60.0)]
PROF_LAT = [-25.3, -25.2, -25.0, -24.8, -24.45]
PROF_Z = [54.0, 54.0, 55.0, 58.0, 60.0]


def test_superficie_en_las_estaciones_y_fuera_de_ellas():
    assert P.surface_at(-25.28, KNOTS, PROF_LAT, PROF_Z) == pytest.approx(62.1)
    assert P.surface_at(-24.45, KNOTS, PROF_LAT, PROF_Z) == pytest.approx(67.9)
    assert P.surface_at(-26.5, KNOTS, PROF_LAT, PROF_Z) == pytest.approx(62.1)  # al sur: cota del extremo
    assert P.surface_at(-23.0, KNOTS, PROF_LAT, PROF_Z) == pytest.approx(67.9)


def test_entre_estaciones_la_caida_sigue_el_perfil_del_dem():
    # a −25,0 el DEM ya subió 1 de 6 m: el agua sube 1/6 del tramo aunque la latitud vaya por el 34 %
    z = P.surface_at(-25.0, KNOTS, PROF_LAT, PROF_Z)
    assert z == pytest.approx(62.1 + (67.9 - 62.1) / 6)
    lin = 62.1 + (67.9 - 62.1) * (-25.0 + 25.28) / (-24.45 + 25.28)
    assert z < lin


def test_si_el_dem_no_distingue_el_tramo_se_interpola_lineal():
    k = [P.Knot(lat=-25.28, z=62.1, d=54.0), P.Knot(lat=-25.5 + 0.0, z=61.7, d=54.0)]
    z = P.surface_at(-25.39, k, PROF_LAT, PROF_Z)
    assert z == pytest.approx((62.1 + 61.7) / 2, abs=0.01)


def test_perfil_publicado_cumple_el_contrato_y_es_coherente():
    data = json.loads((PUB / "scenarios" / "water-profile.json").read_text("utf-8"))
    validate("water-profile", data)
    gs = {g["station_id"]: g for g in data["gauges"]}
    a = gs["dmh-2000086218"]
    assert a["zero_msnm"] == 54.04 and a["is_anchor"]
    assert all(
        g["zero_sigma_m"] >= 1.0 for g in data["gauges"] if not g["is_anchor"]
    )  # nunca se aparenta precisión
    # la superficie baja hacia el sur: con el mismo nivel en Asunción, más al norte el agua está más alta
    north = [g for g in data["gauges"] if g["lat"] > a["lat"] and not g["is_anchor"]]
    assert north and all(g["zero_msnm"] > a["zero_msnm"] for g in north)


# ---------------------------------------------------------------- calibración


def test_acuerdo_iou_acierto_y_falsa_alarma():
    obs = np.zeros((10, 10), bool)
    obs[:5] = True
    sim = np.zeros((10, 10), bool)
    sim[:7] = True
    a = C.agreement(sim, obs, np.ones((10, 10), bool))
    assert a.iou == pytest.approx(50 / 70)
    assert a.hit_rate == 1.0
    assert a.false_alarm == pytest.approx(20 / 70)
    # el dominio recorta
    dom = np.zeros((10, 10), bool)
    dom[:5] = True
    assert C.agreement(sim, obs, dom).false_alarm == 0.0


def test_simulacion_usa_la_cota_de_cada_fila_mas_el_desvio():
    conn = np.array([[60.0, 61.0], [60.0, 61.0]], dtype="float32")
    sim = C.simulate(conn, np.array([60.5, 61.5]), 0.0)
    assert sim.tolist() == [[True, False], [True, True]]
    assert C.simulate(conn, np.array([60.5, 61.5]), 0.6).tolist() == [[True, True], [True, True]]
    conn[0, 0] = NODATA_LEVEL
    assert not C.simulate(conn, np.array([60.5, 61.5]), 0.0)[0, 0]


def test_ajuste_de_desvio_recupera_un_sesgo_conocido():
    rng = np.random.default_rng(0)
    elev = rng.uniform(50, 70, (60, 60)).astype("float32")
    seeds = np.zeros_like(elev, bool)
    seeds[:, 0] = True
    conn = connect_level(np.where(seeds, 50.0, elev), seeds)
    surface = np.full(60, 62.0)
    obs = C.simulate(conn, surface, -1.5)  # el «agua real» está 1,5 m más baja que la cota nominal
    off, a = C.fit_offset(conn, surface, obs, np.ones_like(obs), grid=np.arange(-3, 1.01, 0.25))
    assert off == pytest.approx(-1.5, abs=0.25)
    assert a.iou > 0.97


def test_resumen_de_desvios_es_robusto_a_un_valor_atipico():
    s = C.summarize_offsets([-1.5, -1.5, -1.75, -1.25, -1.5, 3.0])
    assert s["median_m"] == pytest.approx(-1.5)
    assert s["robust_sd_m"] < 0.5 and s["max_m"] == 3.0


def test_calibracion_publicada_cumple_el_contrato_y_dice_sus_limites():
    cal = json.loads((PUB / "scenarios" / "flood-calibration.json").read_text("utf-8"))
    validate("flood-calibration", cal)
    sel = cal["selected"]
    assert sel["terrain"] == "fabdem" and sel["n_passes"] >= 5
    assert sel["bias_range_m"][0] <= sel["bias_m"] <= sel["bias_range_m"][1]
    assert any(
        "no ven agua" in x or "no ve agua" in x or "bajo edificios" in x
        for x in cal["limitations"] + [cal["notice"]]
    )
    assert (
        "dsm|burn0|old" in cal["options"] and "fabdem|burn0|profile" in cal["options"]
    )  # el «antes» y el «después» están


# ---------------------------------------------------------------- quemado de cauces


def _grid():
    t = from_origin(-57.5, -25.0, 1 / 3600, 1 / 3600)
    elev = np.full((20, 20), 60.0, dtype="float32")
    elev[:, 0] = 54.0  # río
    elev[:, 9] = 63.0  # terraplén de una calle que cruza el arroyo
    return t, elev


def _line(kind: str, row: int, t):
    y = t.f + t.e * (row + 0.5)
    return {
        "type": "Feature",
        "properties": {"kind": kind},
        "geometry": {"type": "LineString", "coordinates": [[t.c + t.a * 0.2, y], [t.c + t.a * 19.8, y]]},
    }


def test_quemar_un_arroyo_lo_conecta_por_debajo_del_terraplen():
    t, elev = _grid()
    seeds = np.zeros(elev.shape, bool)
    seeds[:, 0] = True
    before = connect_level(elev, seeds)
    assert before[5, 15] == pytest.approx(63.0)  # detrás del terraplén
    burnt, n = terrain.burn_streams(elev, [_line("stream", 5, t)], t, 5.0, skip=seeds)
    assert n >= 19
    after = connect_level(burnt, seeds)
    assert after[5, 15] == pytest.approx(58.0)  # el arroyo quemado pasa por debajo: se conecta a 58, no a 63
    assert after[5, 15] < before[5, 15]
    assert after[12, 15] == pytest.approx(
        60.0
    )  # el agua que entró por el arroyo moja el resto del terreno de ese lado (60 m)


def test_quemado_cero_o_sin_cauces_no_cambia_nada_y_las_semillas_no_se_tocan():
    t, elev = _grid()
    seeds = np.zeros(elev.shape, bool)
    seeds[:, 0] = True
    same, n = terrain.burn_streams(elev, [_line("stream", 5, t)], t, 0.0)
    assert n == 0 and np.array_equal(same, elev)
    other, n2 = terrain.burn_streams(elev, [_line("ditch", 5, t)], t, 5.0)  # las zanjas no se queman
    assert n2 == 0 and np.array_equal(other, elev)
    burnt, _ = terrain.burn_streams(elev, [_line("stream", 5, t)], t, 5.0, skip=seeds)
    assert burnt[5, 0] == 54.0


def test_url_de_fabdem_por_tesela():
    assert terrain.fabdem_tile_url(-26, -58).endswith("/S30W060-S20W050_FABDEM_V1-2/S26W058_FABDEM_V1-2.tif")


# ---------------------------------------------------------------- calles


def test_calles_se_densifican_y_guardan_el_nivel_de_conexion():
    connect = np.full((100, 100), 60.0, dtype="float32")
    bbox = (-57.5, -25.1, -57.4, -25.0)
    raw = {
        "elements": [
            {
                "type": "way",
                "id": 1,
                "tags": {"highway": "residential", "name": "Calle A"},
                "geometry": [{"lon": -57.49, "lat": -25.05}, {"lon": -57.48, "lat": -25.05}],
            },
            {
                "type": "way",
                "id": 2,
                "tags": {"highway": "primary", "bridge": "yes"},
                "geometry": [{"lon": -57.49, "lat": -25.06}, {"lon": -57.48, "lat": -25.06}],
            },
            {
                "type": "way",
                "id": 3,
                "tags": {"highway": "footway"},
                "geometry": [{"lon": -57.49, "lat": -25.07}, {"lon": -57.48, "lat": -25.07}],
            },
        ]
    }
    out = roads.build_roads(raw, connect, bbox, NODATA_LEVEL)
    ids = [w["id"] for w in out["ways"]]
    assert ids == [
        2,
        1,
    ]  # solo calles; ordenadas por clase (primary antes que residential); el sendero se descarta
    w1 = next(w for w in out["ways"] if w["id"] == 1)
    assert len(w1["p"]) >= 10 and set(w1["l"]) == {600}  # 60,0 m → 600 dm, vértice cada ≤ 60 m
    assert next(w for w in out["ways"] if w["id"] == 2)["b"] == 1  # puente marcado


def test_calles_que_nunca_se_mojan_no_se_publican():
    connect = np.full((10, 10), 80.0, dtype="float32")
    raw = {
        "elements": [
            {
                "type": "way",
                "id": 9,
                "tags": {"highway": "residential"},
                "geometry": [{"lon": -57.49, "lat": -25.01}, {"lon": -57.48, "lat": -25.01}],
            }
        ]
    }
    out = roads.build_roads(raw, connect, (-57.5, -25.1, -57.4, -25.0), NODATA_LEVEL)
    assert out["ways"] == [] and out["dropped_never_flooded"] == 1


def test_calles_publicadas_cumplen_el_contrato():
    data = json.loads((PUB / "roads" / "pilot-roads.json").read_text("utf-8"))
    validate("pilot-roads", data)
    m = json.loads((PUB / "scenarios" / "manifest.json").read_text("utf-8"))
    assert data["terrain_sha256"] == m["file"]["sha256"]
    assert data["ways"] and all(len(w["p"]) == len(w["l"]) for w in data["ways"])


# ---------------------------------------------------------------- óptico


def test_mndwi_agua_nubes_y_sombras():
    green = np.array([[1000.0, 1000.0, 1000.0, 1000.0]])
    swir = np.array([[300.0, 1800.0, 300.0, 300.0]])
    scl = np.array([[6, 4, 9, 3]])  # agua, vegetación, nube alta, sombra
    out = optical.classify(green, swir, scl)
    assert out.tolist() == [[1, 0, optical.NODATA, optical.NODATA]]


def test_manifiesto_de_escenarios_publicado_cumple_el_contrato_con_terreno_y_calibracion():
    m = json.loads((PUB / "scenarios" / "manifest.json").read_text("utf-8"))
    validate("scenario-manifest", m)
    assert m["terrain"]["license"] == "CC BY-NC-SA 4.0"
    assert "fabdem" in m["dem_source"]["path"]
    assert m["calibration"]["n_passes"] >= 5


def test_calles_en_hondonadas_se_publican_aunque_el_rio_nunca_las_moje():
    connect = np.full((10, 10), 80.0, dtype="float32")  # terreno alto: el río no llega
    bbox = (-57.5, -25.1, -57.4, -25.0)
    raw = {
        "elements": [
            {
                "type": "way",
                "id": 9,
                "tags": {"highway": "residential"},
                "geometry": [{"lon": -57.49, "lat": -25.01}, {"lon": -57.48, "lat": -25.01}],
            },
            {
                "type": "way",
                "id": 10,
                "tags": {"highway": "residential"},
                "geometry": [{"lon": -57.41, "lat": -25.09}, {"lon": -57.42, "lat": -25.09}],
            },
        ]
    }
    hollow = np.zeros((10, 10), bool)
    hollow[1, 1] = True  # cerca de la calle 9
    out = roads.build_roads(raw, connect, bbox, NODATA_LEVEL, pluvial_keep=hollow)
    assert [w["id"] for w in out["ways"]] == [9]
    assert out["dropped_never_flooded"] == 1


def test_incertidumbre_del_peor_caso_se_conserva_en_2_5_m():
    """El ámbar no se achica con la calibración: U = 2,5 m (la de siempre), validada por el dueño."""
    m = json.loads((PUB / "scenarios" / "manifest.json").read_text("utf-8"))
    assert m["gauge"]["vertical_uncertainty_m"] == 2.5
    assert m["calibration"]["bias_m"] < 0  # el desvío solo baja el azul


def test_s33_desvio_negativo_no_se_aplica_y_el_punto_de_campo_queda_mojado():
    from pronostica_pipelines.flood import calibrate as C

    assert C.applied_offset(-1.62) == 0.0 and C.applied_offset(0.7) == 0.7
    ground = np.array([[64.11]], dtype="float32")  # punto sintético equivalente a la observación ciudadana
    surface = np.array([64.2])
    assert C.simulate(ground, surface, C.applied_offset(-1.62)).all()
    assert not C.simulate(ground, surface, -1.62).any()  # el modelo anterior lo dejaba seco
