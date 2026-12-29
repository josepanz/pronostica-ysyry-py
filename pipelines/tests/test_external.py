"""S35: parsers y evaluación de las fuentes externas. Sin red ni netCDF4; datos sintéticos (synthetic fixture)."""

from datetime import UTC, date, datetime, timedelta

import numpy as np
import pytest

from pronostica_pipelines.external import (
    ana,
    era5land,
    evaluate,
    glofas_seasonal,
    imerg,
    run,
    seas5,
    swot,
    water,
)
from pronostica_pipelines.external.common import Skipped, area_mean, credentials, decode_times
from pronostica_pipelines.io import read_json
from pronostica_pipelines.paths import Paths

NOW = datetime(2026, 12, 28, tzinfo=UTC)


def test_sin_credencial_se_omite(monkeypatch):
    monkeypatch.delenv("CDS_API_KEY", raising=False)
    with pytest.raises(Skipped, match="sin credencial"):
        credentials("CDS_API_KEY")


def test_run_sin_secretos_publica_resumen_sin_fallar(tmp_path, monkeypatch):
    for n in ("CDS_API_KEY", "EWDS_API_KEY", "EARTHDATA_USERNAME", "CDSE_CLIENT_ID"):
        monkeypatch.delenv(n, raising=False)
    out = run.run(Paths(tmp_path), only=["gpm-imerg", "cdse-sentinel1", "era5-land"], now=NOW, with_eval=False)
    assert {r["status"] for r in out} == {"skipped"}
    doc = read_json(tmp_path / "data/published/v1/external/summary.json")
    assert [s["status"] for s in doc["sources"]] == ["skipped"] * 3
    assert all(s["verdict"]["status"] == "contexto" for s in doc["sources"])


def test_area_mean_ignora_nan_y_tiempos():
    cells = np.array([[1.0, np.nan], [3.0, 3.0]])
    assert area_mean(cells, np.array([0.0, 0.0])) == pytest.approx(7 / 3)
    assert decode_times(np.array([3600]), "seconds since 1970-01-01")[0] == datetime(1970, 1, 1, 1)


def test_glofas_celda_y_cuantiles_mensuales():
    # (miembro, plazo, lat, lon); la celda central no es río, la vecina sí
    data = np.full((3, 2, 3, 3), 1.0)
    data[:, :, 1, 2] = [[100, 110], [200, 210], [300, 310]]
    nc = {"vars": {"dis": (("number", "step", "latitude", "longitude"), data)}, "coords": {
        "latitude": (("latitude",), np.array([-25.25, -25.30, -25.35]), ""),
        "longitude": (("longitude",), np.array([-57.70, -57.65, -57.60]), ""),
        "number": (("number",), np.array([0.0, 1, 2]), ""),
        "valid_time": (("step",), np.array([0.0, 24]), "hours since 2027-01-10"),
    }}  # fmt: skip
    rows, cell = glofas_seasonal.cell_series(nc, -25.30, -57.65)
    assert cell == (-25.30, -57.60)
    [[month, p10, p50, p90, members, steps]] = glofas_seasonal.monthly_quantiles(rows)
    assert (month, p50, members, steps) == ("2027-01", 205.0, 3, 2)
    assert p10 < p50 < p90


def test_era5_filas_y_anomalia():
    table = {"2020-01": {"swvl1": 0.3, "swvl2": 0.3, "swvl3": 0.3, "ro": 0.001, "tp": 0.005}, "2020-02": {"tp": 0.1}}
    assert era5land.monthly_rows(table) == [["2020-01", 0.3, 31.0, 155.0]]


def test_seas5_anomalia_contra_hindcast():
    table = {(f"{y}-11", lead): 100.0 for y in range(1993, 2017) for lead in (1, 2, 3)}
    table.update({("2026-11", lead): 130.0 for lead in (1, 2, 3)})
    assert seas5.anomalies(table)[-1] == ["2026-11", 30.0, 390.0, 300.0]


def test_imerg_url_y_cajas():
    url = imerg.url_for(date(2026, 12, 1))
    assert "/2026/12/3B-DAY-L.MS.MRG.3IMERG.20261201-" in url and "precipitation[0:0][" in url
    lons, lats = np.arange(-59.45, -54.0, 0.1), np.arange(-23.95, -14.0, 0.1)
    means = imerg.box_means(np.full((len(lons), len(lats)), 2.0), lons, lats)
    assert means == {"alto-paraguay": 2.0, "taquari-miranda": 2.0, "apa-medio": 2.0}


def test_swot_filtra_calidad():
    text = "reach_id,time_str,wse,reach_q\n1,2026-01-01T00:00:00Z,50.0,0\n1,no_data,-999999999999,3\n1,2026-01-22T00:00:00Z,51.0,2\n"
    assert swot.parse(text) == [["2026-01-01", 50.0]]


def test_sentinel_estadisticas():
    def item(d, nodata):
        return {"interval": {"from": f"{d}T00:00:00Z"}, "outputs": {"water": {"bands": {"B0": {"stats": {"mean": 0.25, "sampleCount": 100, "noDataCount": nodata}}}}}}

    assert water.parse({"data": [item("2026-01-01", 0), item("2026-01-13", 90)]}, 100.0) == [["2026-01-01", 25.0, 100.0]]
    assert water.processing_units([-57.6, -25.22, -57.45, -25.10], 4) > 0


def test_ana_rezago():
    days = [date(1996, 1, 1) + timedelta(days=i) for i in range(2000)]
    wave = np.sin(np.arange(2000) / 40) + np.sin(np.arange(2000) / 97)
    up = {d.isoformat(): float(v) for d, v in zip(days, wave, strict=True)}
    down = {(d + timedelta(days=20)).isoformat(): v for d, v in zip(days, up.values(), strict=True)}
    assert ana.lag_correlation(up, down, max_lag=40)["lag_days"] == 20


def _synthetic_series():
    n = (date(2024, 12, 31) - date(1990, 1, 1)).days + 1
    rng = np.random.default_rng(1)
    signal = np.repeat(rng.normal(size=n // 60 + 2), 60)[: n + 60]
    x = np.cumsum(0.02 * signal[:n] + rng.normal(0, 0.01, n))
    x = x - np.linspace(0, x[-1], n)
    return evaluate.Series(date(1990, 1, 1), x, x + rng.normal(0, 0.1, n), x + rng.normal(0, 0.1, n)), signal


def test_backtest_acepta_variable_util_y_descarta_ruido():
    s, signal = _synthetic_series()
    useful = evaluate.evaluate_feature(s, lambda d: (float(signal[(d - s.first).days + 30]),))  # mira el futuro a propósito
    assert evaluate.verdict(useful)["status"] == "mejora"
    rng = np.random.default_rng(2)
    noise = evaluate.evaluate_feature(s, lambda d: (float(rng.normal()),))
    assert evaluate.verdict(noise)["status"] == "no_mejora"


def test_variables_respetan_latencia():
    rows = [[f"{y}-{m:02d}", 0.3, 10.0, 100.0] for y in range(1981, 2027) for m in range(1, 13)]
    f = evaluate.era5_feature(rows[:-1], ("sm",))  # falta dic 2026
    assert f(date(2026, 12, 28)) == pytest.approx((0.0,))
    assert f(date(2027, 1, 9)) is None
    assert evaluate.seas5_feature([["2026-11", 5.0, 1, 1]])(date(2026, 12, 3)) == (5.0,)
    runs = {date(2026, 12, 1): [(1, 100.0), (101, 200.0)]}
    assert evaluate.glofas_feature(runs, 30)(date(2026, 12, 11))[0] == pytest.approx(np.log(1.4 / 1.0), abs=0.02)


def test_read_nc_ignora_variables_de_texto(tmp_path):
    """ERA5-Land trae `expver` como texto (dtype=str, sin `.kind`): no debe romper la lectura."""
    import pytest

    netCDF4 = pytest.importorskip("netCDF4")

    from pronostica_pipelines.external.common import read_nc

    p = tmp_path / "e5.nc"
    with netCDF4.Dataset(p, "w") as ds:
        ds.createDimension("valid_time", 1)
        ds.createDimension("latitude", 2)
        ds.createDimension("longitude", 2)
        ds.createVariable("expver", str, ("valid_time",))[0] = "0001"
        ds.createVariable("latitude", "f4", ("latitude",))[:] = [-18.0, -18.1]
        ds.createVariable("swvl1", "f4", ("valid_time", "latitude", "longitude"))[:] = 0.3
    nc = read_nc(p)
    assert "swvl1" in nc["vars"] and "expver" not in nc["vars"] and "expver" not in nc["coords"]
