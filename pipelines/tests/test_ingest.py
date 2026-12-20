from datetime import UTC, datetime, timedelta

import pytest

from pronostica_pipelines.catalog import build_catalog, freshness
from pronostica_pipelines.ingest import ingest_dmh
from pronostica_pipelines.io import ContractError, read_json, validate

SID = "dmh-2000086218"


def clock_at(dt):
    return lambda: dt


def test_ingest_idempotent_and_valid(paths, html):
    t = datetime(2026, 12, 20, 11, tzinfo=UTC)
    run = ingest_dmh(paths, lambda c: html, clock_at(t))[0]
    assert run["status"] == "success" and run["records_written"] == run["records_read"]
    j = paths.published / "series" / f"{SID}.json"
    c = j.with_suffix(".csv")
    a_json, a_csv = j.read_bytes(), c.read_bytes()
    run2 = ingest_dmh(paths, lambda c: html, clock_at(t + timedelta(days=1)))[0]
    assert run2["records_written"] == 0
    assert j.read_bytes() == a_json and c.read_bytes() == a_csv
    assert b"\r" not in a_json and b"\r" not in a_csv
    assert len(read_json(paths.published / "ingestion" / "runs.json")["runs"]) == 2


def test_network_failure_preserves_data(paths, html):
    t = datetime(2026, 12, 20, 11, tzinfo=UTC)
    ingest_dmh(paths, lambda c: html, clock_at(t))
    j = paths.published / "series" / f"{SID}.json"
    before = j.read_bytes()

    def boom(code):
        raise ConnectionError("sin red")

    run = ingest_dmh(paths, boom, clock_at(t + timedelta(days=1)))[0]
    assert run["status"] == "failed" and "sin red" in run["error_message"]
    assert j.read_bytes() == before
    st = read_json(paths.published / "stations.json")["stations"][0]
    assert st["freshness"]["status"] == "failing"
    assert st["latest"]["date"] == "2026-12-20"


def test_empty_table_is_failed_run(paths):
    run = ingest_dmh(paths, lambda c: "<html></html>", clock_at(datetime(2026, 12, 20, tzinfo=UTC)))[0]
    assert run["status"] == "failed"
    assert not (paths.published / "series").exists()
    assert read_json(paths.published / "stations.json")["stations"][0]["freshness"]["status"] == "failing"


def test_catalog_validates_and_sources_stable(paths):
    t = datetime(2026, 12, 20, 11, tzinfo=UTC)
    build_catalog(paths, t)
    first = (paths.published / "sources.json").read_bytes()
    build_catalog(paths, t + timedelta(days=3))
    assert (paths.published / "sources.json").read_bytes() == first
    assert (paths.published / "events" / "1983.json").exists()
    st = read_json(paths.published / "stations.json")["stations"][0]
    assert st["freshness"]["status"] == "never" and st["latest"] is None
    assert st["location"]["precision"] != "surveyed"


def test_freshness_rules():
    now = datetime(2026, 12, 20, 15, tzinfo=UTC)
    ok = {"status": "success", "started_at": "2026-12-20T11:00:00Z", "finished_at": "2026-12-20T11:00:01Z"}
    assert freshness([ok], {"date": "2026-12-18", "value": 1}, now)["status"] == "fresh"
    assert freshness([ok], {"date": "2026-12-17", "value": 1}, now)["status"] == "stale"
    assert (
        freshness([{**ok, "status": "failed"}, ok], {"date": "2026-12-20", "value": 1}, now)["status"]
        == "failing"
    )
    assert freshness([{**ok, "status": "failed"}], None, now)["status"] == "failing"
    assert freshness([], None, now)["status"] == "never"


def test_schema_validation_rejects_bad_data():
    with pytest.raises(ContractError):
        validate("runs", {"runs": [{"id": "x"}]})
    with pytest.raises(ContractError):
        validate("stations", {"generated_at": "ayer", "stations": []})


def test_annual_extremes_published_and_valid(paths):
    from pronostica_pipelines.catalog import build_annual_extremes

    assert build_annual_extremes(paths) == 47
    d = read_json(paths.published / "annual-extremes" / f"{SID}.json")
    validate("annual-extremes", d)
    by_year = {y["year"]: y for y in d["years"]}
    assert (by_year[1983]["max"], by_year[1983]["partial_until"]) == (9.01, None)
    assert by_year[2024]["min"] == -1.61
    assert by_year[2026]["partial_until"] == "2026-06-17"
    assert d["transcription"]["verified_by_second_reader"] is False
    assert len(d["evidence_sha256"]) == 64 and d["notes"]


def test_annual_extremes_schema_rejects_extra_fields(paths):
    from pronostica_pipelines.catalog import build_annual_extremes

    build_annual_extremes(paths)
    d = read_json(paths.published / "annual-extremes" / f"{SID}.json")
    d["years"][0]["date"] = "1980-01-01"
    with pytest.raises(ContractError):
        validate("annual-extremes", d)
