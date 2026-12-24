"""S28: lugares de referencia (Overpass), defensas contra el río y zonas del corredor. Sin red."""

from __future__ import annotations

import json

import httpx
import numpy as np
import pytest
from rasterio.transform import from_bounds

from pronostica_pipelines import poi
from pronostica_pipelines.flood import defenses as D
from pronostica_pipelines.flood import zones as Z
from pronostica_pipelines.io import validate
from pronostica_pipelines.paths import Paths
from pronostica_pipelines.scenarios.connect import connect_level


def _client(payload, status=200):
    return httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(status, json=payload)))


def _node(i, lon, lat, **tags):
    return {"type": "node", "id": i, "lon": lon, "lat": lat, "tags": tags}


RAW = {
    "elements": [
        _node(1, -57.60, -25.20, shop="convenience", name="Biggie"),
        _node(2, -57.6001, -25.2001, shop="convenience", name="Biggie"),  # duplicado
        _node(3, -57.61, -25.21, amenity="school"),  # sin nombre: no entra
        _node(4, -57.60, -25.201, place="city", name="Limpio"),
        _node(5, -10.0, 10.0, amenity="fuel", name="Lejos"),  # fuera de las áreas
        {
            "type": "way",
            "id": 6,
            "center": {"lon": -57.62, "lat": -25.22},
            "tags": {"amenity": "hospital", "name": "H"},
        },
    ]
}


def test_query_is_a_single_overpass_request_with_all_areas():
    q = poi.query([a["bbox"] for a in poi.areas()])
    assert q.count("[out:json]") == 1
    assert '"shop"~"^(convenience|' in q and q.count('node["place"') == len(poi.areas())


def test_parse_dedupes_skips_unnamed_and_assigns_locality():
    pts, loc = poi.parse(RAW, [a["bbox"] for a in poi.areas()])
    assert [p[0] for p in pts] == ["Biggie", "H"]
    assert loc[pts[0][4]] == "Limpio"


def test_ingest_writes_valid_file_and_keeps_previous_on_failure(tmp_path):
    paths = Paths(tmp_path)
    assert poi.ingest(paths, _client(RAW))["status"] == "ok"
    out = paths.published / "poi" / "places.json"
    before = out.read_text("utf-8")
    validate("poi", json.loads(before))
    assert poi.ingest(paths, _client({}, 504))["status"] == "failed"
    assert poi.ingest(paths, _client({"elements": [], "remark": "runtime error"}))["status"] == "failed"
    assert poi.ingest(paths, _client({"elements": RAW["elements"][:1]}))["status"] == "failed"  # incompleta
    assert out.read_text("utf-8") == before


def test_classify_defenses():
    line = [(-57.6, -25.2), (-57.6, -25.21)]
    short = [(-57.6, -25.2), (-57.6, -25.2001)]
    assert D.classify({"man_made": "dyke"}, line) == "dique"
    assert D.classify({"highway": "trunk", "name": "Costanera X"}, line) == "costanera"
    assert D.classify({"barrier": "retaining_wall"}, line) == "muro"
    assert D.classify({"barrier": "retaining_wall"}, short) is None
    assert D.classify({"highway": "residential", "name": "Defensa Nacional"}, line) is None
    assert D.classify({"highway": "proposed", "name": "Costanera"}, line) is None
    assert D.classify({"man_made": "embankment", "bridge": "yes"}, line) is None


def _scene():
    """Río al oeste (col 0), dique natural bajo (col 4, 2 m) con un hueco a 1 m y ciudad baja detrás."""
    elev = np.full((20, 10), 1.0)
    elev[:, 0] = 0.0
    elev[:15, 4] = 5.0  # la defensa ya alta en la mayor parte; hueco en las filas 15..19
    tr = from_bounds(-57.6, -25.2, -57.597, -25.194, 10, 20)
    x = -57.6 + 4.5 * 0.0003
    feats = [
        {
            "type": "Feature",
            "properties": {"id": 1, "kind": "dique"},
            "geometry": {"type": "LineString", "coordinates": [[x, -25.1941], [x, -25.1999]]},
        }
    ]
    seeds = np.zeros(elev.shape, bool)
    seeds[:, 0] = True
    return elev, tr, feats, seeds


def test_defense_blocks_the_river_until_it_is_overtopped():
    elev, tr, feats, seeds = _scene()
    defs = D.estimate(feats, elev, tr, seeds)
    assert defs[0]["crest_m"] == pytest.approx(5.0) and defs[0]["wall_m"] == pytest.approx(4.0)
    assert defs[0]["crest_max_m"] == pytest.approx(5.0)
    walled = D.apply(elev, defs)
    assert connect_level(elev, seeds)[0, 8] == pytest.approx(1.0)  # sin defensa entra por el hueco
    assert connect_level(walled, seeds)[0, 8] == pytest.approx(4.0)  # recién al superar cota − margen
    prot = D.protected_levels(elev, defs, seeds, 1.0, connect_level)
    assert prot[0, 8] == pytest.approx(3.0) and np.isnan(prot[0, 2])


def test_far_lines_are_not_river_defenses():
    elev, tr, feats, _ = _scene()
    seeds = np.zeros(elev.shape, bool)
    feats[0]["properties"]["kind"] = "muro"
    seeds[:, 0] = True
    old = D.MAX_WALL_CELLS
    try:
        D.MAX_WALL_CELLS = 2
        assert D.estimate(feats, elev, tr, seeds) == []
    finally:
        D.MAX_WALL_CELLS = old


def test_published_artifacts_are_valid_and_consistent():
    paths = Paths()
    data = json.loads((paths.published / "scenarios" / "zones.json").read_text("utf-8"))
    validate("flood-zones", data)
    assert {z["id"] for z in data["zones"]} <= {z["id"] for z in Z.load_zones()}
    for z in data["zones"]:
        assert (paths.published / z["file"]["path"]).stat().st_size == z["file"]["bytes"]
    validate("poi", json.loads((paths.published / "poi" / "places.json").read_text("utf-8")))


ZONE = {"id": "prueba", "name": "Prueba", "station_id": "x", "bbox": [-57.5, -23.46, -57.38, -23.35]}


def test_zones_query_is_one_request():
    q = Z.zones_query([-57.75, -25.4, -57.35, -25.05], [ZONE])
    assert q.count("[out:json]") == 1 and "waterway" in q and "retaining_wall" in q


def test_active_zones_and_their_caveats():
    paths = Paths()
    ids = ["villeta", "concepcion", "alberdi", "pilar"]
    assert [z["id"] for z in Z.load_zones()] == ids
    data = json.loads((paths.published / "scenarios" / "zones.json").read_text("utf-8"))
    assert [z["id"] for z in data["zones"]] == ids
    flags = {z["id"]: z["very_uncertain"] for z in data["zones"]}
    assert flags == {"villeta": False, "concepcion": True, "alberdi": True, "pilar": True}
    for z in data["zones"]:
        assert len(z["false_alarm"]) == 2
        assert (paths.published / z["file"]["path"]).stat().st_size == z["file"]["bytes"]
    assert {*ids} <= {a["id"] for a in poi.areas()}


def test_defenses_outside_the_mapped_areas_are_dropped():
    line = {"geometry": {"coordinates": [[-58.3, -26.85], [-58.31, -26.86]]}}
    assert not Z._touches(line, [[-57.75, -25.4, -57.35, -25.05]])
    assert Z._touches(line, [[-58.36, -26.91, -58.25, -26.82]])
