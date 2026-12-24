"""S27: perspectiva por estación (elección del proxy, reconstrucción, corrida) e índice de lugares, con datos SINTÉTICOS (`"synthetic": true`)."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import numpy as np
import pytest

from pronostica_pipelines import places
from pronostica_pipelines.io import ContractError, validate
from pronostica_pipelines.outlook.run import run_all, run_station
from pronostica_pipelines.outlook.stations import (
    STATIONS,
    StationSpec,
    load_proxies,
    reconstruct_station,
    search_proxy,
)
from pronostica_pipelines.paths import Paths

pytestmark = pytest.mark.synthetic_fixture
FIRST = date(1925, 1, 2)
LAST = date(2026, 12, 20)
NOW = datetime(2026, 12, 21, 12, 0, tzinfo=UTC)
SID = "dmh-2000086134"  # Concepción (el id sale de la configuración real)
LAG = 8  # el proxy "Ladário" va 8 días por delante de la estación


def _river(n: int, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    t = np.arange(n)
    noise = np.zeros(n)
    for i in range(1, n):
        noise[i] = 0.995 * noise[i - 1] + rng.normal(0, 0.06)
    return 3.0 + 2.2 * np.sin(2 * np.pi * (t - 60) / 365.25) + noise * 3


def _w(p: Path, doc: dict) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    doc["synthetic"] = True
    p.write_text(json.dumps(doc), "utf-8")


def _obs(first: date, a: np.ndarray, q: str) -> list:
    return [[(first + timedelta(days=i)).isoformat(), round(float(v), 3), q] for i, v in enumerate(a)]


@pytest.fixture(scope="module")
def root(tmp_path_factory) -> Path:
    r = tmp_path_factory.mktemp("s27")
    pub = r / "data" / "published" / "v1"
    n = (LAST - FIRST).days + 1
    prox = _river(n, 11)  # proxy bueno (r ≈ 1): la estación es proxy(t - LAG) con escala 0,9 y corrimiento 1,2
    other = _river(n, 12)  # proxy sin relación
    est = 1.2 + 0.9 * np.roll(prox, LAG)
    est[:LAG] = est[LAG]
    _w(pub / "upstream" / "ana-66825000.json", {"observations": _obs(FIRST, prox, "c")})
    _w(pub / "upstream" / "ana-67100000.json", {"observations": _obs(FIRST, other, "c")})
    _w(pub / "upstream" / "ina-55.json", {"observations": _obs(FIRST + timedelta(days=15000), other[15000:], "o")})  # empieza tarde y no sirve
    d0 = (date(2021, 1, 1) - FIRST).days
    dmh = [{"date": (FIRST + timedelta(days=i)).isoformat(), "value": round(float(est[i]), 2), "quality": "raw", "source_dataset": "synthetic"} for i in range(d0, n)]
    _w(pub / "series" / f"{SID}.json", {"observations": dmh})
    q = np.exp(6 + 0.25 * est)
    ga = [[(FIRST + timedelta(days=i)).isoformat(), float(q[i])] for i in range((date(1997, 1, 1) - FIRST).days, n)]
    _w(pub / "glofas" / "concepcion.json", {"reanalysis": ga[: (date(2025, 5, 31) - date(1997, 1, 1)).days + 1], "operational": ga[(date(2023, 6, 1) - date(1997, 1, 1)).days :]})
    return r


def test_proxy_choice_is_by_out_of_sample_error_and_lag(root):
    proxies = load_proxies(Paths(root))
    dmh = json.loads((root / "data/published/v1/series" / f"{SID}.json").read_text("utf-8"))["observations"]
    d0 = date.fromisoformat(dmh[0]["date"])
    a = np.full((date.fromisoformat(dmh[-1]["date"]) - d0).days + 1, np.nan)
    for o in dmh:
        a[(date.fromisoformat(o["date"]) - d0).days] = o["value"]
    fits, pick = search_proxy(d0, a, proxies)
    assert pick is not None and pick.proxy == "ana-66825000"
    assert pick.lag == -LAG  # proxy(t - 8): la estación sigue al proxy
    assert pick.b == pytest.approx(0.9, abs=0.02) and pick.a == pytest.approx(1.2, abs=0.1)
    assert pick.sigma_cv < 0.05
    assert fits[0] is pick or fits[0].sigma_cv <= pick.sigma_cv * 1.1
    worse = next(f for f in fits if f.proxy == "ana-67100000")
    assert worse.sigma_cv > 10 * pick.sigma_cv and worse.r < 0.5


def test_reconstruction_priority_provenance_and_artifact(root):
    spec = StationSpec(SID, "Concepción", "concepcion")
    rec = reconstruct_station(Paths(root), spec, NOW)
    assert rec is not None and rec.station_id == SID
    i_dmh, i_old = rec.index(date(2025, 3, 3)), rec.index(date(1960, 5, 5))
    assert rec.qual[i_dmh] == "d" and rec.sigma[i_dmh] == 0
    assert rec.qual[i_old] == "p" and rec.sigma[i_old] >= rec.meta["method"]["sigma_new_m"]  # antes de 2021 suma el cambio de época
    m = rec.meta["method"]
    assert m["proxy_station"] == "ana-66825000" and m["lag_days"] == -LAG and m["kind"] == "regression"
    assert m["overlap_pearson_r"] > 0.99 and {c["proxy"] for c in m["candidates"]} >= {"ana-66825000", "ana-67100000"}
    art = rec.to_artifact(NOW)
    validate("reconstructed-series", art)
    assert art["station_id"] == SID and "Concepción" in art["limitations"][0]
    # reconstruido ≈ verdad sintética en el pasado
    truth_i = rec.index(date(1990, 6, 1))
    assert abs(rec.value[truth_i] - (1.2 + 0.9 * _river((LAST - FIRST).days + 1, 11)[(date(1990, 6, 1) - FIRST).days - LAG])) < 0.1


def test_reconstruction_never_touches_dmh_file_and_needs_inputs(root, tmp_path):
    p = root / "data" / "published" / "v1" / "series" / f"{SID}.json"
    before = p.read_bytes()
    reconstruct_station(Paths(root), StationSpec(SID, "Concepción", "concepcion"), NOW)
    assert p.read_bytes() == before
    assert reconstruct_station(Paths(tmp_path), StationSpec(SID, "Concepción", "concepcion"), NOW) is None


def test_extension_uses_longer_proxy_only_where_main_proxy_does_not_reach(tmp_path):
    n = (LAST - FIRST).days + 1
    prox = _river(n, 21)
    est = 0.5 + 1.0 * np.roll(prox, 3)
    pub = tmp_path / "data" / "published" / "v1"
    start_main = (date(2006, 1, 1) - FIRST).days
    _w(pub / "upstream" / "ina-57.json", {"observations": _obs(FIRST + timedelta(days=start_main), prox[start_main:], "o")})  # corto, bueno
    noisy = prox + np.random.default_rng(5).normal(0, 0.25, n)
    _w(pub / "upstream" / "ina-55.json", {"observations": _obs(FIRST, noisy, "o")})  # largo, peor (r ≥ 0,85)
    d0 = (date(2021, 1, 1) - FIRST).days
    _w(pub / "series" / "dmh-2000086255.json", {"observations": [{"date": (FIRST + timedelta(days=i)).isoformat(), "value": round(float(est[i]), 2), "quality": "raw", "source_dataset": "synthetic"} for i in range(d0, n)]})
    rec = reconstruct_station(Paths(tmp_path), StationSpec("dmh-2000086255", "Pilar", "pilar"), NOW)
    assert rec is not None
    ext = rec.meta["method"]["extension"]
    assert rec.meta["method"]["proxy_station"] == "ina-57" and ext["proxy_station"] == "ina-55"
    assert rec.first <= date(1925, 3, 1)
    i_ext, i_main = rec.index(date(1990, 1, 1)), rec.index(date(2010, 1, 1))
    assert rec.qual[i_ext] == "p" and rec.qual[i_main] == "p"
    assert rec.sigma[i_ext] > rec.sigma[i_main]  # la extensión es más incierta que el proxy principal


def test_run_station_end_to_end_and_withholds_poor_reconstruction(root, tmp_path):
    spec = STATIONS[SID]
    out = run_station(Paths(root), NOW, (7, 30, 60), spec)
    assert out["status"] == "published" and out["station_name"] == "Concepción"
    assert out["reconstruction"]["proxy_station"] == "ana-66825000" and out["reconstruction"]["lag_days"] == -LAG
    for r in out["rows"]:
        assert r[2] <= r[3] <= r[4]
    pub = root / "data" / "published" / "v1" / "outlook"
    for f in ("", ".evaluation", ".history", ".reconstructed"):
        assert (pub / f"{SID}{f}.json").exists()
    validate("outlook", json.loads((pub / f"{SID}.json").read_text("utf-8")))
    # la serie publicada de las demás estaciones empieza en 2020; período y cobertura describen la completa
    recon = json.loads((pub / f"{SID}.reconstructed.json").read_text("utf-8"))
    assert recon["observations"][0][0] >= "2020-01-01" and recon["period"]["start"] < "2000-01-01"
    assert recon["method"]["published_from"] == "2020-01-01"
    # datos viejos: se retiene con motivo
    stale = run_station(Paths(root), NOW + timedelta(days=10), (7, 30, 60), spec)
    assert stale["status"] == "withheld" and any("antigüedad" in x for x in stale["withheld_reasons"])
    # sin entradas: se saltea, no revienta
    assert run_station(Paths(tmp_path), NOW, (7,), spec)["status"] == "skipped"


def test_run_all_fails_soft_per_station(root):
    out = run_all(Paths(root), NOW, (7, 30, 60), stations=(SID, "dmh-2000086255"))  # Pilar no tiene datos: se saltea
    assert out[SID]["status"] == "published"
    assert out["dmh-2000086255"]["status"] == "skipped"


# ---------------- índice de lugares ----------------
def _fake_fetch(q: str) -> dict:
    if "admin_level\"=\"4\"" in q:
        return {"osm3s": {"timestamp_osm_base": "2026-12-23T00:00:00Z"}, "elements": [
            {"type": "relation", "id": 1, "tags": {"name": "Ñeembucú", "admin_level": "4"}, "center": {"lat": -26.9, "lon": -57.9}, "bounds": {"minlat": -27.5, "minlon": -58.6, "maxlat": -26.2, "maxlon": -57.1}},
            {"type": "relation", "id": 2, "tags": {"name": "Central", "admin_level": "4"}, "center": {"lat": -25.4, "lon": -57.4}, "bounds": {"minlat": -25.7, "minlon": -57.7, "maxlat": -25.1, "maxlon": -57.1}},
        ]}
    if "area(3600000001)" in q:
        return {"elements": [
            {"type": "node", "id": 10, "lat": -26.8617, "lon": -58.3053, "tags": {"name": "Pilar", "place": "city"}},
            {"type": "node", "id": 11, "lat": -26.8620, "lon": -58.3050, "tags": {"name": "Pilar", "place": "city"}},  # duplicado a < 2 km
            {"type": "relation", "id": 12, "tags": {"name": "Pilar", "admin_level": "8"}, "center": {"lat": -26.86, "lon": -58.3}, "bounds": {"minlat": -27, "minlon": -58.5, "maxlat": -26.7, "maxlon": -58.1}},
        ]}
    return {"elements": [{"type": "node", "id": 20, "lat": -25.3, "lon": -57.6, "tags": {"name": "Barrio Sajonia", "place": "suburb"}}, {"type": "node", "id": 21, "lat": -25.5, "lon": -57.5, "tags": {"place": "village"}}]}


def test_places_index_builds_validates_dedups_and_normalizes(tmp_path):
    doc = places.run_build(Paths(tmp_path), _fake_fetch, NOW, sleep=0)
    assert (tmp_path / "data" / "published" / "v1" / "places" / "index.json").exists()
    validate("places-index", doc)
    names = [(r[0], doc["types"][r[1]], doc["departments"][r[2]]) for r in doc["items"]]
    assert ("Ñeembucú", "departamento", "Ñeembucú") in names
    assert names.count(("Pilar", "ciudad", "Ñeembucú")) == 1  # duplicado cercano
    assert ("Pilar", "distrito", "Ñeembucú") in names and ("Barrio Sajonia", "barrio", "Central") in names
    assert not any(r[0] == "" for r in doc["items"])  # sin nombre: descartado
    dist = next(r for r in doc["items"] if r[0] == "Pilar" and doc["types"][r[1]] == "distrito")
    assert len(dist) == 6  # distrito con caja
    assert places.norm("Ñeembucú / Pilar") == "neembucu pilar"


def test_places_schema_rejects_extra_fields():
    with pytest.raises(ContractError):
        validate("places-index", {"dataset": "places-py", "extra": 1})
