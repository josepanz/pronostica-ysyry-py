"""S4: parser genérico, correcciones, regla suspect, aislamiento por estación. Sin red ni PDFs."""

from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest

from pronostica_pipelines import catalog
from pronostica_pipelines.adapters import anuarios, dmh
from pronostica_pipelines.catalog import build_catalog, record_run
from pronostica_pipelines.ingest import ingest_anuarios, ingest_dmh
from pronostica_pipelines.io import ContractError, read_json, validate
from pronostica_pipelines.quality import apply_suspect_rule

from .conftest import ASUNCION_CFG, station_cfg

FIX = Path(__file__).parent / "fixtures"
NOW = datetime(2026, 12, 20, 11, tzinfo=UTC)
SID = "dmh-2000086218"
REAL_PARSE = anuarios.parse_table  # los tests de ingesta lo reemplazan por un doble


def table(name: str, year: int) -> anuarios.YearTable:
    return REAL_PARSE((FIX / name).read_text("utf-8"), year)


# ---- parser genérico (otra estación) ----


def test_generic_parser_other_station_with_comma_day_label_and_page_number():
    # Fuerte Olimpo 2021: día 31 impreso "31,0" y una línea suelta "30" a la derecha (nº de página)
    t = table("anuario_2021_fuerte_olimpo.txt", 2021)
    assert anuarios.validate_table(t) == []
    assert t.cells[(1, 31)] == (3.06, "3,06")
    assert t.cells[(2, 29)] == (None, "")
    assert len(anuarios.readings(t)) == 365


def test_generic_parser_star_means_no_data():
    t = table("anuario_2024_fuerte_olimpo.txt", 2024)
    assert any(raw == "*" for _, raw in t.cells.values())
    assert anuarios.validate_table(t) == []  # el resumen del propio PDF coincide con los días que sí hay
    rs = anuarios.readings(t)
    assert 300 < len(rs) < 366 and all(r.quality == "raw" for r in rs)
    assert not any(r.raw_value == "*" for r in rs)  # "sin datos" nunca se publica como valor


def test_title_regex_both_formats_and_name_normalisation():
    t2021 = "Tabla 5.16: Valores diarios del nivel del río Paraná, Itá Pirú.\nPromedio"
    t2025 = "Cuadro 5.7: Niveles diarios nivel del río Paraguay. Asunción.\nPromedio"
    assert anuarios.STATION_TITLE_RE.search(t2021).group("name") == "Itá Pirú"
    assert anuarios.STATION_TITLE_RE.search(t2025).group("name") == "Asunción"
    assert anuarios.norm_name("Itá Pirú") == anuarios.norm_name("Ita  Piru ")
    assert anuarios.norm_name("Salto del Guairá") == "salto del guaira"


def test_station_table_lines_and_dms():
    st = anuarios.parse_station_line('Capital Asunción 25◦ 16’ 33.53"S 57 ◦ 38’ 26.17" O 86218 01/01/1904')
    assert (st.name, st.lat, st.lon, st.omm) == ("Asunción", -25.27598, -57.6406, "86218")
    # "3" espurio tras los segundos de la latitud (Concepción) y "54o" por "54◦" (Salto del Guairá)
    c = anuarios.parse_station_line(
        'Concepción Concepción 23◦ 24’ 26.87"3 S 57◦ 27’ 16.54" O 2000086134 01/10/1909'
    )
    assert (c.name, c.lat) == ("Concepción", -23.40746)
    s = anuarios.parse_station_line(
        'Canindeyú Salto del Guairá 24◦ 16’ 38.99"S 54o 17’ 54.67" O 86210 23/12/2015'
    )
    assert (s.name, s.lon) == ("Salto del Guairá", -54.29852)
    n = anuarios.parse_station_line(
        'Alto Paraguay * Bahía Negra 20◦ 13’ 47.15"S 58◦ 10’ 3.25" O 86033 09/04/1931'
    )
    assert n.name == "Bahía Negra"
    assert anuarios.parse_station_line("Tabla 2.1: Estaciones Hidrológicas del Río Paraguay.") is None
    with pytest.raises(anuarios.AnuarioError):
        anuarios.dms_to_decimal('25◦ 75’ 33.53"S')


def test_parse_index_rows_and_extremes():
    rows = dmh.parse_index((FIX / "dmh_index_excerpt.html").read_text("utf-8"))
    assert [r.code for r in rows] == ["2000086009", "2000086218", "2000086210"]
    asu = rows[1]
    assert (asu.name, asu.river) == ("Asunción", "RIO PARAGUAY")
    assert (asu.min_value, asu.min_date, asu.max_value, asu.max_date) == (
        -1.61,
        date(2024, 11, 2),
        9.01,
        date(1983, 5, 29),
    )
    assert (
        rows[2].river == "RIO PARANA" and rows[2].max_value == 21.37
    )  # anomalía de la fuente: se publica tal cual


# ---- correcciones ----


def _correction(**kw):
    base = dict(
        station_id=SID, date=date(2021, 10, 6), source_dataset="dmh-anuario-hidrologico-2021",
        original_raw="0,75", corrected_value=-0.75, reason="signo menos omitido (test)",
        evidence=(("Evidencia de prueba", "https://example.org/e"),), decided_by="dueño del proyecto",
        decided_on="2026-12-20",
    )  # fmt: skip
    return anuarios.Correction(**{**base, **kw})


def _broken_2021():
    t = table("anuario_2021_asuncion.txt", 2021)
    assert t.cells[(10, 6)] == (-0.75, "-0,75")
    t.cells[(10, 6)] = (0.75, "0,75")  # simula el signo omitido
    return t


def test_correction_applied_before_validation_makes_year_valid():
    t = _broken_2021()
    assert anuarios.validate_table(t)  # sin corrección NO valida
    assert anuarios.apply_corrections(t, SID, [_correction()]) == []
    assert anuarios.validate_table(t) == []
    r = next(r for r in anuarios.readings(t) if r.date == date(2021, 10, 6))
    assert (r.value, r.quality, r.raw_value) == (-0.75, "estimated", "0,75")  # raw_value = texto original
    assert sum(x.quality == "estimated" for x in anuarios.readings(t)) == 1


def test_correction_not_applicable_when_cell_differs_or_other_station():
    t = _broken_2021()
    assert "no aplicable" in anuarios.apply_corrections(t, SID, [_correction(original_raw="0,99")])[0]
    assert anuarios.validate_table(t)  # sigue sin validar: no se publicaría
    assert anuarios.apply_corrections(t, "dmh-2000086210", [_correction()]) == []  # otra estación: no se toca
    assert t.cells[(10, 6)] == (0.75, "0,75")


def test_correction_that_does_not_fix_validation_leaves_year_rejected():
    t = _broken_2021()
    anuarios.apply_corrections(t, SID, [_correction(corrected_value=3.0)])
    assert anuarios.validate_table(t)


def _install_fake_pdf(paths, monkeypatch, tables_by_year):
    raw = paths.raw / "anuarios"
    raw.mkdir(parents=True)
    for y in (2021, 2022, 2023, 2024, 2025):
        (raw / f"{y}.pdf").write_bytes(b"%PDF fake")
    monkeypatch.setattr(anuarios, "find_table_texts", lambda p, names=None: {"asuncion": str(p.stem)})

    def fake_parse(text, year):
        if year not in tables_by_year:
            raise anuarios.AnuarioError("sin tabla")
        return tables_by_year[year]()

    monkeypatch.setattr(anuarios, "parse_table", fake_parse)


def _no_download(url, dest):
    raise AssertionError("sin red")


def test_ingest_with_correction_publishes_estimated_and_corrections_json(paths, monkeypatch):
    _install_fake_pdf(paths, monkeypatch, {2021: _broken_2021})
    runs, report = ingest_anuarios(
        paths, _no_download, lambda: NOW, with_siap=False, corrections=[_correction()]
    )
    assert report["years"][2021]["stations"]["2000086218"]["status"] == "published"
    assert report["years"][2021]["stations"]["2000086218"]["corrected"] == ["2021-10-06"]
    series = read_json(paths.published / "series" / f"{SID}.json")
    obs = next(o for o in series["observations"] if o["date"] == "2021-10-06")
    assert (obs["value"], obs["quality"], obs["raw_value"]) == (-0.75, "estimated", "0,75")
    assert sum(o["quality"] == "estimated" for o in series["observations"]) == 1
    out = paths.published / "corrections" / f"{SID}.json"
    cj = read_json(out)
    validate("corrections", cj)
    assert (
        cj["corrections"][0]["original_raw"] == "0,75"
        and cj["corrections"][0]["decided_by"] == "dueño del proyecto"
    )
    files = {p: p.read_bytes() for p in paths.published.rglob("*") if p.is_file() and p.name != "runs.json"}
    ingest_anuarios(
        paths, _no_download, lambda: NOW + timedelta(days=1), with_siap=False, corrections=[_correction()]
    )
    assert {
        p: p.read_bytes() for p in paths.published.rglob("*") if p.is_file() and p.name != "runs.json"
    } == files


def test_ingest_without_matching_correction_rejects_year_and_publishes_nothing(paths, monkeypatch):
    _install_fake_pdf(paths, monkeypatch, {2021: _broken_2021})
    _, report = ingest_anuarios(paths, _no_download, lambda: NOW, with_siap=False, corrections=[])
    assert report["years"][2021]["stations"]["2000086218"]["status"] == "rejected"
    assert not (paths.published / "series" / f"{SID}.json").exists()
    assert not (paths.published / "corrections").exists()


def test_corrections_schema_is_strict():
    base = {
        "station_id": SID, "unit": "m", "notes": [],
        "corrections": [{
            "date": "2021-10-06", "source_dataset": "x", "original_raw": "0,75", "corrected_value": -0.75,
            "quality": "estimated", "reason": "r", "evidence": [{"title": "t", "url": "u"}],
            "decided_by": "d", "decided_on": "2026-12-20",
        }],
    }  # fmt: skip
    validate("corrections", base)
    for mutate in (
        lambda d: d["corrections"][0].update(extra=1),
        lambda d: d["corrections"][0].update(evidence=[]),
        lambda d: d["corrections"][0].update(quality="raw"),
        lambda d: d.update(corrections=[]),
    ):
        bad = {**base, "corrections": [dict(base["corrections"][0])]}
        mutate(bad)
        with pytest.raises(ContractError):
            validate("corrections", bad)


def test_curated_corrections_file_is_wellformed():
    cs = anuarios.load_corrections()
    c = next(c for c in cs if c.date == date(2023, 1, 3))
    assert (c.station_id, c.original_raw, c.corrected_value, c.decided_on) == (
        SID,
        "0,25",
        -0.25,
        "2026-12-20",
    )
    assert c.source_dataset == "dmh-anuario-hidrologico-2023" and len(c.evidence) >= 2


# ---- regla suspect ----


def _series(*vals):
    return {"observations": [{"date": d, "value": v, "quality": q, "raw_value": f"{v}m"} for d, v, q in vals]}


def test_suspect_rule_flags_outside_extremes_without_touching_values():
    ext = {"min": 0.0, "max": 10.0, "as_of": "2026-12-20"}
    s = _series(("2026-12-01", 5.0, "raw"), ("2026-12-02", 10.5, "raw"), ("2026-12-03", -0.4, "raw"),
                ("2026-12-04", 21.37, "raw"), ("2026-12-21", 99.0, "raw"), ("2026-12-05", 99.0, "estimated"))  # fmt: skip  # noqa: E501
    assert apply_suspect_rule(s, ext) == 3
    q = {o["date"]: o["quality"] for o in s["observations"]}
    assert q == {"2026-12-01": "raw", "2026-12-02": "suspect", "2026-12-03": "suspect",
                 "2026-12-04": "suspect",
                 "2026-12-21": "raw",  # posterior al as_of: puede ser un récord legítimo
                 "2026-12-05": "estimated"}  # fmt: skip
    assert [o["value"] for o in s["observations"]][:4] == [5.0, 10.5, -0.4, 21.37]  # nunca se altera el valor
    ext["max"] = 30.0  # si la DMH amplía su máximo, deja de ser sospechoso
    apply_suspect_rule(s, ext)
    assert {o["date"]: o["quality"] for o in s["observations"]}["2026-12-04"] == "raw"
    assert apply_suspect_rule(s, None) == 0


def test_ingest_dmh_marks_suspect_idempotently(paths, html, monkeypatch):
    cfg = {
        **ASUNCION_CFG,
        "dmh_extremes": {"min": 0.0, "max": 8.0, "as_of": "2026-12-20"},
    }  # ventana real: 8,26 máx
    monkeypatch.setattr(catalog, "load_stations_config", lambda: [cfg])
    run = ingest_dmh(paths, lambda c: html, lambda: NOW)[0]
    assert run["status"] == "success"
    s = read_json(paths.published / "series" / f"{SID}.json")
    sus = [o for o in s["observations"] if o["quality"] == "suspect"]
    assert sus and all(o["value"] > 8.0 or o["value"] < 0 for o in sus)
    assert all(o["raw_value"].endswith("m") for o in s["observations"])
    validate("series", s)
    first = (paths.published / "series" / f"{SID}.json").read_bytes()
    ingest_dmh(paths, lambda c: html, lambda: NOW + timedelta(days=1))
    assert (paths.published / "series" / f"{SID}.json").read_bytes() == first


# ---- varias estaciones: aislamiento, pausa, frescura, runs ----

THREE = [ASUNCION_CFG, station_cfg("2000086010", "Fuerte Olimpo"), station_cfg("2000086033", "Bahía Negra")]


def test_failure_of_one_station_does_not_stop_the_others(paths, html, monkeypatch):
    monkeypatch.setattr(catalog, "load_stations_config", lambda: THREE)
    calls, sleeps = [], []

    def fetcher(code):
        calls.append(code)
        if code == "2000086010":
            raise ConnectionError("timeout")
        return html

    runs = ingest_dmh(paths, fetcher, lambda: NOW, sleep=sleeps.append)
    assert calls == ["2000086218", "2000086010", "2000086033"]  # 1 request por estación, en orden
    assert sleeps == [2.0, 2.0]  # pausa de 2 s entre requests (no antes del primero)
    assert [(r["dataset"], r["status"]) for r in runs] == [
        ("dmh-convencional-2000086218", "success"),
        ("dmh-convencional-2000086010", "failed"),
        ("dmh-convencional-2000086033", "success"),
    ]
    assert len({r["id"] for r in runs}) == 3  # ids únicos aun con el reloj fijo
    stations = {s["id"]: s for s in read_json(paths.published / "stations.json")["stations"]}
    assert stations["dmh-2000086218"]["freshness"]["status"] == "fresh"
    assert stations["dmh-2000086010"]["freshness"]["status"] == "failing"  # frescura por estación
    assert stations["dmh-2000086010"]["latest"] is None and stations["dmh-2000086010"]["location"] is None
    assert stations["dmh-2000086033"]["freshness"]["status"] == "fresh"
    assert not (paths.published / "series" / "dmh-2000086010.json").exists()


def test_parse_failure_of_one_station_is_isolated(paths, html, monkeypatch):
    monkeypatch.setattr(catalog, "load_stations_config", lambda: THREE[:2])
    runs = ingest_dmh(
        paths, lambda c: html if c == "2000086218" else "<html></html>", lambda: NOW, sleep=lambda s: None
    )
    assert [r["status"] for r in runs] == ["success", "failed"]
    assert "theDataTable" in runs[1]["error_message"]


def test_contract_error_in_one_station_is_isolated_then_reraised(paths, html, monkeypatch):
    monkeypatch.setattr(catalog, "load_stations_config", lambda: THREE[:2])
    import pronostica_pipelines.ingest as ing

    real = ing.write_validated
    seen = []

    def flaky(path, schema, data):
        seen.append(path.name)
        if path.name == "dmh-2000086218.json":
            raise ContractError("series: roto")
        return real(path, schema, data)

    monkeypatch.setattr(ing, "write_validated", flaky)
    with pytest.raises(ContractError):
        ingest_dmh(paths, lambda c: html, lambda: NOW, sleep=lambda s: None)
    assert "dmh-2000086010.json" in seen  # la segunda estación igual se procesó
    assert (paths.published / "series" / "dmh-2000086010.json").exists()
    runs = read_json(paths.published / "ingestion" / "runs.json")["runs"]
    assert {r["dataset"]: r["status"] for r in runs} == {
        "dmh-convencional-2000086218": "failed",
        "dmh-convencional-2000086010": "success",
    }


def test_runs_capped_per_dataset_and_total(paths):
    for day in range(8):
        t = NOW + timedelta(days=day)
        for code in ("2000086218", "2000086010"):
            record_run(paths, catalog.new_run("dmh", dmh.run_dataset(code), t, t, "success", read=15))
    runs = read_json(paths.published / "ingestion" / "runs.json")["runs"]
    assert len(runs) == 2 * catalog.RUNS_PER_DATASET <= 200
    assert runs[0]["started_at"] > runs[-1]["started_at"]  # más reciente primero


def test_legacy_asuncion_run_still_counts_for_freshness(paths, html):
    old = catalog.new_run("dmh", "dmh-nivel-rio-convencional", NOW, NOW, "success", read=15)
    record_run(paths, old)
    ingest_dmh(paths, lambda c: html, lambda: NOW)
    st = read_json(paths.published / "stations.json")["stations"][0]
    assert st["freshness"]["status"] == "fresh"


def test_location_null_is_valid_and_catalog_builds(paths, monkeypatch):
    monkeypatch.setattr(catalog, "load_stations_config", lambda: THREE)
    build_catalog(paths, NOW)
    sts = read_json(paths.published / "stations.json")["stations"]
    assert [s["location"] is None for s in sts] == [False, True, True]
    validate("stations", read_json(paths.published / "stations.json"))


def test_real_stations_config_is_consistent():
    """stations.yml real: 31 estaciones DMH, coordenadas solo con precisión 'source', extremos presentes."""
    import yaml

    from pronostica_pipelines.paths import CONFIG_DIR

    cfgs = yaml.safe_load((CONFIG_DIR / "stations.yml").read_text("utf-8"))["stations"]
    assert len(cfgs) == 31 and len({c["source_station_code"] for c in cfgs}) == 31
    assert all(len(c["source_station_code"]) == 10 for c in cfgs)
    located = [c for c in cfgs if c["location"]]
    assert len(located) == 16 and all(c["location"]["precision"] == "source" for c in located)
    assert all(
        bool(c["location"]) == bool(c.get("anuario_name")) for c in cfgs
    )  # coordenadas = tabla del anuario
    assert all(c["dmh_extremes"]["min"] <= c["dmh_extremes"]["max"] for c in cfgs)
