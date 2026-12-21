import json
from datetime import UTC, date, datetime
from pathlib import Path

import httpx
import pytest

from pronostica_pipelines.adapters import dmh_emas as src
from pronostica_pipelines.emas import ingest_emas, merge_day
from pronostica_pipelines.io import read_json

FIX = Path(__file__).parent / "fixtures"
SNAP = (FIX / "emas_snapshot_synthetic.json").read_bytes()
DAILY = (FIX / "emas_daily_synthetic.json").read_bytes()
NOW = datetime(2026, 1, 15, 14, 25, tzinfo=UTC)


def run(paths, daily=DAILY, snap=SNAP, **kw):
    return ingest_emas(paths, now=NOW, fetch_snapshot=lambda: snap, fetch_daily=lambda d: daily, sleep=lambda s: None, **kw)


def test_fixtures_are_marked_synthetic():
    assert json.loads(SNAP)["synthetic"] is True and json.loads(DAILY)["synthetic"] is True


def test_parse_snapshot_classifies_and_rejects():
    s = src.parse_snapshot(SNAP)
    assert [x.code for x in s.stations] == ["T000000001", "T000000002", "T000000003", "T000000005", "T000000006"]
    assert s.rejected_stations == 1  # sin coordenadas: no se adivinan
    assert s.no_data == ["T000000005"]
    assert s.rejected_values == 1  # 999 mm en una lectura
    by = {r.code: r for r in s.readings}
    assert by["T000000006"].rain_mm is None and by["T000000001"].rain_mm == 0.2
    d = {c: (s.updated_at - by[c].obs_at).total_seconds() / 3600 for c in ("T000000001", "T000000002", "T000000003")}
    assert [src.classify_delay(d[c], s.thresholds) for c in d] == ["actualizado", "retraso_normal", "inactivo"]
    assert src.classify_delay(2.99, s.thresholds) == "actualizado" and src.classify_delay(3.0, s.thresholds) == "retraso_normal"


def test_parse_snapshot_rejects_bad_shape():
    with pytest.raises(src.EmasFormatError):
        src.parse_snapshot(b'{"x": 1}')
    with pytest.raises(src.EmasFormatError):
        src.parse_snapshot(b"<html>")


def test_parse_daily_skips_bad_rows():
    rows = src.parse_daily(DAILY)
    assert [(r.code, r.mm) for r in rows] == [("T000000001", 12.4), ("T000000003", 0.4)]
    assert rows[0].first_at == datetime(2026, 1, 15, 6, 0, tzinfo=UTC)
    with pytest.raises(src.EmasFormatError):
        src.parse_daily(b'{"status":"error"}')


def test_merge_day_counts_revisions():
    first = merge_day([], src.parse_daily(DAILY))
    assert first[0][4:] == [0, None]
    changed = json.loads(DAILY)
    changed["data"][0]["value"] = 15.0
    second = merge_day(first, src.parse_daily(json.dumps(changed)))
    assert second[0][1] == 15.0 and second[0][4:] == [1, 12.4]
    assert merge_day(second, src.parse_daily(json.dumps(changed))) == second  # idempotente
    third = merge_day(second, [])  # un código que desaparece se conserva
    assert [r[0] for r in third] == ["T000000001", "T000000003"]


def test_ingest_publishes_valid_idempotent_files(paths):
    r = run(paths)
    assert r["status"] == "success" and r["stations"] == 5 and r["fresh"] == 2 and r["rejected_stations"] == 1
    out = paths.published / "emas"
    latest = {s["code"]: s for s in read_json(out / "latest.json")["stations"]}
    assert latest["T000000001"]["status"] == "actualizado" and latest["T000000001"]["today_mm"] == 12.4
    assert latest["T000000002"]["status"] == "retraso_normal" and latest["T000000002"]["today_mm"] is None  # no se inventa un 0
    assert latest["T000000002"]["yesterday_mm"] == 0.0  # transmitió después del cierre de ayer y no figura con lluvia
    assert latest["T000000003"]["status"] == "inactivo" and latest["T000000003"]["yesterday_mm"] == 0.4
    assert latest["T000000005"]["status"] == "sin_datos" and latest["T000000005"]["obs_at"] is None
    assert read_json(out / "latest.json")["today"] == "2026-01-15"
    daily = read_json(out / "daily" / "2026.json")
    assert sorted(daily["days"]) == ["2026-01-14", "2026-01-15"]
    assert [r[0] for r in read_json(out / "recent.json")["rows"]] == ["T000000001", "T000000002", "T000000006"]
    before = {p.name: p.read_bytes() for p in out.rglob("*.json")}
    run(paths)
    assert before == {p.name: p.read_bytes() for p in out.rglob("*.json")}


def test_ingest_since_backfills_whole_range(paths):
    r = run(paths, since=date(2026, 1, 10))
    assert r["fetched_days"] == 6
    assert len(read_json(paths.published / "emas" / "daily" / "2026.json")["days"]) == 6


def test_recent_window_upserts_and_trims(paths):
    run(paths)
    later = SNAP.replace(b"2026-01-15T14:20:00+0000", b"2026-01-18T14:20:00+0000")
    ingest_emas(paths, now=NOW, fetch_snapshot=lambda: later, fetch_daily=lambda d: DAILY, sleep=lambda s: None)
    rows = read_json(paths.published / "emas" / "recent.json")["rows"]
    assert rows == []  # todas las lecturas quedaron fuera de las 48 h


def test_source_failure_keeps_published_data(paths):
    run(paths)
    out = paths.published / "emas"
    before = (out / "stations.json").read_bytes(), (out / "daily" / "2026.json").read_bytes()

    def boom():
        raise httpx.ConnectError("sin red")

    def boom_day(d):
        raise httpx.ConnectError("sin red")

    r = ingest_emas(paths, now=NOW, fetch_snapshot=boom, fetch_daily=boom_day, sleep=lambda s: None)
    assert r["status"] == "failed" and r["stations"] == 0
    assert ((out / "stations.json").read_bytes(), (out / "daily" / "2026.json").read_bytes()) == before
    latest = read_json(out / "latest.json")
    assert latest["run"]["status"] == "failed" and "sin red" in latest["run"]["error"]
    assert len(latest["stations"]) == 5  # los datos previos siguen ahí


def test_daily_failure_is_partial(paths):
    def boom_day(d):
        raise httpx.ReadTimeout("lento")

    r = ingest_emas(paths, now=NOW, fetch_snapshot=lambda: SNAP, fetch_daily=boom_day, sleep=lambda s: None)
    assert r["status"] == "partial" and r["fetched_days"] == 0
    latest = read_json(paths.published / "emas" / "latest.json")
    assert latest["stations"][0]["today_mm"] is None  # sin listado diario no se afirma 0 ni lluvia
