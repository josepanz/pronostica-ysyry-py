"""Carga `data/published/v1` en Postgres (Supabase o Compose): migraciones SQL + upsert idempotente.

Reglas (ADR-015):
- Una sola transacción por corrida para los datos (todo o nada); cada migración en la suya.
- Nunca se borra nada: lo que ya no esté en los artefactos se reporta, no se elimina.
- Todo artefacto se valida contra `contracts/` antes de tocar la base.
- Sin Alembic: un único runner (este) sirve igual para Supabase y para Compose.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
from collections.abc import Iterable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .io import read_json, validate
from .paths import REPO_ROOT, Paths

MIGRATIONS_DIR = REPO_ROOT / "db" / "migrations"
_MIGRATION_RE = re.compile(r"^(\d{4})_[a-z0-9_]+\.sql$")
_LOCK_KEY = 70_011_001  # advisory lock: evita dos syncs simultáneos


class DbSyncError(Exception):
    pass


# ----------------------------------------------------------------------------- mapeo artefacto → filas


@dataclass(frozen=True)
class TableSpec:
    name: str
    stg_cols: tuple[tuple[str, str], ...]  # (columna, tipo SQL) del staging, en orden de COPY
    pk: tuple[str, ...]
    target: tuple[tuple[str, str], ...]  # (columna destino, expresión SQL sobre el staging `s`)
    keep_on_update: tuple[str, ...] = ()  # columnas que no se pisan en un UPDATE


TABLES: tuple[TableSpec, ...] = (
    TableSpec(
        "data_source",
        (
            ("id", "text"),
            ("organization", "text"),
            ("name", "text"),
            ("url", "text"),
            ("terms_url", "text"),
            ("license", "text"),
            ("attribution", "text"),
            ("variables", "jsonb"),
            ("status", "text"),
            ("ingestion_method", "text"),
            ("last_verified_at", "timestamptz"),
            ("limitations", "jsonb"),
        ),
        ("id",),
        tuple(
            (c, f"s.{c}")
            for c in (
                "id",
                "organization",
                "name",
                "url",
                "terms_url",
                "license",
                "attribution",
                "variables",
                "status",
                "ingestion_method",
                "last_verified_at",
                "limitations",
            )
        ),
    ),  # fmt: skip
    TableSpec(
        "hydro_station",
        (
            ("id", "text"),
            ("source_id", "text"),
            ("source_station_code", "text"),
            ("name", "text"),
            ("river", "text"),
            ("lat", "double precision"),
            ("lon", "double precision"),
            ("location_precision", "text"),
            ("location_note", "text"),
            ("department", "text"),
            ("municipality", "text"),
            ("gauge_zero_elevation", "numeric"),
            ("vertical_datum", "text"),
            ("freshness_status", "text"),
            ("last_success_at", "timestamptz"),
            ("last_attempt_at", "timestamptz"),
        ),
        ("id",),
        (
            ("id", "s.id"),
            ("source_id", "s.source_id"),
            ("source_station_code", "s.source_station_code"),
            ("name", "s.name"),
            ("river", "s.river"),
            (
                "location",
                "CASE WHEN s.lat IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint(s.lon, s.lat), 4326) END",
            ),
            ("location_precision", "s.location_precision"),
            ("location_note", "s.location_note"),
            ("department", "s.department"),
            ("municipality", "s.municipality"),
            ("gauge_zero_elevation", "s.gauge_zero_elevation"),
            ("vertical_datum", "s.vertical_datum"),
            ("freshness_status", "s.freshness_status"),
            ("last_success_at", "s.last_success_at"),
            ("last_attempt_at", "s.last_attempt_at"),
        ),
    ),  # fmt: skip
    TableSpec(
        "hydro_observation",
        (
            ("station_id", "text"),
            ("observed_on", "date"),
            ("value", "numeric"),
            ("quality", "text"),
            ("source_dataset", "text"),
            ("raw_value", "text"),
            ("first_seen_at", "timestamptz"),
        ),
        ("station_id", "observed_on"),
        tuple(
            (c, f"s.{c}")
            for c in (
                "station_id",
                "observed_on",
                "value",
                "quality",
                "source_dataset",
                "raw_value",
                "first_seen_at",
            )
        ),
        keep_on_update=("first_seen_at",),
    ),  # fmt: skip
    TableSpec(
        "observation_revision",
        (
            ("station_id", "text"),
            ("observed_on", "date"),
            ("previous_value", "numeric"),
            ("new_value", "numeric"),
            ("detected_at", "timestamptz"),
        ),
        ("station_id", "observed_on", "detected_at"),
        tuple(
            (c, f"s.{c}") for c in ("station_id", "observed_on", "previous_value", "new_value", "detected_at")
        ),
    ),  # fmt: skip
    TableSpec(
        "ingestion_run",
        (
            ("id", "text"),
            ("source_id", "text"),
            ("dataset", "text"),
            ("started_at", "timestamptz"),
            ("finished_at", "timestamptz"),
            ("status", "text"),
            ("records_read", "integer"),
            ("records_written", "integer"),
            ("records_rejected", "integer"),
            ("source_sha256", "text"),
            ("error_message", "text"),
            ("code_version", "text"),
        ),
        ("id", "dataset"),
        tuple(
            (c, f"s.{c}")
            for c in (
                "id",
                "source_id",
                "dataset",
                "started_at",
                "finished_at",
                "status",
                "records_read",
                "records_written",
                "records_rejected",
                "source_sha256",
                "error_message",
                "code_version",
            )
        ),
    ),  # fmt: skip
    TableSpec(
        "historical_event",
        (
            ("code", "text"),
            ("name", "text"),
            ("reference_station_id", "text"),
            ("period_start", "text"),
            ("period_end", "text"),
            ("peak_value", "numeric"),
            ("peak_unit", "text"),
            ("peak_date", "text"),
            ("peak_verification", "text"),
            ("peak_source_url", "text"),
            ("peak_note", "text"),
            ("series_available", "boolean"),
            ("evidence", "jsonb"),
            ("limitations", "jsonb"),
        ),
        ("code",),
        tuple(
            (c, f"s.{c}")
            for c in (
                "code",
                "name",
                "reference_station_id",
                "period_start",
                "period_end",
                "peak_value",
                "peak_unit",
                "peak_date",
                "peak_verification",
                "peak_source_url",
                "peak_note",
                "series_available",
                "evidence",
                "limitations",
            )
        ),
    ),  # fmt: skip
    TableSpec(
        "annual_extreme",
        (
            ("station_id", "text"),
            ("year", "integer"),
            ("max_value", "numeric"),
            ("min_value", "numeric"),
            ("partial_until", "date"),
            ("source_id", "text"),
            ("source_url", "text"),
            ("source_image_url", "text"),
            ("evidence_sha256", "text"),
            ("transcription", "jsonb"),
            ("notes", "jsonb"),
        ),
        ("station_id", "year"),
        tuple(
            (c, f"s.{c}")
            for c in (
                "station_id",
                "year",
                "max_value",
                "min_value",
                "partial_until",
                "source_id",
                "source_url",
                "source_image_url",
                "evidence_sha256",
                "transcription",
                "notes",
            )
        ),
    ),  # fmt: skip
    TableSpec(
        "data_correction",
        (
            ("station_id", "text"),
            ("observed_on", "date"),
            ("source_dataset", "text"),
            ("original_raw", "text"),
            ("corrected_value", "numeric"),
            ("quality", "text"),
            ("reason", "text"),
            ("evidence", "jsonb"),
            ("decided_by", "text"),
            ("decided_on", "date"),
        ),
        ("station_id", "observed_on", "source_dataset"),
        tuple(
            (c, f"s.{c}")
            for c in (
                "station_id",
                "observed_on",
                "source_dataset",
                "original_raw",
                "corrected_value",
                "quality",
                "reason",
                "evidence",
                "decided_by",
                "decided_on",
            )
        ),
    ),  # fmt: skip
    TableSpec(
        "dem_dataset",
        (
            ("dataset", "text"),
            ("product_type", "text"),
            ("resolution_arcsec", "numeric"),
            ("approx_resolution_m", "numeric"),
            ("horizontal_crs", "text"),
            ("vertical_datum", "text"),
            ("nodata", "numeric"),
            ("files", "jsonb"),
            ("license", "text"),
            ("attribution", "text"),
            ("source_url", "text"),
            ("generated_at", "timestamptz"),
            ("warnings", "jsonb"),
        ),
        ("dataset",),
        tuple(
            (c, f"s.{c}")
            for c in (
                "dataset",
                "product_type",
                "resolution_arcsec",
                "approx_resolution_m",
                "horizontal_crs",
                "vertical_datum",
                "nodata",
                "files",
                "license",
                "attribution",
                "source_url",
                "generated_at",
                "warnings",
            )
        ),
    ),  # fmt: skip
    TableSpec(
        "rain_area",
        (
            ("id", "text"),
            ("min_lon", "double precision"),
            ("min_lat", "double precision"),
            ("max_lon", "double precision"),
            ("max_lat", "double precision"),
        ),
        ("id",),
        (("id", "s.id"), ("bbox", "ST_MakeEnvelope(s.min_lon, s.min_lat, s.max_lon, s.max_lat, 4326)")),
    ),  # fmt: skip
    TableSpec(
        "rain_observation",
        (
            ("area_id", "text"),
            ("observed_on", "date"),
            ("value_mm", "numeric"),
            ("cells_used", "integer"),
            ("dataset_version", "text"),
        ),
        ("area_id", "observed_on", "dataset_version"),
        tuple((c, f"s.{c}") for c in ("area_id", "observed_on", "value_mm", "cells_used", "dataset_version")),
    ),  # fmt: skip
    TableSpec(
        "hydro_layer",
        (
            ("layer_id", "text"),
            ("source_id", "text"),
            ("extracted_at", "timestamptz"),
            ("query", "text"),
            ("license", "text"),
            ("attribution", "text"),
            ("feature_count", "integer"),
            ("min_lon", "double precision"),
            ("min_lat", "double precision"),
            ("max_lon", "double precision"),
            ("max_lat", "double precision"),
            ("simplification_m", "numeric"),
            ("files", "jsonb"),
            ("limitations", "jsonb"),
        ),
        ("layer_id",),
        (
            ("layer_id", "s.layer_id"),
            ("source_id", "s.source_id"),
            ("extracted_at", "s.extracted_at"),
            ("query", "s.query"),
            ("license", "s.license"),
            ("attribution", "s.attribution"),
            ("feature_count", "s.feature_count"),
            ("bbox", "ST_MakeEnvelope(s.min_lon, s.min_lat, s.max_lon, s.max_lat, 4326)"),
            ("simplification_m", "s.simplification_m"),
            ("files", "s.files"),
            ("limitations", "s.limitations"),
        ),
    ),  # fmt: skip
    TableSpec(
        "water_feature",
        (("layer_id", "text"), ("id", "text"), ("kind", "text"), ("name", "text"), ("geom_json", "text")),
        ("layer_id", "id"),
        (
            ("layer_id", "s.layer_id"),
            ("id", "s.id"),
            ("kind", "s.kind"),
            ("name", "s.name"),
            ("geom", "ST_SetSRID(ST_GeomFromGeoJSON(s.geom_json), 4326)"),
        ),
    ),  # fmt: skip
    TableSpec(
        "model_evaluation",
        (("station_id", "text"), ("generated_at", "timestamptz"), ("payload", "jsonb")),
        ("station_id", "generated_at"),
        tuple((c, f"s.{c}") for c in ("station_id", "generated_at", "payload")),
    ),  # fmt: skip
    TableSpec(
        "model_metric",
        (
            ("station_id", "text"),
            ("generated_at", "timestamptz"),
            ("period", "text"),
            ("model", "text"),
            ("horizon", "integer"),
            ("subset", "text"),
            ("mae", "double precision"),
            ("rmse", "double precision"),
            ("bias", "double precision"),
            ("mase", "double precision"),
            ("n", "integer"),
            ("coverage_p10_p90", "double precision"),
        ),
        ("station_id", "generated_at", "period", "model", "horizon", "subset"),
        tuple(
            (c, f"s.{c}")
            for c in (
                "station_id",
                "generated_at",
                "period",
                "model",
                "horizon",
                "subset",
                "mae",
                "rmse",
                "bias",
                "mase",
                "n",
                "coverage_p10_p90",
            )
        ),
    ),  # fmt: skip
    TableSpec(
        "glofas_point",
        (
            ("id", "text"), ("station_id", "text"), ("name", "text"), ("river", "text"), ("grid_lat", "double precision"),
            ("grid_lon", "double precision"), ("mean_discharge_m3s", "double precision"), ("selection_note", "text"),
            ("attribution", "text"),
        ),
        ("id",),
        tuple((c, f"s.{c}") for c in ("id", "station_id", "name", "river", "grid_lat", "grid_lon", "mean_discharge_m3s", "selection_note", "attribution")),
    ),  # fmt: skip
    TableSpec(
        "glofas_discharge",
        (("point_id", "text"), ("observed_on", "date"), ("kind", "text"), ("value_m3s", "double precision")),
        ("point_id", "observed_on", "kind"),
        tuple((c, f"s.{c}") for c in ("point_id", "observed_on", "kind", "value_m3s")),
    ),  # fmt: skip
    TableSpec(
        "glofas_forecast",
        (
            ("point_id", "text"), ("valid_on", "date"), ("fetched_at", "timestamptz"), ("control", "double precision"),
            ("mean", "double precision"), ("p10", "double precision"), ("p25", "double precision"),
            ("p50", "double precision"), ("p75", "double precision"), ("p90", "double precision"),
            ("min_value", "double precision"), ("max_value", "double precision"),
        ),
        ("point_id", "valid_on"),
        tuple((c, f"s.{c}") for c in ("point_id", "valid_on", "fetched_at", "control", "mean", "p10", "p25", "p50", "p75", "p90", "min_value", "max_value")),
    ),  # fmt: skip
    TableSpec(
        "upstream_station",
        (
            ("id", "text"), ("source_id", "text"), ("name", "text"), ("river", "text"), ("country", "text"),
            ("lat", "double precision"), ("lon", "double precision"), ("datum_note", "text"), ("attribution", "text"),
        ),
        ("id",),
        tuple((c, f"s.{c}") for c in ("id", "source_id", "name", "river", "country", "lat", "lon", "datum_note", "attribution")),
    ),  # fmt: skip
    TableSpec(
        "upstream_observation",
        (("station_id", "text"), ("observed_on", "date"), ("level_m", "numeric"), ("quality", "text")),
        ("station_id", "observed_on"),
        tuple((c, f"s.{c}") for c in ("station_id", "observed_on", "level_m", "quality")),
    ),  # fmt: skip
    TableSpec(
        "press_level",
        (
            ("station_id", "text"), ("reading_date", "date"), ("url", "text"), ("level_m", "numeric"), ("quote", "text"),
            ("published_date", "date"), ("outlet", "text"), ("date_inferred", "boolean"), ("notes", "text"),
            ("quote_verified", "boolean"),
        ),
        ("station_id", "reading_date", "url"),
        tuple((c, f"s.{c}") for c in ("station_id", "reading_date", "url", "level_m", "quote", "published_date", "outlet", "date_inferred", "notes", "quote_verified")),
    ),  # fmt: skip
)
SPEC_BY_NAME = {t.name: t for t in TABLES}


def _j(v: Any) -> str:
    return json.dumps(v, ensure_ascii=False)


def build_rows(paths: Paths | None = None) -> dict[str, list[tuple]]:
    """Lee y valida `data/published/v1` y devuelve filas por tabla (tuplas en el orden de `stg_cols`).

    Sin acceso a base de datos. Lanza `ContractError` si algún artefacto no cumple su contrato.
    """
    paths = paths or Paths()
    pub = paths.published
    rows: dict[str, list[tuple]] = {t.name: [] for t in TABLES}

    sources = read_json(pub / "sources.json")
    if sources is None:
        raise DbSyncError(f"No existe {pub / 'sources.json'}: ¿corriste la ingesta?")
    validate("sources", sources)
    for s in sources["sources"]:
        rows["data_source"].append((
            s["id"], s["organization"], s["name"], s["url"], s.get("terms_url"), s["license"],
            s["attribution"], _j(s.get("variables", [])), s["status"], s.get("ingestion_method"),
            s["last_verified_at"], _j(s["limitations"]),
        ))  # fmt: skip

    stations = read_json(pub / "stations.json")
    if stations is None:
        raise DbSyncError(f"No existe {pub / 'stations.json'}")
    validate("stations", stations)
    for st in stations["stations"]:
        loc = st["location"]
        fr = st["freshness"]
        rows["hydro_station"].append((
            st["id"], st["source_id"], st["source_station_code"], st["name"], st["river"],
            loc["lat"] if loc else None, loc["lon"] if loc else None,
            loc["precision"] if loc else None, loc["note"] if loc else None,
            st.get("department"), st.get("municipality"), st["gauge_zero_elevation"],
            st["vertical_datum"], fr["status"], fr["last_success_at"], fr["last_attempt_at"],
        ))  # fmt: skip

    for f in sorted((pub / "series").glob("*.json")):
        d = json.loads(f.read_text("utf-8"))
        validate("series", d)
        sid = d["station_id"]
        for o in d["observations"]:
            rows["hydro_observation"].append((
                sid, o["date"], o["value"], o["quality"], o["source_dataset"], o["raw_value"],
                o["first_seen_at"],
            ))  # fmt: skip
        for r in d["revisions"]:
            rows["observation_revision"].append(
                (sid, r["date"], r["previous_value"], r["new_value"], r["detected_at"])
            )

    runs = read_json(pub / "ingestion" / "runs.json")
    if runs is not None:
        validate("runs", runs)
        for r in runs["runs"]:
            rows["ingestion_run"].append((
                r["id"], r["source_id"], r["dataset"], r["started_at"], r["finished_at"], r["status"],
                r["records_read"], r["records_written"], r["records_rejected"], r["source_sha256"],
                r["error_message"], r["code_version"],
            ))  # fmt: skip

    for f in sorted((pub / "events").glob("*.json")):
        e = json.loads(f.read_text("utf-8"))
        validate("event", e)
        p = e["peak"]
        rows["historical_event"].append((
            e["code"], e["name"], e["reference_station_id"], e["period"]["start"], e["period"]["end"],
            p["value"] if p else None, p["unit"] if p else None, p["date"] if p else None,
            p["verification"] if p else None, p["source_url"] if p else None, p["note"] if p else None,
            e["series_available"], _j(e["evidence"]), _j(e["limitations"]),
        ))  # fmt: skip

    for f in sorted((pub / "annual-extremes").glob("*.json")):
        a = json.loads(f.read_text("utf-8"))
        validate("annual-extremes", a)
        for y in a["years"]:
            rows["annual_extreme"].append((
                a["station_id"], y["year"], y["max"], y["min"], y["partial_until"], a["source_id"],
                a["source_url"], a["source_image_url"], a["evidence_sha256"], _j(a["transcription"]),
                _j(a["notes"]),
            ))  # fmt: skip

    for f in sorted((pub / "corrections").glob("*.json")):
        c = json.loads(f.read_text("utf-8"))
        validate("corrections", c)
        for x in c["corrections"]:
            rows["data_correction"].append((
                c["station_id"], x["date"], x["source_dataset"], x["original_raw"], x["corrected_value"],
                x["quality"], x["reason"], _j(x["evidence"]), x["decided_by"], x["decided_on"],
            ))  # fmt: skip

    dem = read_json(pub / "dem" / "manifest.json")
    if dem is not None:
        validate("dem-manifest", dem)
        rows["dem_dataset"].append((
            dem["dataset"], dem["product_type"], dem["resolution_arcsec"], dem["approx_resolution_m"],
            dem["horizontal_crs"], dem["vertical_datum"], dem["nodata"], _j(dem["files"]), dem["license"],
            dem["attribution"], dem["source_url"], dem["generated_at"], _j(dem["warnings"]),
        ))  # fmt: skip

    _build_rain(pub, rows)
    _build_hydro_layers(pub, rows)
    _build_evaluations(pub, rows)
    _build_s14(pub, rows)
    return rows


def _build_rain(pub: Path, rows: dict[str, list[tuple]]) -> None:
    """`rain/*.json` (serie final y `*.prelim.json`): cada dataset_version aporta sus propias filas."""
    areas: dict[str, tuple] = {}
    for f in sorted((pub / "rain").glob("*.json")):
        d = json.loads(f.read_text("utf-8"))
        validate("rain-series", d)
        a = d["area_id"]
        b = d["bbox"]
        if a in areas and areas[a][1:] != tuple(b):
            raise DbSyncError(f"El área {a} tiene bbox distintos entre sus series de lluvia")
        areas[a] = (a, *b)
        for o in d["observations"]:
            rows["rain_observation"].append((a, o["date"], o["value"], o["cells_used"], d["dataset_version"]))
    rows["rain_area"].extend(areas.values())


def _build_hydro_layers(pub: Path, rows: dict[str, list[tuple]]) -> None:
    """`hydro/{layer}.manifest.json` + su GeoJSON (se verifica el sha256 declarado en el manifest)."""
    for f in sorted((pub / "hydro").glob("*.manifest.json")):
        m = json.loads(f.read_text("utf-8"))
        validate("hydro-layer", m)
        b = m["bbox"]
        rows["hydro_layer"].append((
            m["layer_id"], m["source_id"], m["extracted_at"], m["query"], m["license"], m["attribution"],
            m["feature_count"], b[0], b[1], b[2], b[3], m["simplification_m"], _j(m["files"]),
            _j(m["limitations"]),
        ))  # fmt: skip
        gj = next((x for x in m["files"] if x["path"].endswith(".geojson")), None)
        if gj is None:
            raise DbSyncError(f"La capa {m['layer_id']} no declara un archivo .geojson")
        raw = (pub / gj["path"]).read_bytes()
        if hashlib.sha256(raw).hexdigest() != gj["sha256"]:
            raise DbSyncError(f"{gj['path']}: sha256 distinto del manifest (¿capa regenerada a medias?)")
        feats = json.loads(raw)["features"]
        if len(feats) != m["feature_count"]:
            raise DbSyncError(
                f"{gj['path']}: {len(feats)} features, el manifest declara {m['feature_count']}"
            )
        for ft in feats:
            p = ft["properties"]
            rows["water_feature"].append(
                (m["layer_id"], p["id"], p["kind"], p.get("name"), json.dumps(ft["geometry"]))
            )


def _build_evaluations(pub: Path, rows: dict[str, list[tuple]]) -> None:
    for f in sorted((pub / "evaluation").glob("*.json")):
        e = json.loads(f.read_text("utf-8"))
        validate("evaluation", e)
        sid, gen = e["station_id"], e["generated_at"]
        rows["model_evaluation"].append((sid, gen, _j(e)))
        for x in e["metrics"]:
            rows["model_metric"].append((
                sid, gen, x["period"], x["model"], x["horizon"], x["subset"], x["mae"], x["rmse"], x["bias"],
                x["mase"], x["n"], x["coverage_p10_p90"],
            ))  # fmt: skip


def _build_s14(pub: Path, rows: dict[str, list[tuple]]) -> None:
    """S14: caudal GloFAS (modelado), niveles aguas arriba (ANA/INA) y prensa."""
    for f in sorted((pub / "glofas").glob("*.json")):
        if f.name.endswith(".forecast.json"):
            continue
        g = json.loads(f.read_text("utf-8"))
        validate("glofas-series", g)
        pid = g["point_id"]
        rows["glofas_point"].append((
            pid, g["station_id"], g["name"], g["river"], g["grid"]["lat"], g["grid"]["lon"],
            g["mean_discharge_m3s"], g.get("selection_note"), g["attribution"],
        ))  # fmt: skip
        for d, v in g["reanalysis"]:
            rows["glofas_discharge"].append((pid, d, "reanalysis", v))
        for d, v in g["operational"]:
            rows["glofas_discharge"].append((pid, d, "operational", v))
        fc = read_json(pub / "glofas" / f"{pid}.forecast.json")
        if fc is not None:
            validate("glofas-forecast", fc)
            for r in fc["rows"]:
                rows["glofas_forecast"].append((pid, r[0], fc["fetched_at"], r[1], r[2], r[3], r[4], r[5], r[6], r[7], r[8], r[9]))
    for f in sorted((pub / "upstream").glob("*.json")):
        if f.name == "index.json":
            continue
        u = json.loads(f.read_text("utf-8"))
        validate("upstream-series", u)
        loc = u["location"] or {}
        rows["upstream_station"].append((
            u["id"], u["source_id"], u["name"], u["river"], u["country"], loc.get("lat"), loc.get("lon"),
            u["datum_note"], u["attribution"],
        ))  # fmt: skip
        for d, v, q in u["observations"]:
            rows["upstream_observation"].append((u["id"], d, v, q))
    for f in sorted((pub / "press").glob("*.json")):
        p = json.loads(f.read_text("utf-8"))
        validate("press-levels", p)
        for r in p["records"]:
            rows["press_level"].append((
                p["station_id"], r["reading_date"], r["url"], r["level_m"], r["quote"], r["published_date"],
                r["outlet"], r["date_inferred"], r["notes"], r["quote_verified"],
            ))  # fmt: skip


# ----------------------------------------------------------------------------- migraciones


def list_migrations(directory: Path = MIGRATIONS_DIR) -> list[tuple[str, Path]]:
    out = []
    for f in sorted(directory.glob("*.sql")):
        if not _MIGRATION_RE.match(f.name):
            raise DbSyncError(f"Nombre de migración inválido: {f.name} (esperado NNNN_descripcion.sql)")
        out.append((f.name, f))
    return out


def _checksum(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


_BOOTSTRAP = """
CREATE TABLE IF NOT EXISTS schema_migrations (
  version     text PRIMARY KEY,
  checksum    text NOT NULL,
  applied_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY; -- sin policy: invisible para anon vía API
"""


def apply_migrations(conn, directory: Path = MIGRATIONS_DIR) -> list[str]:
    """Aplica las migraciones pendientes (cada una en su transacción). Devuelve las aplicadas."""
    with conn.transaction():
        conn.execute(_BOOTSTRAP)
    applied = dict(conn.execute("SELECT version, checksum FROM schema_migrations").fetchall())
    done: list[str] = []
    for name, path in list_migrations(directory):
        sql = path.read_text("utf-8")
        cs = _checksum(sql)
        if name in applied:
            if applied[name] != cs:
                raise DbSyncError(f"La migración ya aplicada {name} fue modificada (checksum distinto)")
            continue
        with conn.transaction():
            conn.execute(sql)
            conn.execute("INSERT INTO schema_migrations (version, checksum) VALUES (%s, %s)", (name, cs))
        done.append(name)
    return done


# ----------------------------------------------------------------------------- upsert


@dataclass
class TableReport:
    inserted: int = 0
    updated: int = 0
    unchanged: int = 0
    missing_in_published: int = 0


@dataclass
class SyncReport:
    migrations: list[str] = field(default_factory=list)
    tables: dict[str, TableReport] = field(default_factory=dict)

    @property
    def changes(self) -> int:
        return sum(t.inserted + t.updated for t in self.tables.values())


def _upsert(conn, spec: TableSpec, data: list[tuple]) -> TableReport:
    stg = f"stg_{spec.name}"
    cols = ", ".join(f'"{c}" {t}' for c, t in spec.stg_cols)
    conn.execute(f"CREATE TEMP TABLE {stg} ({cols}) ON COMMIT DROP")
    names = ", ".join(f'"{c}"' for c, _ in spec.stg_cols)
    with conn.cursor() as cur, cur.copy(f"COPY {stg} ({names}) FROM STDIN") as cp:
        for r in data:
            cp.write_row(r)
    tcols = [c for c, _ in spec.target]
    exprs = [e for _, e in spec.target]
    upd_cols = [c for c in tcols if c not in spec.pk and c not in spec.keep_on_update]
    pk = ", ".join(spec.pk)
    sql = f"INSERT INTO {spec.name} ({', '.join(tcols)}) SELECT {', '.join(exprs)} FROM {stg} s"
    if upd_cols:
        sets = ", ".join(f"{c} = EXCLUDED.{c}" for c in upd_cols)
        lhs = ", ".join(f"{spec.name}.{c}" for c in upd_cols)
        rhs = ", ".join(f"EXCLUDED.{c}" for c in upd_cols)
        sql += f" ON CONFLICT ({pk}) DO UPDATE SET {sets} WHERE ({lhs}) IS DISTINCT FROM ({rhs})"
    else:
        sql += f" ON CONFLICT ({pk}) DO NOTHING"
    wrapped = (
        f"WITH up AS ({sql} RETURNING (xmax = 0) AS ins) "
        "SELECT count(*) FILTER (WHERE ins), count(*) FILTER (WHERE NOT ins) FROM up"
    )
    row = conn.execute(wrapped).fetchone()
    ins, upd = int(row[0]), int(row[1])
    rep = TableReport(inserted=ins, updated=upd, unchanged=len(data) - ins - upd)
    join = " AND ".join(f"t.{c} = s.{c}" for c in spec.pk)
    missing = conn.execute(
        f"SELECT count(*) FROM {spec.name} t WHERE NOT EXISTS (SELECT 1 FROM {stg} s WHERE {join})"
    ).fetchone()[0]
    rep.missing_in_published = int(missing)
    return rep


def sync(database_url: str, paths: Paths | None = None, migrations_dir: Path = MIGRATIONS_DIR) -> SyncReport:
    import psycopg

    rows = build_rows(paths)  # valida antes de abrir conexión
    report = SyncReport()
    # prepare_threshold=None: compatible también con el pooler en modo transacción.
    with psycopg.connect(database_url, prepare_threshold=None, autocommit=True) as conn:
        report.migrations = apply_migrations(conn, migrations_dir)
        with conn.transaction():
            conn.execute("SELECT pg_advisory_xact_lock(%s)", (_LOCK_KEY,))
            for spec in TABLES:
                report.tables[spec.name] = _upsert(conn, spec, rows[spec.name])
    return report


def format_report(rep: SyncReport) -> str:
    lines = [f"migraciones aplicadas: {', '.join(rep.migrations) or 'ninguna'}"]
    for name, t in rep.tables.items():
        line = f"  {name}: +{t.inserted} ~{t.updated} ={t.unchanged}"
        if t.missing_in_published:
            line += f"  ⚠ {t.missing_in_published} fila(s) en la base ausentes del published (no se borran)"
        lines.append(line)
    lines.append(f"total de cambios: {rep.changes}")
    return "\n".join(lines)


def database_url_from_env(env: dict[str, str] | None = None) -> str:
    url = (env if env is not None else os.environ).get("DATABASE_URL", "").strip()
    if not url:
        raise DbSyncError(
            "Falta DATABASE_URL. Ejemplo: postgresql://postgres:***@localhost:5432/pronostica "
            "(Supabase: cadena del Session pooler, puerto 5432). Ver docs/operations/database.md"
        )
    return url


def iter_counts(rows: dict[str, list[tuple]]) -> Iterable[tuple[str, int]]:
    return ((k, len(v)) for k, v in rows.items())
