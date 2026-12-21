import json
from datetime import UTC, datetime
from pathlib import Path

import pytest

from pronostica_pipelines.adapters import hydro_osm as h
from pronostica_pipelines.hydro import ingest_hydro_osm
from pronostica_pipelines.io import ContractError, read_json, validate

FIXTURE = Path(__file__).parent / "fixtures" / "overpass_hydro_synthetic.json"
pytestmark = pytest.mark.synthetic_fixture


@pytest.fixture
def data() -> dict:
    d = json.loads(FIXTURE.read_text("utf-8"))
    assert d["synthetic"] is True
    return d


def test_queries_ordenan_bbox_sur_oeste_norte_este():
    q = h.pilot_query([-57.75, -25.40, -57.35, -25.05])
    assert "(-25.4,-57.75,-25.05,-57.35)" in q
    assert 'waterway"~"^(river|stream|canal|drain|ditch)$' in q and "out geom tags" in q
    c = h.country_query()
    assert '"waterway"="river"' in c and "ISO3166-1" in c and "stream" not in c


def test_features(data):
    feats, skipped = h.osm_to_features(data, 0)
    by_id = {f["properties"]["id"]: f for f in feats}
    assert set(by_id) == {"way/1", "way/2", "way/3", "relation/6"}
    assert by_id["way/1"]["properties"] == {"id": "way/1", "kind": "stream", "name": "Arroyo Sintético"}
    assert by_id["way/3"]["geometry"]["type"] == "Polygon"
    assert by_id["relation/6"]["geometry"]["type"] == "Polygon"  # fragmentos unidos en un anillo
    assert skipped == {"sin_geometria": 1, "anillo_abierto": 1}


def test_simplificacion_y_redondeo(data):
    f0, _ = h.osm_to_features(data, 0)
    f1, _ = h.osm_to_features(data, 50.0)
    n = lambda fs: len(next(f for f in fs if f["properties"]["id"] == "way/1")["geometry"]["coordinates"])  # noqa: E731
    assert n(f0) == 4 and n(f1) == 2  # el vértice desviado ~11 m cae con tolerancia de 50 m
    c = next(f for f in f0 if f["properties"]["id"] == "way/1")["geometry"]["coordinates"][1]
    assert all(len(str(v).split(".")[1]) <= 5 for v in c)


def test_ingest_escribe_manifest_valido(paths, data):
    now = datetime(2026, 12, 20, 12, 0, tzinfo=UTC)
    ms = ingest_hydro_osm(paths, fetch=lambda q: data, now=now)
    assert [m["layer_id"] for m in ms] == ["osm-pilot", "osm-pilot-drainage", "osm-py-rivers"]
    for m in ms:
        validate("hydro-layer", m)
        f = m["files"][0]
        assert (paths.published / f["path"]).stat().st_size == f["bytes"]
    pilot = read_json(paths.published / "hydro" / "osm-pilot.manifest.json")
    assert pilot["bbox"] == [-57.75, -25.4, -57.35, -25.05]
    assert pilot["feature_count"] == 4 and pilot["extracted_at"] == "2026-12-20T12:00:00Z"
    assert "2026-01-01" in pilot["limitations"][0]
    runs = read_json(paths.published / "ingestion" / "runs.json")["runs"]
    assert {r["status"] for r in runs} == {"success"}


def test_falla_de_red_se_registra_y_no_borra(paths, data):
    ingest_hydro_osm(paths, fetch=lambda q: data)
    before = (paths.published / "hydro" / "osm-pilot.geojson").read_text("utf-8")

    def boom(q):
        raise RuntimeError("502")

    assert ingest_hydro_osm(paths, fetch=boom) == []
    assert (paths.published / "hydro" / "osm-pilot.geojson").read_text("utf-8") == before
    runs = read_json(paths.published / "ingestion" / "runs.json")["runs"]
    assert runs[0]["status"] == "failed" and "502" in runs[0]["error_message"]


def test_tope_de_tamano(paths, data, monkeypatch):
    monkeypatch.setattr(h, "PILOT_MAX_BYTES", 10)
    with pytest.raises(ValueError, match="tope"):
        ingest_hydro_osm(paths, fetch=lambda q: data, only={"osm-pilot"})


def test_contrato_rechaza_manifest_incompleto():
    with pytest.raises(ContractError):
        validate("hydro-layer", {"layer_id": "x"})
