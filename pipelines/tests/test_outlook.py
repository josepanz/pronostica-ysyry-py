"""S16: serie reconstruida, modelos, backtest y corrida de la perspectiva con datos SINTÉTICOS (`"synthetic": true`)."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import numpy as np
import pytest

from pronostica_pipelines.io import ContractError, validate
from pronostica_pipelines.outlook import backtest as bt
from pronostica_pipelines.outlook.data import build_data
from pronostica_pipelines.outlook.models import analog_detail, predict_models
from pronostica_pipelines.outlook.reconstruct import STATION_ID, build
from pronostica_pipelines.outlook.run import run_outlook, verify
from pronostica_pipelines.paths import Paths

pytestmark = pytest.mark.synthetic_fixture
LAST = date(2026, 12, 20)
FIRST = date(1925, 1, 2)
NOW = datetime(2026, 12, 21, 12, 0, tzinfo=UTC)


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


@pytest.fixture(scope="module")
def root(tmp_path_factory) -> Path:
    r = tmp_path_factory.mktemp("outlook")
    pub = r / "data" / "published" / "v1"
    n = (LAST - FIRST).days + 1
    asu = _river(n, 1)
    pil = np.roll(asu, 1) + 0.5  # Pilcomayo(t+1) ≈ Asunción(t) + 0.5 (⇒ offset -0.5)
    pil_obs = [[(FIRST + timedelta(days=i)).isoformat(), round(float(v), 3), "o"] for i, v in enumerate(pil)]
    # huecos
    pil_obs = [o for k, o in enumerate(pil_obs) if not (k % 500 < 3)]
    _w(pub / "upstream" / "ina-55.json", {"observations": pil_obs})
    lad = _river(n, 2) * 0.5 + 0.5 * np.roll(asu, 20)
    _w(pub / "upstream" / "ana-66825000.json", {"observations": [[(FIRST + timedelta(days=i)).isoformat(), round(float(v), 3), "c"] for i, v in enumerate(lad)]})
    _w(pub / "upstream" / "ana-67100000.json", {"observations": [[(FIRST + timedelta(days=i)).isoformat(), round(float(v), 3), "c"] for i, v in enumerate(lad + 1)]})
    start_dmh = (date(2021, 1, 1) - FIRST).days
    dmh = [{"date": (FIRST + timedelta(days=i)).isoformat(), "value": round(float(asu[i]), 2), "quality": "raw", "source_dataset": "synthetic"} for i in range(start_dmh, n) if not (date(2026, 1, 1) <= FIRST + timedelta(days=i) <= date(2026, 12, 5))]
    _w(pub / "series" / f"{STATION_ID}.json", {"observations": dmh})
    yrs = []
    for y in range(1980, 2020):
        i0, i1 = (date(y, 1, 1) - FIRST).days, (date(y, 12, 31) - FIRST).days
        yrs.append({"year": y, "max": round(float(asu[i0 : i1 + 1].max()), 2), "min": round(float(asu[i0 : i1 + 1].min()), 2)})
    _w(pub / "annual-extremes" / f"{STATION_ID}.json", {"years": yrs})
    i_p = (date(2026, 6, 1) - FIRST).days
    _w(pub / "press" / f"{STATION_ID}.json", {"records": [{"reading_date": "2026-06-01", "level_m": round(float(asu[i_p]), 2), "quote_verified": True}]})
    q = np.exp(6 + 0.25 * asu)
    ga = [[(FIRST + timedelta(days=i)).isoformat(), float(q[i])] for i in range((date(1997, 1, 1) - FIRST).days, n)]
    _w(pub / "glofas" / "asuncion.json", {"reanalysis": ga[: (date(2025, 5, 31) - date(1997, 1, 1)).days + 1], "operational": ga[(date(2023, 6, 1) - date(1997, 1, 1)).days :]})
    return r


def test_reconstruction_priority_provenance_and_offset(root):
    rec = build(Paths(root), NOW)
    assert rec is not None
    assert rec.meta["method"]["offset_new_m"] == pytest.approx(-0.5, abs=0.02)
    assert rec.meta["method"]["offset_old_m"] == pytest.approx(-0.5, abs=0.05)
    i_dmh = rec.index(date(2025, 3, 3))
    i_gap = rec.index(date(2026, 3, 3))
    i_old = rec.index(date(1960, 5, 5))
    assert rec.qual[i_dmh] == "d" and rec.sigma[i_dmh] == 0
    assert rec.qual[i_gap] == "p" and rec.sigma[i_gap] > 0
    assert rec.qual[i_old] == "p"
    assert rec.meta["coverage"]["by_quality"]["i"] > 0  # huecos cortos interpolados
    assert rec.meta["press_check"]["n"] == 1 and rec.meta["press_check"]["mae_m"] < 0.2
    art = rec.to_artifact(NOW)
    validate("reconstructed-series", art)
    assert all(len(o) == 4 for o in art["observations"])


def test_reconstruction_never_touches_dmh_file(root):
    p = root / "data" / "published" / "v1" / "series" / f"{STATION_ID}.json"
    before = p.read_bytes()
    build(Paths(root), NOW)
    assert p.read_bytes() == before


def test_reconstruction_without_inputs_is_none(tmp_path):
    assert build(Paths(tmp_path), NOW) is None


def test_models_beat_persistence_on_seasonal_synthetic(root):
    rec = build(Paths(root), NOW)
    d = build_data(Paths(root), rec)
    res = bt.run_backtest(d, (30,), first_test_year=1990)
    sm = bt.summarize(res, d, (30,))
    s = sm[("nov_ene", "larga", 30)] if ("nov_ene", "larga", 30) in sm else None
    # la ventana `larga` es 1945-2009: hay datos
    assert s is not None
    assert set(s) >= {"persist", "clim", "clim_change", "analog", "ridge_loc", "ridge_up"}
    for v in s.values():
        assert 0 <= v["coverage"] <= 1 and v["n"] >= 20
    # una serie con ciclo anual fuerte: la climatología del cambio no debe ser peor que persistir por mucho
    assert s["clim_change"]["mae"] <= s["persist"]["mae"] * 1.2


def test_no_leakage_training_targets_end_before_block(root):
    rec = build(Paths(root), NOW)
    d = build_data(Paths(root), rec)
    # con horizonte 60 y un solo bloque, el modelo no puede usar orígenes cuyo objetivo caiga dentro del bloque
    o = np.array([(date(1999, 12, 10) - d.first).days])
    start = (date(2000, 1, 1) - d.first).days
    tr = np.arange(100, d.n, 2)
    tr = tr[tr + 60 < start]
    p1 = predict_models(d, tr, o, 60, 12, ("ridge_loc",))["ridge_loc"]
    d2 = build_data(Paths(root), rec)
    d2.x[start:] = 99.0  # corromper el futuro: no debe cambiar nada
    p2 = predict_models(d2, tr, o, 60, 12, ("ridge_loc",))["ridge_loc"]
    # el origen y sus rasgos están antes del bloque ⇒ idénticos
    assert np.allclose(p1, p2, equal_nan=True)


def test_selection_prefers_baseline_unless_candidate_wins():
    summ = {
        ("nov_ene", "seleccion", 30): {"persist": {"pinball": 1.0}, "clim": {"pinball": 2.0}, "clim_change": {"pinball": 0.9}, "analog": {"pinball": 0.895}, "ridge_loc": {"pinball": 0.7}},
        ("nov_ene", "confirmacion", 30): {"persist": {"pinball": 1.0}, "clim": {"pinball": 2.0}, "clim_change": {"pinball": 0.9}, "analog": {"pinball": 0.8}, "ridge_loc": {"pinball": 0.95}},
    }
    sel = bt.select(summ, (30,))
    assert sel[30]["model"] == "clim_change"  # analog gana < 2 %; ridge_loc empeora en confirmación
    summ[("nov_ene", "confirmacion", 30)]["ridge_loc"]["pinball"] = 0.85
    assert bt.select(summ, (30,))[30]["model"] == "ridge_loc"


def test_conformal_margin_and_apply():
    class D:  # noqa: D106
        def year(self):
            return np.full(5000, 2000)

        def month(self):
            return np.full(5000, 12)

    rng = np.random.default_rng(0)
    y = rng.normal(0, 1, 500)
    arr = np.column_stack([np.arange(500), y, np.full(500, -0.5), np.zeros(500), np.full(500, 0.5)])
    delta = bt.conformal_margin(arr, D(), 1990)
    q = bt.apply_margin(arr[:, 2:5], delta)
    cover = np.mean((y >= q[:, 0]) & (y <= q[:, 2]))
    assert 0.77 <= cover <= 0.85


def test_analog_detail_lists_distinct_years(root):
    rec = build(Paths(root), NOW)
    d = build_data(Paths(root), rec)
    o = int(np.nonzero(np.isfinite(d.x))[0][-1])
    an = analog_detail(d, o, (42, 70), k_list=5)
    assert len(an) == 5 and len({a["year"] for a in an}) == 5
    assert all(set(a["levels_at_horizon_m"]) == {"42", "70"} for a in an)


def test_verify_compares_with_observed_dmh_only(root):
    rec = build(Paths(root), NOW)
    run = {"origin_date": "2026-12-06", "points": [[7, 0.0, 5.0, 10.0], [14, 0.0, 5.0, 10.0], [28, 0.0, 5.0, 10.0]]}
    ver = verify([run], rec)
    hs = {r["horizon_days"]: r for r in ver["by_horizon"]}
    assert 7 in hs and 14 in hs and 28 not in hs  # 2027-01-03 todavía no existe
    assert hs[7]["n"] == 1 and hs[7]["coverage"] in (0.0, 1.0)


def test_run_outlook_end_to_end_synthetic(root):
    out = run_outlook(Paths(root), NOW, grid_h=(7, 30, 60))
    assert out["status"] == "published"
    assert out["origin"]["date"] == "2026-12-20"
    assert "no oficial" in out["disclaimer"].lower() and "puede fallar" in out["disclaimer"].lower()
    for r in out["rows"]:
        assert r[2] <= r[3] <= r[4]
    assert out["rows"][0][2] == out["rows"][0][4] == out["origin"]["level_m"]
    assert out["rows"][-1][0] <= "2027-03-31"
    assert out["horizon_days"] == 60  # la grilla de la prueba llega a 60 días ⇒ solo cae el 31-01 (h = 42)
    assert [k["date"] for k in out["key_dates"]] == ["2027-01-31"]
    pub = root / "data" / "published" / "v1" / "outlook"
    for f in ("", ".evaluation", ".history", ".reconstructed"):
        assert (pub / f"{STATION_ID}{f}.json").exists()
    # segunda corrida el mismo día: el historial no duplica
    run_outlook(Paths(root), NOW, grid_h=(7, 30, 60))
    hist = json.loads((pub / f"{STATION_ID}.history.json").read_text("utf-8"))
    assert len(hist["runs"]) == 1
    # el día siguiente agrega una corrida
    run_outlook(Paths(root), NOW + timedelta(days=1), grid_h=(7, 30, 60))
    assert len(json.loads((pub / f"{STATION_ID}.history.json").read_text("utf-8"))["runs"]) == 1  # mismo origen (sin dato nuevo)


def test_run_outlook_withholds_when_data_is_stale(root):
    out = run_outlook(Paths(root), NOW + timedelta(days=10), grid_h=(7, 30, 60))
    assert out["status"] == "withheld"
    assert any("antigüedad" in r for r in out["withheld_reasons"])
    assert "rows" not in out


def test_schema_rejects_extra_fields():
    with pytest.raises(ContractError):
        validate("outlook-history", {"station_id": "x", "generated_at": "2026-12-20T00:00:00Z", "note": "n", "runs": [], "verification": {"by_horizon": [], "verified_points": 0}, "extra": 1})
