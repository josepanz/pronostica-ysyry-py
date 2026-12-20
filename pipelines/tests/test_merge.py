from datetime import UTC, date, datetime

from pronostica_pipelines.adapters.dmh import Reading
from pronostica_pipelines.io import validate
from pronostica_pipelines.merge import compute_gaps, merge_series, to_csv

T1 = datetime(2026, 12, 20, 11, tzinfo=UTC)
T2 = datetime(2026, 12, 21, 11, tzinfo=UTC)


def r(d, v):
    return Reading(date(2026, 12, d), v, f"{v}m")


def test_upsert_revision_and_first_seen():
    s, st = merge_series(None, "dmh-1", [r(18, 1.0), r(19, 2.0)], "ds", T1)
    assert st.added == 2
    s, st = merge_series(s, "dmh-1", [r(19, 2.5), r(20, 3.0)], "ds", T2)
    assert (st.added, st.revised) == (1, 1)
    obs = {o["date"]: o for o in s["observations"]}
    assert obs["2026-12-19"]["value"] == 2.5
    assert obs["2026-12-19"]["first_seen_at"] == "2026-12-20T11:00:00Z"
    assert s["revisions"] == [
        {"date": "2026-12-19", "previous_value": 2.0, "new_value": 2.5, "detected_at": "2026-12-21T11:00:00Z"}
    ]
    validate("series", s)


def test_never_deletes_and_idempotent():
    s, _ = merge_series(None, "dmh-1", [r(10, 1.0), r(11, 1.1)], "ds", T1)
    s, _ = merge_series(s, "dmh-1", [r(20, 2.0)], "ds", T2)
    assert len(s["observations"]) == 3
    import copy

    before = copy.deepcopy(s)
    s, st = merge_series(s, "dmh-1", [r(20, 2.0), r(11, 1.1)], "ds", T2)
    assert st.written == 0 and s == before


def test_gaps():
    assert compute_gaps(["2026-12-10", "2026-12-11", "2026-12-15", "2026-12-17"]) == [
        {"from": "2026-12-12", "to": "2026-12-14"},
        {"from": "2026-12-16", "to": "2026-12-16"},
    ]
    assert compute_gaps(["2026-12-10"]) == []


def test_csv():
    s, _ = merge_series(None, "dmh-1", [r(19, 2.0)], "ds", T1)
    assert to_csv(s) == "date,value,unit,quality,source_dataset\n2026-12-19,2.0,m,raw,ds\n"
