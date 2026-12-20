"""Ingesta DMH: descarga, parseo, merge acumulativo y registro de la corrida."""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

from .adapters import anuarios, dmh
from .catalog import build_stations, load_stations_config, new_run, record_run, station_id
from .io import dumps, read_json, write_text_if_changed, write_validated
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


# ---- Anuarios Hidrológicos DMH (manual) ----

ANUARIOS_SOURCE_ID = "dmh-anuarios"


def load_anuarios_config() -> dict:
    import yaml

    from .paths import CONFIG_DIR

    return yaml.safe_load((CONFIG_DIR / "anuarios.yml").read_text("utf-8"))


def ingest_anuarios(
    paths: Paths,
    downloader: Callable[[str, Path], tuple[int, str]] = anuarios.download,
    clock: Callable[[], datetime] = lambda: datetime.now(UTC),
    with_siap: bool = True,
) -> tuple[list[dict], dict]:
    """Descarga/lee cada anuario, valida y publica solo los años que validan. Devuelve (runs, informe)."""
    cfg = load_anuarios_config()
    st = cfg["station"]
    sid = station_id(st["source_id"], st["source_station_code"])
    raw_dir = paths.raw / "anuarios"
    siap = _load_siap(cfg, raw_dir, downloader, with_siap)
    spath = paths.published / "series" / f"{sid}.json"
    series = read_json(spath)
    report: dict = {"years": {}, "siap": siap["status"]}
    runs = []
    for year, rel in sorted(cfg["years"].items()):
        year = int(year)
        url = cfg["base_url"] + rel
        dataset = anuarios.DATASET_TEMPLATE.format(year=year)
        started = clock()
        pdf = raw_dir / f"{year}.pdf"
        entry: dict = {"url": url}
        report["years"][year] = entry
        try:
            if not pdf.exists():
                downloader(url, pdf)
            data = pdf.read_bytes()
            entry.update(size_bytes=len(data), sha256=anuarios.sha256_bytes(data))
            table = anuarios.parse_table(anuarios.find_table_text(pdf), year)
            problems = anuarios.validate_table(table)
        except Exception as exc:  # falla de fuente o PDF con otra estructura: se rechaza el año
            runs.append(
                new_run(ANUARIOS_SOURCE_ID, dataset, started, clock(), "failed",
                        sha256=entry.get("sha256"), error=f"{type(exc).__name__}: {exc}")
            )  # fmt: skip
            entry["status"] = "failed"
            entry["problems"] = [str(exc)]
            continue
        entry["coordinates_line"] = anuarios.station_coordinates_found(pdf)
        entry["siap"] = anuarios.compare_siap(table, siap["data"]) if siap["data"] else None
        read = sum(1 for v, _ in table.cells.values() if v is not None)
        if problems:
            entry["status"] = "rejected"
            entry["problems"] = problems
            runs.append(
                new_run(ANUARIOS_SOURCE_ID, dataset, started, clock(), "partial", read=read,
                        rejected=read, sha256=entry["sha256"],
                        error=f"Año {year} NO publicado: " + " | ".join(problems[:10]))
            )  # fmt: skip
            continue
        series, stats = merge_series(series, sid, anuarios.readings(table), dataset, started, prevail=True)
        entry["status"] = "published"
        entry["days"] = read
        runs.append(
            new_run(ANUARIOS_SOURCE_ID, dataset, started, clock(), "success", read=read,
                    written=stats.written, sha256=entry["sha256"])
        )  # fmt: skip
    if series is not None and any(e["status"] == "published" for e in report["years"].values()):
        write_validated(spath, "series", series)
        write_text_if_changed(spath.with_suffix(".csv"), to_csv(series))
    for run in reversed(runs):  # el más reciente queda primero en runs.json
        record_run(paths, run)
    raw_dir.mkdir(parents=True, exist_ok=True)
    (raw_dir / "report.json").write_text(dumps(report), encoding="utf-8", newline="")
    build_stations(paths, clock())
    return runs, report


def _load_siap(cfg: dict, raw_dir: Path, downloader, enabled: bool) -> dict:
    if not enabled or not cfg.get("siap_xlsx_url"):
        return {"status": "omitido", "data": None}
    try:
        xlsx = raw_dir / "siap-ind43.xlsx"
        if not xlsx.exists():
            downloader(cfg["siap_xlsx_url"], xlsx)
        return {"status": "ok", "data": anuarios.read_siap_monthly_max(xlsx)}
    except Exception as exc:  # contraste opcional: nunca bloquea
        return {"status": f"no disponible ({type(exc).__name__}: {exc})", "data": None}
