"""S25: períodos de retorno y familias afectadas."""

from __future__ import annotations

import copy
import json

import numpy as np
import pytest
from scipy import stats

from pronostica_pipelines import affected
from pronostica_pipelines import returnperiods as rp
from pronostica_pipelines.io import ContractError, validate
from pronostica_pipelines.paths import Paths

REAL = Paths()


def test_annual_maxima_coverage_and_current_year():
    rows = [[f"2000-{m:02d}-{d:02d}", 1.0 + m * 0.1, "p", None] for m in range(1, 13) for d in range(1, 29)]  # 336 días
    rows.append(["2000-07-15", 9.9, "p", None])
    rows += [["2001-01-01", 5.0, "p", None]]  # 1 día: sin cobertura
    rows += [[f"2026-{m:02d}-{d:02d}", 3.0, "d", None] for m in range(1, 13) for d in range(1, 29)]  # año en curso
    out = rp.annual_maxima_from_daily(rows)
    assert out == {2000: 9.9}


def test_gumbel_recovers_known_parameters_synthetic():
    rng = np.random.default_rng(1)
    sample = stats.gumbel_r.rvs(loc=5.0, scale=1.2, size=400, random_state=rng)  # sintético
    f = rp.fit(sample, "gumbel")
    assert f is not None
    loc, scale = f["params"]
    assert loc == pytest.approx(5.0, abs=0.2) and scale == pytest.approx(1.2, abs=0.15)
    lv = rp.levels(f["params"], "gumbel", [2, 100])
    # nivel de 100 años de una Gumbel: loc - scale * ln(-ln(1 - 1/100))
    assert lv[1] == pytest.approx(5.0 - 1.2 * np.log(-np.log(0.99)), abs=0.5)
    assert lv[0] < lv[1]


def test_analysis_is_deterministic_and_levels_increase():
    maxima = {1980 + i: float(v) for i, v in enumerate(stats.gumbel_r.rvs(loc=5, scale=1.3, size=50, random_state=np.random.default_rng(3)))}
    a = rp.analyze(maxima, "gev", n_boot=60)
    b = rp.analyze(maxima, "gev", n_boot=60)
    assert a == b
    lv = [x["level_m"] for x in a["levels"]]
    assert lv == sorted(lv)
    for x in a["levels"]:
        assert x["ci_low_m"] <= x["level_m"] + 0.5 and x["ci_high_m"] >= x["level_m"] - 0.5
        assert x["ci_low_m"] < x["ci_high_m"]


def test_empirical_points_weibull():
    pts = rp.empirical_points({2000: 3.0, 2001: 5.0, 2002: 4.0})
    assert [(p["year"], p["return_period_years"]) for p in pts] == [(2001, 4.0), (2002, 2.0), (2000, 1.33)]


def test_bid_table_is_converted_with_the_gauge_zero():
    bid = rp.build_bid(rp.load_bid())
    by_t = {r["return_period_years"]: r for r in bid["levels"]}
    assert by_t[100]["level_msnm"] == 62.74 and by_t[100]["level_m"] == 8.7
    assert by_t[2]["level_m"] == 5.14 and by_t[500]["level_m"] == 9.35
    assert [r["level_m"] for r in bid["levels"]] == sorted(r["level_m"] for r in bid["levels"])
    assert bid["source"]["code"] == "IDB-TN-02494" and bid["source"]["page_printed"] == 74
    # el cero de la escala es el mismo que usa la conversión a cota del proyecto
    import yaml

    gd = yaml.safe_load((rp.CURATED_DIR / "gauge_datum.yml").read_text("utf-8"))
    assert gd["stations"][0]["zero_msnm"] == bid["zero_msnm"]


def test_published_return_periods_cover_the_contract_and_the_bid_table():
    doc = json.loads((REAL.published / "return-periods" / f"{rp.STATION_ID}.json").read_text("utf-8"))
    validate("return-periods", doc)
    ids = {a["id"] for a in doc["own"]}
    assert doc["headline_id"] in ids
    assert doc["return_periods_years"] == rp.RETURN_PERIODS
    bad = copy.deepcopy(doc)
    bad["extra"] = 1
    with pytest.raises(ContractError):
        validate("return-periods", bad)


QUOTE_HTML = '<p>afectaron a unas 41.000 <a href="/x">familias</a> , equivalentes a aproximadamente 160.000&nbsp;personas</p>'


def test_check_quote_tolerates_markup_and_punctuation_gaps():
    assert affected.check_quote(QUOTE_HTML, "unas 41.000 familias, equivalentes a aproximadamente 160.000 personas")
    assert not affected.check_quote(QUOTE_HTML, "unas 51.000 familias")


def test_curated_affected_is_consistent():
    cur = affected.load_curated()
    affected.validate_curated(cur)
    assert all(r["url"].startswith("https://") and r["quote"] for r in cur["records"])
    bad = copy.deepcopy(cur)
    bad["records"][0]["metric"] = "inventada"
    with pytest.raises(ValueError):
        affected.validate_curated(bad)
    late = copy.deepcopy(cur)
    late["records"][0]["as_of"] = "2099-01-01"
    with pytest.raises(ValueError):
        affected.validate_curated(late)


def test_build_affected_verify_with_fake_fetcher(tmp_path):
    cur = affected.load_curated()
    cur = {**cur, "records": cur["records"][:2]}
    pages = {cur["records"][0]["url"]: cur["records"][0]["quote"], cur["records"][1]["url"]: "otra cosa"}
    calls = []

    def fake(url):
        calls.append(url)
        return f"<p>{pages[url]}</p>"

    doc = affected.build_affected(Paths(tmp_path), verify=True, fetcher=fake, sleep=lambda s: None, curated=cur)
    verdicts = {r["quote"]: r["quote_verified"] for r in doc["records"]}
    assert verdicts[cur["records"][0]["quote"]] is True and verdicts[cur["records"][1]["quote"]] is False
    validate("affected", doc)
    # sin --verify conserva el veredicto previo y no descarga
    again = affected.build_affected(Paths(tmp_path), verify=False, fetcher=fake, curated=cur)
    assert {r["quote"]: r["quote_verified"] for r in again["records"]} == verdicts
    assert len(calls) == len(set(calls)) == 2


def test_published_affected_values_match_the_curated_file():
    doc = json.loads((REAL.published / "affected" / "latest.json").read_text("utf-8"))
    validate("affected", doc)
    cur = affected.load_curated()
    assert sorted((r["metric"], r["as_of"], r["value"]) for r in doc["records"]) == sorted((r["metric"], r["as_of"], r["value"]) for r in cur["records"])
