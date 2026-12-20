"""CLI: python -m pronostica_pipelines ingest {dmh,dem,catalog,all}"""

from __future__ import annotations

import argparse
import sys
from datetime import UTC, datetime

from .catalog import build_catalog
from .paths import Paths


def main(argv: list[str] | None = None) -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(prog="pronostica_pipelines")
    sub = ap.add_subparsers(dest="cmd", required=True)
    ing = sub.add_parser("ingest")
    ing.add_argument("target", choices=["dmh", "dem", "anuarios", "catalog", "all"])
    args = ap.parse_args(argv)
    paths = Paths()
    t = args.target
    if t in ("dmh", "all"):
        from .ingest import ingest_dmh

        for run in ingest_dmh(paths):
            print(
                f"{run['dataset']}: {run['status']} leídos={run['records_read']} "
                f"escritos={run['records_written']} rechazados={run['records_rejected']}"
                + (f" error={run['error_message']}" if run["error_message"] else "")
            )
    if t in ("dem", "all"):
        from .dem.clip import run_dem

        m = run_dem(paths)
        for f in m["files"]:
            print(f"dem: {f['path']} {f['width']}x{f['height']} sha256={f['sha256'][:12]}")
    if t == "anuarios":  # manual: no forma parte de `all` (cron diario)
        from .ingest import ingest_anuarios

        runs, report = ingest_anuarios(paths)
        for run in runs:
            print(
                f"anuarios {run['dataset']}: {run['status']} días={run['records_read']} "
                f"escritos={run['records_written']} rechazados={run['records_rejected']}"
                + (f" error={run['error_message']}" if run["error_message"] else "")
            )
        print(f"anuarios: contraste SIAP = {report['siap']}")
        for y, e in report["years"].items():
            if e.get("siap"):
                print(f"  siap {y}: {e['siap']}")
            for code, st in e.get("stations", {}).items():
                if st["status"] != "published":
                    print(f"  {y} {st['name']} ({code}): {st['status']} {st.get('problems', '')}")
    if t in ("catalog", "all"):
        build_catalog(paths, datetime.now(UTC))
        print("catalog: sources, events, stations escritos")
    return 0  # fallas de fuente quedan registradas en runs.json; bugs/contrato lanzan excepción
