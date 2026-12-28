"""S31: corredor de 90 m. Los casos con grillas son sintéticos (sin red ni datos reales)."""

import json

import numpy as np
import pytest
from rasterio.transform import from_origin

from pronostica_pipelines.flood import corridor as K
from pronostica_pipelines.io import validate
from pronostica_pipelines.paths import Paths

STATIONS = [{"id": "a", "lon": -58.0, "zero_msnm": 45.0}, {"id": "b", "lon": -57.0, "zero_msnm": 52.0}]
SERIES = {"a": {"2026-12-13": 3.0}, "b": {"2026-12-12": 2.0}}


@pytest.mark.synthetic_fixture
def test_parana_surface_interpolates_between_official_zeros_and_clamps():
    z = K.parana_surface(STATIONS, SERIES, "2026-12-13", np.array([-59.0, -58.0, -57.5, -56.0]))
    assert z.tolist() == [48.0, 48.0, 51.0, 54.0]  # b usa la lectura del día anterior
    with pytest.raises(ValueError):
        K.reading_on(SERIES["a"], "2026-12-30")


@pytest.mark.synthetic_fixture
def test_corridor_mask_keeps_buffer_band_and_nearest_river():
    res = 0.01
    tr = from_origin(-58.0, -23.0, res, res)
    rivers = np.zeros((60, 60), dtype="uint8")
    rivers[:, 10] = 1
    rivers[:, 40] = 2
    mask = K.corridor_mask({"river": "paraguay", "band": [-23.4, -23.0]}, rivers, tr, 5.0)
    assert mask[5, 10] and mask[5, 14] and not mask[5, 25] and not mask[5, 40]
    assert not mask[50, 10]  # fuera de la franja de latitud del tramo


@pytest.mark.synthetic_fixture
def test_outside_boxes_removes_detail_areas():
    tr = from_origin(0.0, 1.0, 0.1, 0.1)
    out = K.outside_boxes(tr, (10, 10), [[0.0, 0.5, 0.5, 1.0]])
    assert not out[0, 0] and out[9, 9] and out[0, 9]


@pytest.mark.synthetic_fixture
def test_calibration_never_adds_water_and_uses_fallback_without_observation():
    cl = np.tile(np.arange(100.0, 120.0, 1.0)[:, None], (1, 100))  # 2000 celdas
    obs = (cl <= 106).astype("uint8")
    p = {"date": "d", "surface": np.full((20, 100), 108.0), "obs": obs, "perm": np.zeros((20, 100), bool)}
    cal = K.calibrate_tramo(cl, np.ones((20, 100), bool), [p], -1.62, fit=True)
    assert cal["passes"][0]["offset_m"] == -1.25 and cal["fitted"]  # empate: el desvío de menor módulo
    assert cal["bias_m"] == 0.0  # S33: medido negativo, no se aplica
    assert cal["passes"][0]["false_alarm"] <= cal["passes"][0]["false_alarm_uncalibrated"]
    empty = dict(p, obs=np.zeros((20, 100), "uint8"))
    cal = K.calibrate_tramo(cl, np.ones((20, 100), bool), [empty], -1.62, fit=True)
    assert cal["bias_m"] == 0.0 and not cal["fitted"]  # S33: el desvío negativo no se aplica
    assert max(K.OFFSET_GRID) == 0.0


@pytest.mark.synthetic_fixture
def test_rise_quantiles_by_horizon():
    series = {f"2026-01-{d:02d}": float(d) for d in range(1, 29)}
    q = K.rise_quantiles(series, "2026-01-01")
    assert q["1"] == [1.0, 1.0] and q["7"] == [7.0, 7.0]


def test_published_corridor_is_valid_light_and_outside_detail_areas():
    pub = Paths().published
    data = json.loads((pub / "scenarios" / "corridor.json").read_text("utf-8"))
    validate("flood-corridor", data)
    total = 0
    for t in data["tramos"]:
        for f in (t["file"], t["dem_source"]):
            assert (pub / f["path"]).stat().st_size == f["bytes"]
            total += f["bytes"]
    assert total < 60_000_000
    assert {t["river"] for t in data["tramos"]} == {"paraguay", "parana"}
    cfg = K.load_config()
    assert [t["id"] for t in data["tramos"]] == [t["id"] for t in cfg["tramos"]]
    assert all(s["source_url"].startswith("https://") for s in data["parana"]["stations"])
