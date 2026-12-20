from pathlib import Path

import pytest

from pronostica_pipelines import catalog
from pronostica_pipelines.paths import Paths

FIXTURE = Path(__file__).parent / "fixtures" / "dmh_asuncion_2026-12-20.html"

ASUNCION_CFG = {
    "source_id": "dmh",
    "source_station_code": "2000086218",
    "name": "Asunción",
    "river": "Paraguay",
    "anuario_name": "Asunción",
    "location": {"lat": -25.27598, "lon": -57.6406, "precision": "source", "note": "test"},
    "department": "Capital",
    "municipality": "Asunción",
    "gauge_zero_elevation": None,
    "vertical_datum": None,
}


def station_cfg(code: str, name: str, **extra) -> dict:
    return {
        "source_id": "dmh", "source_station_code": code, "name": name, "river": "Paraguay",
        "location": None, "department": None, "municipality": None,
        "gauge_zero_elevation": None, "vertical_datum": None, **extra,
    }  # fmt: skip


@pytest.fixture(autouse=True)
def one_station(monkeypatch):
    """Por defecto los tests ven solo Asunción (el config real tiene 31 estaciones)."""
    monkeypatch.setattr(catalog, "load_stations_config", lambda: [ASUNCION_CFG])


@pytest.fixture
def html() -> str:
    return FIXTURE.read_text("utf-8")


@pytest.fixture
def paths(tmp_path) -> Paths:
    return Paths(tmp_path)
