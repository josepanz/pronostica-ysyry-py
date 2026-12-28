"""S33: estaciones automáticas de nivel de la DMH, con la tabla HTML real guardada el 28-12-2026."""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

from pronostica_pipelines.adapters import dmh_automaticas as src
from pronostica_pipelines.automaticas import ingest_automaticas, load_config
from pronostica_pipelines.io import read_json
from pronostica_pipelines.paths import Paths

FIXTURE = Path(__file__).parent / "fixtures" / "dmh_automaticas_2026-12-28.html"


def _html() -> str:
    return src.decode(FIXTURE.read_bytes())


def test_parse_real_table_latin1_maintenance_and_sd():
    rows = {r.name: r for r in src.parse(_html())}
    assert len(rows) == 11
    jejui = rows["Río Jejuí - Liberación - Dpto. San Pedro"]
    assert (jejui.date.isoformat(), jejui.value, jejui.change_cm, jejui.status) == (
        "2026-12-27",
        0.96,
        0.0,
        "ok",
    )
    assert rows["Puente RN 3 - Río Ypané - Azotey - Dpto. Concepción"].change_cm == -2
    yuk = rows["Aregua - Arroyo Yukyrymi"]
    assert yuk.status == "maintenance" and yuk.date is None and yuk.value is None
    yha = rows["Arroyos y Esteros - Rio Yhahuy"]
    assert yha.value == 0.04 and yha.change_cm is None


def test_utf8_tambien_se_lee():
    assert src.decode("Río".encode()) == "Río" and src.decode("Río".encode("latin-1")) == "Río"


def test_every_row_of_the_source_is_configured():
    names = {src.normalize(c["source_name"]) for c in load_config()}
    assert {src.normalize(r.name) for r in src.parse(_html())} == names


def test_ingest_accumulates_marks_stale_and_is_soft_on_failure(tmp_path):
    paths = Paths(tmp_path)
    clock = lambda: datetime(2026, 12, 28, 15, tzinfo=UTC)  # noqa: E731
    r = ingest_automaticas(paths, fetcher=_html, clock=clock)
    assert r["status"] == "success" and r["unknown"] == []
    path = paths.published / "automaticas" / "stations.json"
    by_id = {s["id"]: s for s in read_json(path)["stations"]}
    assert not by_id["dmh-auto-jejui-liberacion"]["stale"]
    assert by_id["dmh-auto-naranjahai"]["stale"] and by_id["dmh-auto-yhaguy-arroyos-y-esteros"]["stale"]
    assert by_id["dmh-auto-yukyry-aregua"]["latest"] is None
    before = path.read_bytes()
    assert (
        ingest_automaticas(paths, fetcher=_html, clock=clock)["status"] == "success"
        and path.read_bytes() == before
    )
    # día siguiente: se agrega sin borrar
    nxt = lambda: _html().replace("27-12-2026", "29-12-2026").replace("0.96 m", "1.01 m")  # noqa: E731
    ingest_automaticas(paths, fetcher=nxt, clock=lambda: datetime(2026, 12, 29, 15, tzinfo=UTC))
    jej = next(s for s in read_json(path)["stations"] if s["id"] == "dmh-auto-jejui-liberacion")
    assert [o["value"] for o in jej["observations"]] == [0.96, 1.01]
    after = path.read_bytes()

    def boom():
        raise OSError("sin red")

    assert ingest_automaticas(paths, fetcher=boom, clock=clock)["status"] == "failed"
    assert ingest_automaticas(paths, fetcher=lambda: "<html></html>", clock=clock)["status"] == "failed"
    assert path.read_bytes() == after
