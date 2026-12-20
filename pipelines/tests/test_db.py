"""Mapeo artefacto → filas (sin DB) e integración con Postgres real (solo con DATABASE_URL)."""

import json
import os
import shutil

import pytest

from pronostica_pipelines import db
from pronostica_pipelines.io import ContractError
from pronostica_pipelines.paths import REPO_ROOT, Paths

PUBLISHED = REPO_ROOT / "data" / "published" / "v1"


def _count(pattern: str, key: str) -> int:
    return sum(len(json.loads(f.read_text("utf-8"))[key]) for f in sorted(PUBLISHED.glob(pattern)))


def test_build_rows_counts_match_published():
    rows = db.build_rows(Paths())
    stations = json.loads((PUBLISHED / "stations.json").read_text("utf-8"))["stations"]
    assert len(rows["hydro_station"]) == len(stations)
    assert len(rows["hydro_observation"]) == _count("series/*.json", "observations")
    assert len(rows["annual_extreme"]) == _count("annual-extremes/*.json", "years")
    assert len(rows["data_correction"]) == _count("corrections/*.json", "corrections")


def test_row_width_matches_staging_columns():
    rows = db.build_rows(Paths())
    for spec in db.TABLES:
        for r in rows[spec.name][:5]:
            assert len(r) == len(spec.stg_cols), spec.name


def test_station_without_location_maps_to_nulls():
    rows = db.build_rows(Paths())
    cols = [c for c, _ in db.SPEC_BY_NAME["hydro_station"].stg_cols]
    lat, prec = cols.index("lat"), cols.index("location_precision")
    for r in rows["hydro_station"]:
        assert (r[lat] is None) == (r[prec] is None)  # coherente con el CHECK de la tabla


def test_primary_keys_unique_per_table():
    rows = db.build_rows(Paths())
    for spec in db.TABLES:
        idx = [[c for c, _ in spec.stg_cols].index(k) for k in spec.pk]
        keys = [tuple(r[i] for i in idx) for r in rows[spec.name]]
        assert len(keys) == len(set(keys)), spec.name


def test_invalid_artifact_is_rejected(tmp_path):
    shutil.copytree(PUBLISHED, tmp_path / "data" / "published" / "v1")
    f = tmp_path / "data" / "published" / "v1" / "stations.json"
    d = json.loads(f.read_text("utf-8"))
    d["stations"][0]["unit"] = "cm"
    f.write_text(json.dumps(d), "utf-8")
    with pytest.raises(ContractError):
        db.build_rows(Paths(tmp_path))


def test_missing_database_url_is_clear_error():
    with pytest.raises(db.DbSyncError, match="DATABASE_URL"):
        db.database_url_from_env({})


def test_migrations_are_well_named_and_ordered():
    names = [n for n, _ in db.list_migrations()]
    assert names and names == sorted(names)
    assert names[0] == "0001_init.sql"


def test_migration_enables_rls_on_every_table():
    sql = (db.MIGRATIONS_DIR / "0001_init.sql").read_text("utf-8")
    for spec in db.TABLES:
        assert f"'{spec.name}'" in sql  # incluida en el bucle de RLS/GRANT SELECT


# ------------------------------------------------------------------ integración
needs_db = pytest.mark.skipif(not os.environ.get("DATABASE_URL"), reason="sin DATABASE_URL")


@pytest.mark.integration
@needs_db
def test_sync_is_idempotent_and_counts_match():
    import psycopg

    url = os.environ["DATABASE_URL"]
    db.sync(url)  # primera corrida (puede insertar o no, según el estado previo)
    second = db.sync(url)
    assert second.changes == 0
    rows = db.build_rows(Paths())
    with psycopg.connect(url) as conn:
        for spec in db.TABLES:
            n = conn.execute(f"SELECT count(*) FROM {spec.name}").fetchone()[0]
            assert n >= len(rows[spec.name]), spec.name
            assert second.tables[spec.name].missing_in_published == n - len(rows[spec.name])


@pytest.mark.integration
@needs_db
def test_anon_cannot_write():
    import psycopg

    url = os.environ["DATABASE_URL"]
    db.sync(url)
    with psycopg.connect(url, autocommit=True) as conn:
        conn.execute("SET ROLE anon")
        assert conn.execute("SELECT count(*) FROM hydro_station").fetchone()[0] > 0
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute("DELETE FROM hydro_observation")
