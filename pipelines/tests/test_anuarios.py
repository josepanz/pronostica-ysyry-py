"""Anuarios DMH: parser, validación, merge e idempotencia. Sin red ni PDFs (fixtures = texto de la tabla)."""

from datetime import UTC, datetime
from pathlib import Path

import pytest

from pronostica_pipelines.adapters import anuarios
from pronostica_pipelines.adapters.dmh import Reading
from pronostica_pipelines.ingest import ingest_anuarios
from pronostica_pipelines.io import read_json
from pronostica_pipelines.merge import merge_series

FIX = Path(__file__).parent / "fixtures"
SID = "dmh-2000086218"


def table(year: int) -> anuarios.YearTable:
    return anuarios.parse_table((FIX / f"anuario_{year}_asuncion.txt").read_text("utf-8"), year)


def test_parse_dot_decimal_with_blank_cells():
    t = table(2022)  # punto decimal; feb 29-31 y meses de 30 días en blanco; "31.0" como etiqueta de día
    assert t.cells[(1, 1)] == (-0.38, "-0.38")
    assert t.cells[(2, 29)] == (None, "")
    assert t.cells[(7, 31)] == (0.85, "0.85")  # la columna no se corre por las celdas vacías
    assert t.cells[(12, 31)] == (-0.17, "-0.17")
    assert t.maximum[10] == 3.59 and t.minimum[0] == -0.38


def test_parse_comma_decimal_and_dash_is_missing():
    t = table(2021)
    assert t.cells[(2, 4)] == (4.19, "4,19")
    assert t.cells[(2, 29)] == (None, "-")  # '-' = sin dato, nunca 0
    assert t.cells[(1, 31)][0] == 3.29


def test_valid_years_and_reading_counts():
    for y in (2021, 2022):
        t = table(y)
        assert anuarios.validate_table(t) == []
        rs = anuarios.readings(t)
        assert len(rs) == 365  # 2021 y 2022 no son bisiestos; sin días inexistentes
        assert rs[0].date.isoformat() == f"{y}-01-01" and rs[-1].date.isoformat() == f"{y}-12-31"


def test_leap_year_feb_29_is_a_valid_day():
    t = table(2022)
    t.year = 2024  # bisiesto: el 29-feb existe y está vacío en este cuerpo => queda sin dato, no se inventa
    assert not any("inexistente" in p for p in anuarios.validate_table(t))
    assert len(anuarios.readings(t)) == 365
    t.cells[(2, 29)] = (0.5, "0.5")
    assert len(anuarios.readings(t)) == 366


def test_validation_fails_on_altered_mean_max_min():
    t = table(2021)
    t.mean[3] += 0.05
    t.maximum[5] += 0.02
    t.minimum[8] -= 0.02
    problems = anuarios.validate_table(t)
    assert any("promedio" in p and "mes 4" in p for p in problems)
    assert any("máximo" in p and "mes 6" in p for p in problems)
    assert any("mínimo" in p and "mes 9" in p for p in problems)


def test_validation_tolerances():
    t = table(2021)
    t.mean[0] += 0.015  # dentro de 0,02
    t.maximum[1] += 0.005  # dentro de 0,01
    assert anuarios.validate_table(t) == []


def test_validation_rejects_value_on_nonexistent_day():
    t = table(2022)
    t.cells[(2, 30)] = (1.0, "1.0")
    assert any("día inexistente" in p for p in anuarios.validate_table(t))


def test_parse_errors():
    with pytest.raises(anuarios.AnuarioError):
        anuarios.parse_table("sin tabla", 2021)
    text = (FIX / "anuario_2021_asuncion.txt").read_text("utf-8")
    broken = "\n".join(line for line in text.splitlines() if not line.lstrip().startswith("17 "))
    with pytest.raises(anuarios.AnuarioError, match="faltan filas"):
        anuarios.parse_table(broken, 2021)


NOW = datetime(2026, 12, 21, tzinfo=UTC)


def test_merge_anuario_prevails_and_records_revision():
    existing, _ = merge_series(
        None, SID, [Reading(_d("2021-01-01"), 9.99, "9.99m")], "dmh-nivel-rio-convencional", NOW
    )
    series, stats = merge_series(
        existing, SID, [Reading(_d("2021-01-01"), 0.9, "0,90"), Reading(_d("2021-01-02"), 0.79, "0,79")],
        "dmh-anuario-hidrologico-2021", NOW, prevail=True,
    )  # fmt: skip
    assert stats.added == 1 and stats.revised == 1
    o = series["observations"][0]
    assert (
        o["value"] == 0.9
        and o["source_dataset"] == "dmh-anuario-hidrologico-2021"
        and o["raw_value"] == "0,90"
    )
    assert series["revisions"] == [
        {
            "date": "2021-01-01",
            "previous_value": 9.99,
            "new_value": 0.9,
            "detected_at": "2026-12-21T00:00:00Z",
        }
    ]


def _d(s):
    return datetime.fromisoformat(s).date()


def _fake_downloader(url, dest):  # no debería llamarse: los PDFs ya están "descargados"
    raise AssertionError("sin red")


def test_ingest_anuarios_publishes_valid_years_and_rejects_bad(paths, monkeypatch):
    raw = paths.raw / "anuarios"
    raw.mkdir(parents=True)
    for y in (2021, 2022, 2023, 2024, 2025):
        (raw / f"{y}.pdf").write_bytes(b"%PDF fake")
    good = {y: table(y) for y in (2021, 2022)}
    bad = table(2021)
    bad.year = 2023
    bad.mean[0] += 0.5  # 2023 no valida
    tables = {2021: good[2021], 2022: good[2022], 2023: bad}

    def fake_parse(_text, year):
        if year not in tables:
            raise anuarios.AnuarioError("sin tabla")
        return tables[year]

    monkeypatch.setattr(anuarios, "find_table_texts", lambda p, names=None: {"asuncion": ""})
    monkeypatch.setattr(anuarios, "parse_table", fake_parse)
    clock = lambda: NOW  # noqa: E731
    runs, report = ingest_anuarios(paths, _fake_downloader, clock, with_siap=False, corrections=[])
    status = {r["dataset"][-4:]: r["status"] for r in runs}
    assert status == {
        "2021": "success",
        "2022": "success",
        "2023": "partial",
        "2024": "partial",  # la tabla de la estación no se pudo parsear: esa estación-año se omite
        "2025": "partial",
    }
    assert "NO publicadas" in next(r for r in runs if r["dataset"].endswith("2023"))["error_message"]
    assert report["years"][2023]["stations"]["2000086218"]["status"] == "rejected"
    assert report["years"][2024]["stations"]["2000086218"]["status"] == "failed"

    j = paths.published / "series" / f"{SID}.json"
    c = j.with_suffix(".csv")
    first = (j.read_bytes(), c.read_bytes())
    series = read_json(j)
    assert len(series["observations"]) == 730
    assert {o["source_dataset"] for o in series["observations"]} == {
        "dmh-anuario-hidrologico-2021", "dmh-anuario-hidrologico-2022"
    }  # fmt: skip
    assert all(o["quality"] == "raw" for o in series["observations"])
    # 2022-12-31 → 2022 termina; 2023 no se publicó: no hay datos de 2023 ni rellenos
    assert series["observations"][-1]["date"] == "2022-12-31"

    ingest_anuarios(paths, _fake_downloader, lambda: replace_day(NOW), with_siap=False, corrections=[])
    # idempotente
    assert (j.read_bytes(), c.read_bytes()) == first


def replace_day(dt):
    return dt.replace(day=dt.day + 1)


def test_siap_comparison():
    t = table(2021)
    siap = {2021: [t.maximum[m] for m in range(12)]}
    siap[2021][1] = 4.0
    res = anuarios.compare_siap(t, siap)
    assert res["compared"] == 12 and res["matches"] == 11
    assert res["mismatches"] == [{"month": 2, "anuario": 4.72, "siap": 4.0}]
    assert anuarios.compare_siap(t, {})["compared"] == 0
