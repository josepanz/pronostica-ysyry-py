"""Ingesta DMH: descarga, parseo, merge acumulativo y registro de la corrida."""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime

from .adapters import dmh
from .catalog import build_stations, load_stations_config, new_run, record_run, station_id
from .io import read_json, write_text_if_changed, write_validated
from .merge import merge_series, to_csv
from .paths import Paths


def ingest_dmh(
    paths: Paths,
    fetcher: Callable[[str], str] = dmh.fetch,
    clock: Callable[[], datetime] = lambda: datetime.now(UTC),
) -> list[dict]:
    """Corre la ingesta de todas las estaciones DMH configuradas. Una falla de fuente se registra
    como run `failed` sin tocar los datos previos; un bug o contrato inválido lanza excepción."""
    runs = []
    for cfg in (c for c in load_stations_config() if c["source_id"] == "dmh"):
        code = cfg["source_station_code"]
        sid = station_id("dmh", code)
        started = clock()
        try:
            html = fetcher(code)
        except Exception as exc:  # falla de fuente (red, HTTP): no es un bug nuestro
            run = new_run(
                "dmh", dmh.SOURCE_DATASET, started, clock(), "failed", error=f"{type(exc).__name__}: {exc}"
            )
        else:
            raw_dir = paths.raw / "dmh"
            raw_dir.mkdir(parents=True, exist_ok=True)
            (raw_dir / f"{code}_{started.strftime('%Y%m%dT%H%M%SZ')}.html").write_text(
                html, encoding="utf-8", newline=""
            )
            parsed = dmh.parse(html)
            if not parsed.readings:
                run = new_run(
                    "dmh",
                    dmh.SOURCE_DATASET,
                    started,
                    clock(),
                    "failed",
                    read=parsed.read,
                    rejected=parsed.rejected,
                    sha256=parsed.sha256,
                    error="Tabla #theDataTable ausente o sin filas válidas (¿cambió el HTML?)",
                )
            else:
                spath = paths.published / "series" / f"{sid}.json"
                series, stats = merge_series(
                    read_json(spath), sid, parsed.readings, dmh.SOURCE_DATASET, started
                )
                write_validated(spath, "series", series)
                write_text_if_changed(spath.with_suffix(".csv"), to_csv(series))
                run = new_run(
                    "dmh",
                    dmh.SOURCE_DATASET,
                    started,
                    clock(),
                    "partial" if parsed.rejected else "success",
                    read=parsed.read,
                    written=stats.written,
                    rejected=parsed.rejected,
                    sha256=parsed.sha256,
                )
        record_run(paths, run)
        runs.append(run)
    build_stations(paths, clock())
    return runs
