"""S29: río Paraná: escalas INA, proxies propios y salvaguardas."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta

import numpy as np

from pronostica_pipelines.io import read_json
from pronostica_pipelines.outlook import backtest as bt
from pronostica_pipelines.outlook import run as outlook_run
from pronostica_pipelines.outlook import stations as st
from pronostica_pipelines.outlook.models import Data
from pronostica_pipelines.paths import Paths
from pronostica_pipelines.upstream import ingest_upstream, load_stations

LEVELS = {"alert_m": 11, "evacuation_m": 12, "source": "INA", "source_url": "https://alerta.ina.gob.ar/"}


def test_config_paraná_tiene_historia_desde_1995_y_niveles_oficiales():
    parana = [c for c in load_stations() if c["river"] == "Paraná"]
    assert {c["id"] for c in parana} == set(st.PARANA_FILES)
    assert all(str(c["history_start"]) == "1995-01-01" for c in parana)
    assert all(c["reference_levels"]["evacuation_m"] > c["reference_levels"]["alert_m"] for c in parana)


def test_ingesta_respeta_history_start_y_publica_niveles_y_lecturas_recientes(tmp_path):
    paths = Paths(root=tmp_path)
    cfg = {
        "id": "ina-14", "source_id": "ina", "code": "14", "series_id": 14, "name": "Posadas",
        "river": "Paraná", "country": "Argentina",
        "location": None, "history_start": "1995-01-01", "reference_levels": LEVELS,
    }  # fmt: skip
    asked: list[date] = []

    def fake(_series, start, _end):
        asked.append(start)
        return [{"timestart": "2026-12-22T03:00:00.000Z", "valor": 9.9}]

    ingest_upstream(
        paths,
        stations=[cfg],
        f_obs=fake,
        clock=lambda: datetime(2026, 12, 23, tzinfo=UTC),
        sleep=lambda _s: None,
        only_source="ina",
    )
    assert asked[0] == date(1995, 1, 1)
    doc = read_json(paths.published / "upstream" / "ina-14.json")
    assert doc["reference_levels"] == LEVELS and doc["latest"]["value"] == 9.9


def test_estaciones_del_paraná_usan_proxies_propios_y_no_entran_en_el_grupo_del_paraguay():
    assert len(st.PARANA_STATIONS) == 6
    assert not set(st.PARANA_STATIONS) & set(st.OTHER_STATIONS)
    assert all(st.STATIONS[s].glofas is None for s in st.PARANA_STATIONS)
    assert not set(st.PARANA_FILES) & set(st.UPSTREAM_FILES)


def test_solo_publica_si_un_candidato_le_gana_a_la_referencia():
    base = {"model": "persist", "best_baseline": "persist"}
    assert not outlook_run.beats_reference(
        {7: base, 45: base, 90: {"model": "ridge_loc", "best_baseline": "clim"}}, [7, 45]
    )
    assert outlook_run.beats_reference(
        {7: base, 30: {"model": "ridge_loc", "best_baseline": "persist"}}, [7, 30]
    )


def test_una_vez_al_día_saltea_lo_ya_calculado(tmp_path, monkeypatch):
    paths = Paths(root=tmp_path)
    now = datetime(2026, 12, 23, 13, tzinfo=UTC)
    out = paths.published / "outlook"
    out.mkdir(parents=True)
    (out / "dmh-2000086261.json").write_text('{"generated_at": "2026-12-23T10:00:00Z"}', "utf-8")
    ran: list[str] = []
    monkeypatch.setattr(
        outlook_run, "run_station", lambda _p, _n, _g, spec: ran.append(spec.id) or {"status": "published"}
    )
    outlook_run.run_all(paths, now, stations=("dmh-2000086261", "dmh-2000086288"), once_a_day=True)
    assert ran == ["dmh-2000086288"]
    assert outlook_run.fresh_today(paths, "dmh-2000086261", now)


def _summary(covs: dict[int, float], model: str = "ridge_loc") -> dict:
    return {("nov_ene", "confirmacion", h): {model: {"coverage_cal": c}} for h, c in covs.items()}


def test_publica_solo_los_plazos_con_banda_confiable_y_corta_en_el_primero_que_falla():
    grid = (7, 14, 30, 60, 90)
    sel = {h: {"model": "ridge_loc", "best_baseline": "clim"} for h in grid}
    summary = _summary({7: 0.82, 14: 0.70, 30: 0.64, 60: 0.9, 90: 0.9})
    assert bt.publishable_horizons(summary, sel, grid) == [7, 14]  # 60 y 90 cumplen, pero no quedan huecos
    assert bt.publishable_horizons(_summary({7: 0.699}), sel, grid) == []
    assert bt.publishable_horizons({}, sel, grid) == []  # sin confirmación no se publica


def test_el_margen_publicado_no_se_calibra_con_la_confirmacion():
    d = Data(first=date(2010, 1, 1), x=np.zeros(365 * 16), lad=np.zeros(365 * 16), pm=np.zeros(365 * 16))
    o = np.nonzero(np.isin(d.month(), (11, 12, 1)))[0]
    err = np.where(d.year()[o] <= 2017, 1.0, 5.0)  # la confirmación erraría mucho más
    arr = np.column_stack([o, err, -0.5 * np.ones(len(o)), np.zeros(len(o)), 0.5 * np.ones(len(o))])
    assert bt.holdout_margin(arr, d) == 0.5


def test_estacion_sin_plazos_confiables_queda_retenida_con_motivo_simple(tmp_path, monkeypatch):
    monkeypatch.setattr(bt, "publishable_horizons", lambda *_a: [])
    paths = Paths(root=tmp_path)
    pub = paths.published
    days = [
        date(2000, 1, 1) + timedelta(days=i) for i in range((date(2026, 12, 23) - date(2000, 1, 1)).days + 1)
    ]
    level = [5 + 3 * np.sin(2 * np.pi * i / 365) for i in range(len(days))]
    obs = list(zip(days, (round(float(v), 2) for v in level), strict=True))
    proxy = {"observations": [[x.isoformat(), v, "o"] for x, v in obs]}
    dmh = {"observations": [{"date": x.isoformat(), "value": v} for x, v in obs if x.year >= 2021]}
    for rel, doc in (("upstream/ina-19.json", proxy), ("series/dmh-2000086261.json", dmh)):
        (pub / rel).parent.mkdir(parents=True, exist_ok=True)
        (pub / rel).write_text(json.dumps(doc), "utf-8")
    out = outlook_run.run_station(
        paths, datetime(2026, 12, 23, tzinfo=UTC), (7, 30), st.STATIONS["dmh-2000086261"]
    )
    assert out["status"] == "withheld" and "rows" not in out
    assert outlook_run.UNRELIABLE_REASON in out["withheld_reasons"]
