"""`ingest hydro-siaguapy` (manual, no diario): shapefiles MADES/SIAGUAPY → GeoJSON WGS84 + manifests hydro-layer."""

from __future__ import annotations

import hashlib
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

from .adapters import hydro_siaguapy as s
from .catalog import new_run, record_run
from .hydro import pilot_bbox
from .io import validate, write_text_if_changed, write_validated
from .paths import Paths

Fetcher = Callable[[str], bytes]  # key de DATASETS -> bytes del ZIP


def _query(key: str, zip_sha: str, processing: str) -> str:
    d = s.DATASETS[key]
    return (
        f"GET {s.BASE_URL}{d['path']} (página {s.PAGE_URL}; «{d['title']}», declarado: {d['declared']}); "
        f"sha256 del ZIP descargado = {zip_sha}; {processing}"
    )


def _write(paths: Paths, layer_id: str, feats: list[dict], limit: int, **kw) -> dict:
    text = _fc_text(feats)
    if len(text.encode("utf-8")) > limit:
        raise ValueError(
            f"{layer_id}: {len(text.encode('utf-8'))} bytes superan el tope de {limit}; subir la simplificación"
        )
    rel = f"hydro/{layer_id}.geojson"
    m = s.build_manifest(layer_id=layer_id, feats=feats, text=text, rel_path=rel, **kw)
    validate("hydro-layer", m)
    write_text_if_changed(paths.published / rel, text)
    write_validated(paths.published / "hydro" / f"{layer_id}.manifest.json", "hydro-layer", m)
    return m


def _fc_text(feats: list[dict]) -> str:
    from .adapters.hydro_osm import feature_collection_text

    return feature_collection_text(feats)


def ingest_hydro_siaguapy(
    paths: Paths, fetch: Fetcher | None = None, now: datetime | None = None, refresh: bool = False
) -> list[dict]:
    """Descarga cada ZIP una sola vez (se reutiliza `raw/siaguapy/` salvo `refresh`). Una falla no borra lo publicado."""
    fetch = fetch or s.fetch_zip
    started = now or datetime.now(UTC)
    raw_dir = paths.raw / "siaguapy"
    out: list[dict] = []
    try:
        bases: dict[str, Path] = {}
        shas: dict[str, str] = {}
        for key in ("hidrologia", "cuencas", "unidades"):
            zpath = raw_dir / f"{key}.zip"
            if refresh or not zpath.exists():
                raw_dir.mkdir(parents=True, exist_ok=True)
                zpath.write_bytes(fetch(key))
            data = zpath.read_bytes()
            shas[key] = hashlib.sha256(data).hexdigest()
            bases[key] = s.extract_shapefile(data, raw_dir / key)
        bbox = pilot_bbox()
        feats_uh = s.unit_features(s.read_records(bases["unidades"]))
        out.append(
            _write(
                paths,
                s.UH_LAYER_ID,
                feats_uh,
                s.UH_MAX_BYTES,
                query=_query(
                    "unidades",
                    shas["unidades"],
                    f"reproyección {s.SOURCE_CRS}→EPSG:4326; simplificación {s.UH_SIMPLIFY_M} m",
                ),
                extracted_at=started,
                simplification_m=s.UH_SIMPLIFY_M,
                limitations=s.UH_LIMITATIONS,
            )
        )
        feats_b = s.basin_features(s.read_records(bases["cuencas"]))
        named = sum(1 for f in feats_b if "name" in f["properties"])
        out.append(
            _write(
                paths,
                s.BASIN_LAYER_ID,
                feats_b,
                s.BASIN_MAX_BYTES,
                query=_query(
                    "cuencas",
                    shas["cuencas"],
                    f"reproyección {s.SOURCE_CRS}→EPSG:4326; simplificación {s.BASIN_SIMPLIFY_M} m",
                ),
                extracted_at=started,
                simplification_m=s.BASIN_SIMPLIFY_M,
                limitations=[f"{named} de {len(feats_b)} polígonos tienen nombre.", *s.BASIN_LIMITATIONS],
            )
        )
        feats_p, st = s.watercourse_features(s.read_records(bases["hidrologia"]), bbox)
        out.append(
            _write(
                paths,
                s.PILOT_LAYER_ID,
                feats_p,
                s.PILOT_MAX_BYTES,
                query=_query(
                    "hidrologia",
                    shas["hidrologia"],
                    f"reproyección {s.SOURCE_CRS}→EPSG:4326; recorte al bbox piloto {bbox}; simplificación {s.PILOT_SIMPLIFY_M} m",
                ),
                extracted_at=started,
                simplification_m=s.PILOT_SIMPLIFY_M,
                limitations=[
                    f"{st['con_nombre']} entidades con nombre y {st['sin_nombre']} sin nombre"
                    + (
                        f" ({st['ilegible']} con el nombre ya corrupto en la fuente, no publicado)."
                        if st["ilegible"]
                        else "."
                    ),
                    *s.PILOT_LIMITATIONS,
                ],
                coverage_bbox=bbox,
            )
        )
    except Exception as exc:  # red/formato: registrar y no tocar lo ya publicado
        record_run(
            paths,
            new_run(
                s.SOURCE_ID,
                "siaguapy-hydro",
                started,
                datetime.now(UTC),
                "failed",
                error=f"{type(exc).__name__}: {exc}",
            ),
        )
        raise
    record_run(
        paths,
        new_run(
            s.SOURCE_ID,
            "siaguapy-hydro",
            started,
            datetime.now(UTC),
            "success",
            read=sum(m["feature_count"] for m in out),
            written=sum(m["feature_count"] for m in out),
        ),
    )
    return out
