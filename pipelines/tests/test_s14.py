"""S14: GloFAS (Open-Meteo), niveles aguas arriba (ANA/INA), prensa y ajuste caudal-nivel. Fixtures sintéticos."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime
from pathlib import Path

import numpy as np
import pytest

from pronostica_pipelines import glofas, glofas_fit, press, upstream
from pronostica_pipelines.adapters import ana, ina
from pronostica_pipelines.adapters import openmeteo_flood as om
from pronostica_pipelines.io import ContractError, read_json, validate
from pronostica_pipelines.paths import Paths

FX = Path(__file__).parent / "fixtures"
pytestmark = pytest.mark.synthetic_fixture


def fx_json(name):
    return json.loads((FX / name).read_text("utf-8"))


def clock_at(day="2026-12-20"):
    return lambda: datetime.fromisoformat(f"{day}T12:00:00+00:00").astimezone(UTC)


# ---------- Open-Meteo / GloFAS ----------


def test_parse_series_drops_nulls():
    grid, rows = om.parse_series(fx_json("openmeteo_flood_series_synthetic.json"))
    assert grid == (-25.275, -57.675)
    assert rows == [["2026-12-18", 100.0], ["2026-12-20", 120.5]]


def test_parse_ensemble_quantiles_and_members():
    n, rows = om.parse_ensemble(fx_json("openmeteo_flood_ensemble_synthetic.json"), date(2026, 12, 20))
    assert n == 4
    assert [r[0] for r in rows] == ["2026-12-20", "2026-12-21"]
    d20 = rows[0]  # miembros 100,120,130,140
    assert d20[1] == 120.0 and d20[2] == 122.5 and d20[5] == 125.0  # control, media, p50
    assert d20[8] == 100.0 and d20[9] == 140.0
    d21 = rows[1]  # un miembro nulo → 3 miembros
    assert d21[8] == 100.0 and d21[9] == 150.0 and d21[5] == 140.0


POINT = {"id": "asuncion", "station_id": "dmh-2000086218", "name": "Asunción", "river": "Paraguay",
         "requested": {"lat": -25.275, "lon": -57.675}, "note": "sintético"}  # fmt: skip


def fake_series(calls):
    def f(lat, lon, model, start, end):
        calls.append((model, start, end))
        doc = fx_json("openmeteo_flood_series_synthetic.json")
        if model == om.REANALYSIS_MODEL:
            doc["daily"]["time"] = [d for d in doc["daily"]["time"] if date.fromisoformat(d) >= start]
            doc["daily"]["river_discharge"] = doc["daily"]["river_discharge"][-len(doc["daily"]["time"]) :] if doc["daily"]["time"] else []
        return doc
    return f


def test_ingest_glofas_publishes_validated_and_incremental(tmp_path):
    paths, calls = Paths(tmp_path), []
    ens = lambda lat, lon: fx_json("openmeteo_flood_ensemble_synthetic.json")  # noqa: E731
    runs = glofas.ingest_glofas(paths, [POINT], fake_series(calls), ens, clock_at(), lambda s: None)
    assert runs[0]["status"] == "success" and runs[0]["source_id"] == "glofas-openmeteo"
    doc = read_json(paths.published / "glofas" / "asuncion.json")
    validate("glofas-series", doc)
    assert doc["kind"] == "modelado" and doc["reanalysis"][-1] == ["2026-12-20", 120.5]
    assert doc["mean_discharge_m3s"] == 110.2  # media de 100 y 120.5
    fc = read_json(paths.published / "glofas" / "asuncion.forecast.json")
    validate("glofas-forecast", fc)
    assert fc["ensemble_members"] == 4 and fc["rows"][0][0] == "2026-12-20"
    # segunda corrida: la reanálisis pide solo desde el día siguiente al último
    calls.clear()
    glofas.ingest_glofas(paths, [POINT], fake_series(calls), ens, clock_at("2026-12-22"), lambda s: None)
    rean_calls = [c for c in calls if c[0] == om.REANALYSIS_MODEL]
    assert rean_calls[0][1] == date(2026, 12, 21)
    calls.clear()
    glofas.ingest_glofas(paths, [POINT], fake_series(calls), ens, clock_at(), lambda s: None, backfill=True)
    assert [c for c in calls if c[0] == om.REANALYSIS_MODEL][0][1] == glofas.REANALYSIS_START


def test_ingest_glofas_failure_keeps_previous_and_registers_run(tmp_path):
    paths = Paths(tmp_path)
    ens = lambda lat, lon: fx_json("openmeteo_flood_ensemble_synthetic.json")  # noqa: E731
    glofas.ingest_glofas(paths, [POINT], fake_series([]), ens, clock_at(), lambda s: None)
    before = (paths.published / "glofas" / "asuncion.json").read_text("utf-8")

    def boom(*a, **k):
        raise RuntimeError("429")

    runs = glofas.ingest_glofas(paths, [POINT], boom, ens, clock_at(), lambda s: None)
    assert runs[0]["status"] == "failed" and "429" in runs[0]["error_message"]
    assert (paths.published / "glofas" / "asuncion.json").read_text("utf-8") == before


# ---------- ANA / INA ----------


def test_ana_historical_prefers_consistent_and_respects_month_length():
    out = ana.parse_historical((FX / "ana_historical_synthetic.xml").read_text("utf-8"))
    assert out["2024-02-01"] == (101.0, 2) and out["2024-02-03"] == (121.0, 2)
    assert out["2024-02-29"] == (150.0, 1)
    assert "2024-02-30" not in out  # febrero 2024 tiene 29 días


def test_ana_telemetry_daily_mean_needs_enough_readings_and_full_day():
    xml = (FX / "ana_telemetry_synthetic.xml").read_text("utf-8")
    out = ana.parse_telemetry_daily(xml, date(2026, 12, 20))
    assert out == {"2026-12-18": (111.5, 96)}  # 12-19 y 12-20 tienen pocas lecturas
    assert ana.parse_telemetry_daily(xml, date(2026, 12, 18)) == {}  # solo días anteriores a `before`


def test_ina_day_is_local_utc_minus_3_and_keeps_last_reading():
    out = ina.parse_observations(fx_json("ina_obs_synthetic.json")["rows"])
    assert out == {"2026-12-10": 6.5, "2026-12-11": 6.7}  # 01:00Z del 11 = 22:00 del 10 local (última lectura del 10); nulo descartado


def test_ingest_upstream_ana_and_ina(tmp_path, monkeypatch):
    paths = Paths(tmp_path)
    stations = [
        {"id": "ana-1", "source_id": "ana", "code": "1", "name": "X", "river": "Paraguay", "country": "Brasil",
         "location": None, "glofas_point": None},
        {"id": "ina-57", "source_id": "ina", "code": "57", "series_id": 57, "name": "Y", "river": "Paraguay",
         "country": "Argentina", "location": None, "glofas_point": None},
    ]  # fmt: skip
    hist = (FX / "ana_historical_synthetic.xml").read_text("utf-8")
    tel = (FX / "ana_telemetry_synthetic.xml").read_text("utf-8")
    obs = fx_json("ina_obs_synthetic.json")["rows"]
    monkeypatch.setattr(upstream, "load_stations", lambda: stations)
    runs = upstream.ingest_upstream(paths, stations, lambda *a: hist, lambda *a: tel, lambda *a: obs, clock_at(), lambda s: None)
    assert [r["status"] for r in runs] == ["success", "success"]
    a = read_json(paths.published / "upstream" / "ana-1.json")
    validate("upstream-series", a)
    assert ["2024-02-01", 1.01, "c"] in a["observations"] and ["2026-12-18", 1.115, "t"] in a["observations"]
    assert a["kind"] == "observado" and "local" in a["datum_note"]
    i = read_json(paths.published / "upstream" / "ina-57.json")
    assert i["observations"] == [["2026-12-10", 6.5, "o"], ["2026-12-11", 6.7, "o"]]
    idx = read_json(paths.published / "upstream" / "index.json")
    validate("upstream-index", idx)
    assert {s["id"] for s in idx["stations"]} == {"ana-1", "ina-57"}


def test_upstream_merge_rank_telemetry_never_overwrites_consistent():
    old = {"d": (1.0, "c")}
    assert upstream._merge(old, {"d": (2.0, "t")})["d"] == (1.0, "c")
    assert upstream._merge({"d": (1.0, "b")}, {"d": (2.0, "c")})["d"] == (2.0, "c")


def test_upstream_failure_is_registered_not_raised(tmp_path):
    st = [{"id": "ina-57", "source_id": "ina", "code": "57", "series_id": 57, "name": "Y", "river": "P", "country": "A", "location": None, "glofas_point": None}]  # fmt: skip

    def boom(*a):
        raise OSError("sin red")

    runs = upstream.ingest_upstream(Paths(tmp_path), st, f_obs=boom, clock=clock_at(), sleep=lambda s: None)
    assert runs[0]["status"] == "failed"


# ---------- Prensa ----------

REC = {"reading_date": "2026-12-20", "station": "Asunción", "level_m": 8.26, "quote": "el río Paraguay marca 8,26 metros",
       "url": "https://example.org/nota", "published_date": "2026-12-20", "outlet": "Medio sintético", "date_inferred": False,
       "notes": None}  # fmt: skip


def test_press_published_separately_and_verified(tmp_path):
    paths = Paths(tmp_path)
    html = "<p>Hoy, el río <b>Paraguay</b> marca 8,26&nbsp;metros en la capital</p>"
    counts = press.build_press(paths, [REC], verify=True, fetcher=lambda u: html, sleep=lambda s: None, today="2026-12-21")
    assert counts == {"dmh-2000086218": 1}
    doc = read_json(paths.published / "press" / "dmh-2000086218.json")
    validate("press-levels", doc)
    assert doc["quality"] == "press" and doc["records"][0]["quote_verified"] is True
    assert not (paths.published / "series").exists()  # no toca la serie DMH


def test_press_unverifiable_page_is_null_not_false(tmp_path):
    def down(url):
        raise OSError("403")

    press.build_press(Paths(tmp_path), [REC], verify=True, fetcher=down, sleep=lambda s: None, today="2026-12-21")
    assert read_json(Paths(tmp_path).published / "press" / "dmh-2000086218.json")["records"][0]["quote_verified"] is None


def test_press_schema_rejects_unknown_quality():
    with pytest.raises(ContractError):
        validate("press-levels", {"station_id": None, "station_name": "x", "quality": "raw", "unit": "m", "compiled_on": "2026-12-20", "method": "", "records": [], "limitations": [], "verified_on": None})  # fmt: skip


# ---------- Ajuste caudal ↔ nivel ----------


def _synth(noise: float, n=400):
    rng = np.random.default_rng(0)
    base = date(2022, 1, 1)
    q = 3000 + 2500 * np.sin(np.arange(n + 10) / 40.0)
    days = [date.fromordinal(base.toordinal() + i).isoformat() for i in range(n + 10)]
    level = 0.002 * q - 5 + rng.normal(0, noise, n + 10)
    lag = 3  # el nivel sigue al caudal con 3 días de retraso
    obs = [{"date": days[i], "value": round(float(level[i - lag]), 3), "quality": "raw"} for i in range(lag, n + 10)]
    gdoc = {"point_id": "p", "reanalysis": [[d, float(v)] for d, v in zip(days, q, strict=True)], "operational": []}
    return {"station_id": "s", "observations": obs}, gdoc


def test_fit_recovers_lag_and_reports_good_fit():
    ser, gdoc = _synth(0.02)
    res = glofas_fit.fit_station(ser, gdoc)
    validate("glofas-fit", res)
    assert res["best_lag_days"] == 3 and res["pearson_r"] > 0.95 and res["residual"]["mae_m"] < 0.1
    assert res["fit"]["level_m"] == sorted(res["fit"]["level_m"])  # monótono creciente
    assert "ACEPTABLE" in res["verdict"]


def test_fit_reports_poor_when_uncorrelated():
    ser, gdoc = _synth(0.0)
    rng = np.random.default_rng(1)
    for o in ser["observations"]:
        o["value"] = float(rng.normal(0, 1))
    res = glofas_fit.fit_station(ser, gdoc)
    assert "POBRE" in res["verdict"]


# ---------- Espejo en base (sin Postgres: solo el mapeo artefacto → filas) ----------


def test_db_rows_for_s14_artifacts(tmp_path):
    from pronostica_pipelines import db

    paths = Paths(tmp_path)
    pub = paths.published
    import shutil

    shutil.copytree(Paths().published, pub)
    rows = db.build_rows(paths)
    pts = [p for p in rows["glofas_point"]]
    assert len(pts) == len(list((pub / "glofas").glob("*.json"))) - len(list((pub / "glofas").glob("*.forecast.json"))) > 0
    for spec in db.TABLES:
        if spec.name in {"glofas_point", "glofas_discharge", "glofas_forecast", "upstream_station", "upstream_observation", "press_level"}:
            idx = [[c for c, _ in spec.stg_cols].index(k) for k in spec.pk]
            keys = [tuple(r[i] for i in idx) for r in rows[spec.name]]
            assert keys and len(keys) == len(set(keys)), spec.name
            assert all(len(r) == len(spec.stg_cols) for r in rows[spec.name][:5])
    assert {r[2] for r in rows["glofas_discharge"]} == {"reanalysis", "operational"}
