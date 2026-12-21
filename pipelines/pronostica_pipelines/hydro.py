"""`ingest hydro-osm`: dos consultas Overpass (piloto detallado + ríos de Paraguay) → GeoJSON + manifests."""

from __future__ import annotations

import json
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import yaml

from .adapters import hydro_osm as h
from .catalog import new_run, record_run
from .io import validate, write_text_if_changed, write_validated
from .paths import CONFIG_DIR, Paths

Fetcher = Callable[[str], dict[str, Any]]


def pilot_bbox() -> list[float]:
    regions = yaml.safe_load((CONFIG_DIR / "regions.yml").read_text("utf-8"))["regions"]
    return regions[0]["bbox"]


def _layer(
    paths: Paths,
    *,
    layer_id: str,
    query: str,
    data: dict,
    tol: float,
    limit: int,
    limitations: list[str],
    now: datetime,
    coverage_bbox: list[float] | None = None,
) -> dict:
    feats, skipped = h.osm_to_features(data, tol)
    text = h.feature_collection_text(feats)
    if len(text.encode("utf-8")) > limit:
        raise ValueError(f"{layer_id}: {len(text)} bytes superan el tope de {limit}; subir la simplificación")
    rel = f"hydro/{layer_id}.geojson"
    lim = list(limitations)
    if any(skipped.values()):
        lim.append(
            f"Se descartaron {skipped['anillo_abierto']} polígonos de agua sin anillo cerrado y "
            f"{skipped['sin_geometria']} elementos sin geometría."
        )
    osm_base = (data.get("osm3s") or {}).get("timestamp_osm_base")
    manifest = h.build_manifest(
        layer_id=layer_id,
        query=query,
        extracted_at=now,
        feats=feats,
        text=text,
        rel_path=rel,
        simplification_m=tol,
        limitations=lim,
        osm_base=osm_base,
        coverage_bbox=coverage_bbox,
    )
    validate("hydro-layer", manifest)
    write_text_if_changed(paths.published / rel, text)
    write_validated(paths.published / "hydro" / f"{layer_id}.manifest.json", "hydro-layer", manifest)
    return manifest


def ingest_hydro_osm(
    paths: Paths, fetch: Fetcher | None = None, now: datetime | None = None, only: set[str] | None = None
) -> list[dict]:
    """Devuelve los manifests escritos. Una falla de red se registra como run `failed` y no borra nada."""
    fetch = fetch or h.fetch_overpass
    out: list[dict] = []
    specs = [
        (
            h.PILOT_LAYER_ID,
            h.pilot_query(pilot_bbox()),
            h.PILOT_SIMPLIFY_M,
            h.PILOT_MAX_BYTES,
            h.PILOT_LIMITATIONS,
        ),
        (
            h.DRAINAGE_LAYER_ID,
            h.drainage_query(pilot_bbox()),
            h.PILOT_SIMPLIFY_M,
            h.PILOT_MAX_BYTES,
            h.DRAINAGE_LIMITATIONS,
        ),
        (
            h.COUNTRY_LAYER_ID,
            h.country_query(),
            h.COUNTRY_SIMPLIFY_M,
            h.COUNTRY_MAX_BYTES,
            h.COUNTRY_LIMITATIONS,
        ),
    ]
    for layer_id, query, tol, limit, lims in specs:
        if only and layer_id not in only:
            continue
        started = now or datetime.now(UTC)
        try:
            data = fetch(query)
        except Exception as exc:  # red/HTTP de la fuente: registrar y seguir sin borrar lo publicado
            record_run(
                paths,
                new_run(
                    h.SOURCE_ID,
                    f"osm-hydro-{layer_id}",
                    started,
                    datetime.now(UTC),
                    "failed",
                    error=f"{type(exc).__name__}: {exc}",
                ),
            )
            continue
        raw = paths.raw / "osm" / f"{layer_id}.json"
        raw.parent.mkdir(parents=True, exist_ok=True)
        raw.write_text(json.dumps(data, ensure_ascii=False), "utf-8")
        m = _layer(
            paths,
            layer_id=layer_id,
            query=query,
            data=data,
            tol=tol,
            limit=limit,
            limitations=lims,
            now=started,
            coverage_bbox=pilot_bbox() if layer_id in (h.PILOT_LAYER_ID, h.DRAINAGE_LAYER_ID) else None,
        )
        record_run(
            paths,
            new_run(
                h.SOURCE_ID,
                f"osm-hydro-{layer_id}",
                started,
                datetime.now(UTC),
                "success",
                read=len(data.get("elements", [])),
                written=m["feature_count"],
            ),
        )
        out.append(m)
    return out
