from pathlib import Path

import pytest

from pronostica_pipelines.paths import Paths

FIXTURE = Path(__file__).parent / "fixtures" / "dmh_asuncion_2026-12-20.html"


@pytest.fixture
def html() -> str:
    return FIXTURE.read_text("utf-8")


@pytest.fixture
def paths(tmp_path) -> Paths:
    return Paths(tmp_path)
