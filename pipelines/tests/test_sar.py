"""S15: detección de agua con radar (Sentinel-1). Todo sintético: sin red, `synthetic: true` en lo publicado."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import numpy as np
import pytest
import rasterio
from rasterio.transform import from_origin

from pronostica_pipelines.io import ContractError, read_json, validate
from pronostica_pipelines.sar import run as sar_run
from pronostica_pipelines.sar import stac, water

pytestmark = pytest.mark.synthetic_fixture

H, W = 40, 50
TRANSFORM = from_origin(-57.75, -25.05, 1 / 3600, 1 / 3600)


def synthetic_db(rng, water_frac=0.2, noise=1.0):
    """Escena sintética: tierra ≈ -8 dB, agua ≈ -19 dB (columnas de la izquierda)."""
    db = rng.normal(-8.0, noise, (H, W)).astype("float32")
    n = int(W * water_frac)
    db[:, :n] = rng.normal(-19.0, noise, (H, n))
    return db


def test_otsu_separa_modos_y_acota():
    rng = np.random.default_rng(1)
    db = synthetic_db(rng, 0.4)
    t = water.otsu_threshold(db.ravel())
    assert -17 < t < -9
    c = water.choose_threshold(np.tile(db, (10, 10)), None)
    assert water.THRESHOLD_BOUNDS_DB[0] <= c.threshold_db <= water.THRESHOLD_BOUNDS_DB[1]
    assert c.clamped is True  # Otsu ≈ -13 queda fuera de [-17,-14] → se acota a -14
    assert c.threshold_db == water.THRESHOLD_BOUNDS_DB[1]


def test_zona_insuficiente_usa_centro_de_cotas():
    c = water.choose_threshold(np.full((10, 10), -10.0, "float32"), None)
    assert c.otsu_db is None and c.clamped and c.threshold_db == pytest.approx(-15.5)


def test_clasificacion_clases_y_sin_dato():
    db = np.array([[-20.0, -20.0, -5.0, np.nan]], dtype="float32")
    channel = np.array([[True, False, False, False]])
    plausible = np.array([[True, True, True, True]])
    m = water.classify(db, -15.0, plausible, channel)
    assert m.tolist() == [[water.CLASS_CHANNEL, water.CLASS_FLOOD, water.CLASS_LAND, water.CLASS_NODATA]]
    # fuera de lo plausible (zona alta / sombra) no es agua
    m2 = water.classify(db, -15.0, np.array([[True, False, True, True]]), channel)
    assert m2[0, 1] == water.CLASS_LAND


def test_areas_y_concordancia():
    db = np.full((H, W), -5.0, "float32")
    db[:, :10] = -20.0
    m = water.classify(db, -15.0, None, None)
    rows = water.pixel_area_km2(TRANSFORM, H)
    ar = water.areas_km2(m, rows)
    assert ar["flooded_km2"] == pytest.approx(ar["valid_km2"] * 10 / W, rel=1e-6)
    # 1″ ≈ 30,9 m de lado en latitud: celda ≈ 0,00086 km² a -25°
    assert 0.0008 < rows[0] < 0.0010
    ref = np.zeros((H, W), bool)
    ref[:, :5] = True
    ag = water.agreement(m, ref)
    assert ag["recall"] == 1.0 and ag["precision"] == pytest.approx(0.5)


def test_correlaciones():
    r = sar_run.correlations([1, 2, 3, 4, 5, 6], [2, 4, 5, 8, 9, 20])
    assert r["spearman"] == 1.0 and 0.8 < r["pearson"] < 1
    assert sar_run.correlations([1, 2], [1, 2]) == {"n": 2, "pearson": None, "spearman": None}
    assert sar_run.correlations([1, 1, 1, 1, 1], [1, 2, 3, 4, 5])["spearman"] is None


def _passes(n=12):
    out = []
    for i in range(n):
        d = (datetime(2026, 10, 1, tzinfo=UTC) + timedelta(days=12 * i)).date().isoformat()
        out.append({"id": f"x{i}", "status": "ok", "date": d, "level_m": 4.0 + i * 0.1, "flooded_km2": 1.0 + i,
                    "channel_water_km2": 30.0, "jrc_precision": 0.8, "jrc_recall": 0.85, "threshold_clamped": i % 2 == 0})  # fmt: skip
    return out


def test_validacion_y_seleccion():
    ps = _passes()
    v = sar_run.compute_validation(ps)
    assert v["level_vs_flooded_km2"]["spearman"] == 1.0
    assert v["channel_recall_low_water"]["median"] == 0.85
    assert v["threshold_clamped_fraction"] == 0.5
    chosen = sar_run.select_mask_passes(ps)
    assert set(chosen.values()) == {"evento"}
    hist = [
        {**p, "id": f"h{i}", "date": f"2023-0{1 + i % 9}-15", "level_m": float(i)}
        for i, p in enumerate(_passes(9))
    ]
    reasons = sar_run.select_mask_passes(hist)
    assert "pico-nivel" in reasons.values() and "evento" not in reasons.values()


def fake_item(i):
    return SimpleNamespace(id=i, assets={"vv": SimpleNamespace(href="x")})


def fake_pass(day: str, orbit=68, hour=9):
    start = datetime.fromisoformat(f"{day}T{hour:02d}:11:00+00:00")
    return stac.Pass(
        start=start, orbit=orbit, direction="descending", platform="sentinel-1c", items=[fake_item(day)]
    )


@pytest.fixture
def sar_paths(paths):
    dem = paths.published / "dem" / f"cop-glo30-{sar_run.REGION_ID}.tif"
    dem.parent.mkdir(parents=True)
    with rasterio.open(dem, "w", driver="GTiff", dtype="float32", count=1, crs="EPSG:4326", transform=TRANSFORM,
                       width=W, height=H) as d:  # fmt: skip
        d.write(np.full((H, W), 60.0, "float32"), 1)
    chan = np.zeros((H, W), "uint8")
    chan[:, :6] = 1
    sar_run.write_cog_uint8(paths.published / "sar" / f"permanent-water-{sar_run.REGION_ID}.tif", chan, {
        "crs": rasterio.crs.CRS.from_epsg(4326), "transform": TRANSFORM}, None)  # fmt: skip
    series = {
        "station_id": sar_run.LEVEL_STATION_ID,
        "observations": [{"date": f"2026-12-{d:02d}", "value": 5.0 + d / 10} for d in range(1, 21)],
    }
    (paths.published / "series").mkdir()
    (paths.published / "series" / f"{sar_run.LEVEL_STATION_ID}.json").write_text(json.dumps(series), "utf-8")
    return paths


def test_run_incremental_de_punta_a_punta(sar_paths, monkeypatch):
    rng = np.random.default_rng(7)
    monkeypatch.setattr(sar_run, "load_region", lambda: {"bbox": [-57.75, -25.4, -57.35, -25.05]})

    def reader(p, profile):
        db = synthetic_db(rng, 0.3)
        lin = (10 ** (db / 10)).astype("float32")
        if p.date == "2026-12-05":  # pasada parcial: la mitad sin dato
            lin[:, W // 2 :] = np.nan
        return lin, float(np.isfinite(lin).mean())

    days = ["2026-12-05", "2026-12-12", "2026-12-17"]
    monkeypatch.setattr(stac, "search_passes", lambda bbox, a, b, cat=None: [fake_pass(d) for d in days])
    r = sar_run.run_sentinel1(sar_paths, reader=reader, workers=2)
    assert (r["new"], r["partial"], r["failed"]) == (3, 1, 0)
    series = read_json(sar_paths.published / "sar" / "flooded-area.json")
    assert [p["status"] for p in series["passes"]] == ["partial", "ok", "ok"]
    ok = series["passes"][1]
    assert ok["flooded_km2"] > 0 and ok["jrc_recall"] > 0.9 and ok["level_m"] == pytest.approx(6.2)
    assert (sar_paths.published / ok["mask"]).exists()
    validate("sar-manifest", read_json(sar_paths.published / "sar" / "manifest.json"))
    # segunda corrida: nada nuevo; una pasada que falla no tumba el resto
    r2 = sar_run.run_sentinel1(sar_paths, reader=reader)
    assert r2["new"] == 0
    monkeypatch.setattr(
        stac, "search_passes", lambda bbox, a, b, cat=None: [fake_pass(d) for d in [*days, "2026-12-19"]]
    )

    def failing(p, profile):
        raise OSError("sin red")

    r3 = sar_run.run_sentinel1(sar_paths, reader=failing)
    assert (r3["new"], r3["failed"]) == (1, 1)
    runs = read_json(sar_paths.published / "ingestion" / "runs.json")["runs"]
    assert runs[0]["status"] == "failed" and "sin red" in runs[0]["error_message"]


def test_masks_historicas_fuera_de_la_seleccion_se_podan(sar_paths, monkeypatch):
    rng = np.random.default_rng(3)
    monkeypatch.setattr(sar_run, "load_region", lambda: {"bbox": [-57.75, -25.4, -57.35, -25.05]})

    def reader(p, profile):
        lin = (10 ** (synthetic_db(rng, 0.12) / 10)).astype("float32")
        return lin, 1.0

    monkeypatch.setattr(stac, "search_passes", lambda bbox, a, b, cat=None: [fake_pass("2024-03-01")])
    sar_run.run_sentinel1(sar_paths, since="2024-01-01", reader=reader)
    series = read_json(sar_paths.published / "sar" / "flooded-area.json")
    # sin nivel diario ese día: es candidata a «pico-area-sar» y se conserva (única)
    assert series["passes"][0]["mask"] is not None


def test_contrato_rechaza_campos_extra():
    with pytest.raises(ContractError):
        validate("sar-flooded-area", {"dataset": "sentinel-1-rtc", "extra": 1})
