"""Ingesta DMH: descarga, parseo, merge acumulativo y registro de la corrida."""

from __future__ import annotations

import time
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

from . import catalog
from .adapters import anuarios, dmh
from .catalog import build_corrections, build_stations, new_run, record_run, station_id
from .io import ContractError, dumps, read_json, write_text_if_changed, write_validated
from .merge import merge_series, to_csv
from .paths import Paths
from .quality import apply_suspect_rule

PAUSE_SECONDS = 2.0  # entre estaciones: 1 request por estación, sin ráfagas


def _write_series(paths: Paths, sid: str, series: dict) -> None:
    spath = paths.published / "series" / f"{sid}.json"
    write_validated(spath, "series", series)
    write_text_if_changed(spath.with_suffix(".csv"), to_csv(series))


def _ingest_station(paths: Paths, cfg: dict, fetcher, clock) -> dict:
    code = cfg["source_station_code"]
    sid = station_id("dmh", code)
    dataset = dmh.run_dataset(code)
    started = clock()
    try:
        html = fetcher(code)
    except Exception as exc:  # falla de fuente (red, HTTP): no es un bug nuestro
        return new_run("dmh", dataset, started, clock(), "failed", error=f"{type(exc).__name__}: {exc}")
    raw_dir = paths.raw / "dmh"
    raw_dir.mkdir(parents=True, exist_ok=True)
    (raw_dir / f"{code}_{started.strftime('%Y%m%dT%H%M%SZ')}.html").write_text(
        html, encoding="utf-8", newline=""
    )
    parsed = dmh.parse(html)
    if not parsed.readings:
        return new_run(
            "dmh", dataset, started, clock(), "failed", read=parsed.read, rejected=parsed.rejected,
            sha256=parsed.sha256, error="Tabla #theDataTable ausente o sin filas válidas (¿cambió el HTML?)",
        )  # fmt: skip
    spath = paths.published / "series" / f"{sid}.json"
    series, stats = merge_series(read_json(spath), sid, parsed.readings, dmh.SOURCE_DATASET, started)
    apply_suspect_rule(series, cfg.get("dmh_extremes"))
    _write_series(paths, sid, series)
    return new_run(
        "dmh", dataset, started, clock(), "partial" if parsed.rejected else "success",
        read=parsed.read, written=stats.written, rejected=parsed.rejected, sha256=parsed.sha256,
    )  # fmt: skip


def ingest_dmh(
    paths: Paths,
    fetcher: Callable[[str], str] = dmh.fetch,
    clock: Callable[[], datetime] = lambda: datetime.now(UTC),
    sleep: Callable[[float], None] = time.sleep,
    pause: float = PAUSE_SECONDS,
) -> list[dict]:
    """Corre la ingesta de todas las estaciones DMH configuradas, 1 request por estación con `pause` s entre
    requests. Un run por estación (`dataset: dmh-convencional-<código>`). Una falla de fuente en una estación
    se registra como run `failed` sin tocar sus datos previos y NO frena a las demás; un contrato inválido
    (bug nuestro) también sigue con las demás pero se relanza al final."""
    runs, contract_errors = [], []
    cfgs = [c for c in catalog.load_stations_config() if c["source_id"] == "dmh"]
    for i, cfg in enumerate(cfgs):
        if i:
            sleep(pause)
        started = clock()
        try:
            run = _ingest_station(paths, cfg, fetcher, clock)
        except Exception as exc:  # bug de parseo/contrato en una estación: se aísla y se relanza al final
            if isinstance(exc, ContractError):
                contract_errors.append(exc)
            run = new_run(
                "dmh", dmh.run_dataset(cfg["source_station_code"]), started, clock(), "failed",
                error=f"{type(exc).__name__}: {exc}",
            )  # fmt: skip
        record_run(paths, run)
        runs.append(run)
    build_stations(paths, clock())
    if contract_errors:
        raise contract_errors[0]
    return runs


# ---- Anuarios Hidrológicos DMH (manual) ----

ANUARIOS_SOURCE_ID = "dmh-anuarios"
MAX_ERROR_CHARS = 900


def load_anuarios_config() -> dict:
    import yaml

    from .paths import CONFIG_DIR

    return yaml.safe_load((CONFIG_DIR / "anuarios.yml").read_text("utf-8"))


def ingest_anuarios(
    paths: Paths,
    downloader: Callable[[str, Path], tuple[int, str]] = anuarios.download,
    clock: Callable[[], datetime] = lambda: datetime.now(UTC),
    with_siap: bool = True,
    corrections: list[anuarios.Correction] | None = None,
) -> tuple[list[dict], dict]:
    """Descarga/lee cada anuario y, para cada estación con tabla, aplica las correcciones documentadas,
    valida y publica SOLO los años que validan. Un run por anuario. Devuelve (runs, informe)."""
    cfg = load_anuarios_config()
    stations = [c for c in catalog.load_stations_config() if c.get("anuario_name")]
    corrections = anuarios.load_corrections() if corrections is None else corrections
    raw_dir = paths.raw / "anuarios"
    siap = _load_siap(cfg, raw_dir, downloader, with_siap)
    series_by_sid: dict[str, dict | None] = {}
    dirty: set[str] = set()
    report: dict = {"years": {}, "siap": siap["status"]}
    runs = []
    for year, rel in sorted(cfg["years"].items()):
        year = int(year)
        url = cfg["base_url"] + rel
        dataset = anuarios.DATASET_TEMPLATE.format(year=year)
        started = clock()
        pdf = raw_dir / f"{year}.pdf"
        entry: dict = {"url": url, "stations": {}}
        report["years"][year] = entry
        try:
            if not pdf.exists():
                downloader(url, pdf)
            data = pdf.read_bytes()
            entry.update(size_bytes=len(data), sha256=anuarios.sha256_bytes(data))
            texts = anuarios.find_table_texts(pdf, [c["anuario_name"] for c in stations])
        except Exception as exc:  # falla de fuente o PDF con otra estructura: se rechaza el año
            runs.append(
                new_run(ANUARIOS_SOURCE_ID, dataset, started, clock(), "failed",
                        sha256=entry.get("sha256"), error=f"{type(exc).__name__}: {exc}")
            )  # fmt: skip
            entry["status"] = "failed"
            entry["problems"] = [str(exc)]
            continue
        read = written = rejected = 0
        rejected_msgs: list[str] = []
        for scfg in stations:
            code = scfg["source_station_code"]
            sid = station_id("dmh", code)
            st_entry: dict = {"name": scfg["name"]}
            entry["stations"][code] = st_entry
            text = texts.get(anuarios.norm_name(scfg["anuario_name"]))
            if text is None:
                st_entry["status"] = "absent"  # esa estación no tiene tabla (única) en este anuario
                continue
            try:
                table = anuarios.parse_table(text, year)
                problems = anuarios.apply_corrections(table, sid, corrections) + anuarios.validate_table(
                    table
                )
            except Exception as exc:  # la tabla de esta estación no se pudo parsear: se omite el año
                st_entry.update(status="failed", problems=[f"{type(exc).__name__}: {exc}"])
                rejected_msgs.append(f"{scfg['name']}: {exc}")
                continue
            days = sum(1 for v, _ in table.cells.values() if v is not None)
            read += days
            if problems:
                st_entry.update(status="rejected", problems=problems, days=days)
                rejected += days
                rejected_msgs.append(f"{scfg['name']}: " + " | ".join(problems[:4]))
                continue
            rs = anuarios.readings(table)
            if not rs:
                st_entry.update(status="empty", days=0)
                continue
            if sid not in series_by_sid:
                series_by_sid[sid] = read_json(paths.published / "series" / f"{sid}.json")
            series, stats = merge_series(series_by_sid[sid], sid, rs, dataset, started, prevail=True)
            series_by_sid[sid] = series
            dirty.add(sid)
            written += stats.written
            st_entry.update(status="published", days=days)
            if table.corrected:
                st_entry["corrected"] = sorted(
                    d.isoformat() for d in (c.date for c in table.corrected.values())
                )
            if code == cfg.get("siap_station_code") and siap["data"]:
                entry["siap"] = anuarios.compare_siap(table, siap["data"])
        status = "partial" if rejected_msgs else "success"
        entry["status"] = "published" if not rejected_msgs else "partial"
        runs.append(
            new_run(ANUARIOS_SOURCE_ID, dataset, started, clock(), status, read=read, written=written,
                    rejected=rejected, sha256=entry["sha256"],
                    error=(f"Año {year}: estaciones NO publicadas: " + " ; ".join(rejected_msgs))[:MAX_ERROR_CHARS]  # noqa: E501
                    if rejected_msgs else None)
        )  # fmt: skip
    by_sid = {station_id("dmh", c["source_station_code"]): c for c in stations}
    for sid in sorted(dirty):
        series = series_by_sid[sid]
        apply_suspect_rule(series, by_sid[sid].get("dmh_extremes"))
        _write_series(paths, sid, series)
    for run in reversed(runs):  # el más reciente queda primero en runs.json
        record_run(paths, run)
    raw_dir.mkdir(parents=True, exist_ok=True)
    (raw_dir / "report.json").write_text(dumps(report), encoding="utf-8", newline="")
    build_corrections(paths, corrections)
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
