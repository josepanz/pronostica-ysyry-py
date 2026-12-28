"""CLI de pronostica_pipelines.

ingest {dmh,emas,automaticas,dem,anuarios,hydro-osm,poi,hydro-siaguapy,chirps,sentinel1,glofas,ana,ina,press,news,affected,return-periods,catalog,all} | db sync | evaluate {baselines,operational}
| forecast {run,outlook} | external run | scenarios build | flood {build,zones} | analyze chirps-sensitivity
"""

from __future__ import annotations

import argparse
import sys
from datetime import UTC, datetime

from .paths import Paths


def _db_sync() -> int:
    from .db import DbSyncError, database_url_from_env, format_report, sync
    from .io import ContractError

    try:
        rep = sync(database_url_from_env())
    except (DbSyncError, ContractError) as e:
        print(f"db sync: ERROR {e}", file=sys.stderr)
        return 2
    print(format_report(rep))
    return 0


def main(argv: list[str] | None = None) -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(prog="pronostica_pipelines")
    sub = ap.add_subparsers(dest="cmd", required=True)
    ing = sub.add_parser("ingest")
    ing.add_argument(
        "target",
        choices=[
            "dmh",
            "dem",
            "anuarios",
            "hydro-osm",
            "poi",
            "hydro-siaguapy",
            "chirps",
            "sentinel1",
            "glofas",
            "ana",
            "ina",
            "press",
            "news",
            "emas",
            "automaticas",
            "affected",
            "return-periods",
            "catalog",
            "all",
        ],
    )
    ing.add_argument(
        "--backfill",
        action="store_true",
        help="glofas: rebajar la reanálisis completa (por defecto, incremental)",
    )
    ing.add_argument("--verify", action="store_true", help="press: re-descargar cada URL y verificar la cita")
    ing.add_argument("--point", help="glofas: solo este punto")
    ing.add_argument(
        "--since", help="sentinel1: buscar pasadas desde esta fecha (AAAA-MM-DD); emas: reconsultar el listado diario desde esa fecha; por defecto incremental"
    )
    ing.add_argument(
        "--max-new",
        type=int,
        help="sentinel1: máximo de pasadas nuevas a procesar (las más recientes primero)",
    )
    ing.add_argument("--days", type=int, default=2, help="emas: días locales (hoy hacia atrás) cuyo listado diario se vuelve a pedir")
    ing.add_argument("--workers", type=int, default=4, help="sentinel1: lecturas en paralelo")
    ing.add_argument("--layer", action="append", help="hydro-osm: solo esta capa (osm-pilot | osm-pilot-drainage | osm-py-rivers)")
    ing.add_argument("--refresh", action="store_true", help="hydro-siaguapy: volver a descargar los ZIP")
    db = sub.add_parser("db", help="base de datos Postgres/Supabase")
    db.add_argument("action", choices=["sync"])
    ev = sub.add_parser("evaluate", help="evaluación retrospectiva (no publica pronósticos)")
    ev.add_argument("target", choices=["baselines", "operational", "glofas-fit", "exog"])
    ev.add_argument("--station", help="solo esta estación (por defecto, todas las elegibles)")
    fc = sub.add_parser("forecast", help="pronóstico operativo experimental de nivel (con salvaguardas)")
    fc.add_argument("action", choices=["run", "outlook"])
    fc.add_argument("--station", help="solo esta estación")
    fc.add_argument("--river", choices=["paraguay", "parana"], default="paraguay", help="outlook: estaciones de qué río")
    fc.add_argument("--once-a-day", action="store_true", help="outlook: omitir las estaciones ya calculadas hoy (UTC)")
    sc = sub.add_parser("scenarios", help="escenarios hipotéticos de screening topográfico (manual)")
    sc.add_argument("action", choices=["build"])
    fl = sub.add_parser("flood", help="simulación de inundación: build (piloto, S24), zones (zonas de 30 m y defensas, S28) y corridor (90 m, S31)")
    fl.add_argument("action", choices=["build", "zones", "corridor"])
    fl.add_argument("--only", nargs="*", help="corridor: recalcular solo estos tramos")
    fl.add_argument("--offline", action="store_true", help="zones: reusar la última respuesta de Overpass (data/raw)")
    fl.add_argument("--refresh-optical", action="store_true", help="volver a calcular las máscaras Sentinel-2")
    fl.add_argument("--refresh-roads", action="store_true", help="volver a pedir las calles a Overpass")
    pc = sub.add_parser("places", help="índice de lugares de Paraguay para la búsqueda (OSM, manual)")
    pc.add_argument("action", choices=["build"])
    pl = sub.add_parser("pluvial", help="hondonadas y acumulación de flujo sobre el DSM (manual)")
    pl.add_argument("action", choices=["build"])
    ex = sub.add_parser("external", help="fuentes externas S35 (algunas requieren cuenta gratuita)")
    ex.add_argument("action", choices=["run"])
    ex.add_argument("--only", nargs="*", help="solo estas fuentes (ids de external/summary.json)")
    ex.add_argument("--no-eval", action="store_true", help="no repetir el backtest")
    an = sub.add_parser("analyze", help="análisis manuales reproducibles (no publican datos)")
    an.add_argument("target", choices=["chirps-sensitivity", "outlook-rain"])
    an.add_argument("--area", help="área de lluvia (por defecto, la primera de rain_areas.yml)")
    an.add_argument("--out", help="escribe el resultado completo en este JSON")
    args = ap.parse_args(argv)
    if args.cmd == "analyze" and args.target == "outlook-rain":
        import json

        from .outlook.rainfeat import run_analysis

        res = run_analysis(Paths())
        text = json.dumps(res, ensure_ascii=False, indent=2)
        if args.out:
            from pathlib import Path

            Path(args.out).write_text(text + "\n", encoding="utf-8")
        print(text)
        return 0
    if args.cmd == "analyze":
        import json

        from .sensitivity import run_sensitivity

        res = run_sensitivity(Paths(), args.area)
        text = json.dumps(res, ensure_ascii=False, indent=2)
        if args.out:
            from pathlib import Path

            Path(args.out).write_text(text + "\n", encoding="utf-8")
        print(text)
        return 0
    if args.cmd == "external":
        from .external.run import run as run_external

        run_external(Paths(), only=args.only, with_eval=not args.no_eval)
        return 0
    if args.cmd == "pluvial":
        from .pluvial.build import build as pluvial_build

        pm = pluvial_build(Paths())
        print(f"pluvial build: {pm['file']['path']} {pm['file']['bytes']} bytes, {pm['stats']}")
        return 0
    if args.cmd == "flood" and args.action == "corridor":
        from .flood.corridor import build as corridor_build

        c = corridor_build(Paths(), offline=args.offline, only=args.only)
        print(f"flood corridor: {[t['id'] for t in c['tramos']]}")
        return 0
    if args.cmd == "flood" and args.action == "zones":
        import httpx
        import rasterio

        from .flood.zones import build as zones_build

        try:
            z = zones_build(Paths(), offline=args.offline)
        except (httpx.HTTPError, rasterio.errors.RasterioIOError) as e:  # falla suave: queda lo publicado
            print(f"flood zones: no se pudo actualizar ({e}); se conserva lo publicado", file=sys.stderr)
            return 0
        print(f"flood zones: {[x['id'] for x in z['zones']]}; defensas piloto {len(z['pilot']['defenses'])}")
        return 0
    if args.cmd == "flood":
        from .flood.build import build as flood_build

        m = flood_build(Paths(), refresh_optical=args.refresh_optical, refresh_roads=args.refresh_roads)
        print(
            f"flood build: {m['file']['path']} {m['file']['bytes']} bytes, desvío medido {m['calibration']['bias_m']} m (aplicado máx(., 0)) "
            f"(±{m['calibration']['robust_sd_m']}), calles {m['_roads']}, {m['_timing']}"
        )
        return 0
    if args.cmd == "scenarios":
        from .scenarios.build import build

        m = build(Paths())
        t = m.pop("_timing")
        print(
            f"scenarios build: {m['file']['path']} {m['file']['bytes']} bytes, semillas={m['seeds']['cell_count']}, "
            f"rango {m['suggested_range']['min_m']}–{m['suggested_range']['max_m']} m, tiempos {t}"
        )
        return 0
    if args.cmd == "evaluate" and args.target == "glofas-fit":
        from .glofas_fit import run_fits

        for sid, r in run_fits(Paths()):
            print(
                f"evaluate glofas-fit {sid}: "
                + (
                    "sin solapamiento suficiente"
                    if r is None
                    else f"r={r['pearson_r']} lag={r['best_lag_days']} MAE={r['residual']['mae_m']} m (test {r['residual']['mae_m_test_half']} m)"
                )
            )
        return 0
    if args.cmd == "evaluate" and args.target == "exog":
        from .forecast.exog import eligible_stations, evaluate_exog

        for sid in [args.station] if args.station else eligible_stations(Paths()):
            r = evaluate_exog(Paths(), sid)
            used = {a["horizon"]: a["candidates"][0] for a in r["adopted"]}
            print(f"evaluate exog {sid}: {len(r['candidates'])} candidatos, adoptados {used or 'ninguno'}")
        return 0
    if args.cmd == "evaluate":
        from .forecast.evaluate import run_baselines, run_operational_eval

        run = run_baselines if args.target == "baselines" else run_operational_eval
        res = run(Paths(), args.station)
        for sid, r in res:
            print(f"evaluate {args.target} {sid}: {len(r['metrics'])} métricas")
        if not res:
            print(f"evaluate {args.target}: ninguna estación elegible", file=sys.stderr)
            return 2
        return 0
    if args.cmd == "places":
        from .places import format_report as places_report
        from .places import run_build

        print(places_report(run_build(Paths())))
        return 0
    if args.cmd == "forecast" and args.action == "outlook":
        from .outlook.run import format_report as outlook_report
        from .outlook.run import run_all
        from .outlook.stations import PARANA_STATIONS

        chosen = (args.station,) if args.station else (PARANA_STATIONS if args.river == "parana" else None)
        results = run_all(Paths(), stations=chosen, once_a_day=args.once_a_day)
        for r in results.values():
            print(outlook_report(r), f"[{r.get('_seconds')} s]")
        return 0
    if args.cmd == "forecast":
        from .forecast.operational import format_report, run_forecasts

        results = run_forecasts(Paths(), only=args.station)
        print(format_report(results))
        return 0
    if args.cmd == "db":
        return _db_sync()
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
    if t == "hydro-osm":  # manual: no forma parte de `all` (Overpass pide uso moderado)
        from .hydro import ingest_hydro_osm

        ms = ingest_hydro_osm(paths, only=set(args.layer) if args.layer else None)
        for m in ms:
            f = m["files"][0]
            print(
                f"hydro-osm {m['layer_id']}: {m['feature_count']} features, {f['bytes']} bytes, "
                f"sha256={f['sha256'][:12]}"
            )
        if len(ms) < (len(args.layer) if args.layer else 3):
            print("hydro-osm: alguna capa falló (ver ingestion/runs.json)", file=sys.stderr)
    if t == "poi":  # semanal (poi.yml); no forma parte de `all`
        from .poi import ingest as ingest_poi

        r = ingest_poi(paths)
        print(f"poi: {r}")
    if t == "hydro-siaguapy":  # manual: descarga única de 3 ZIP (~32 MB); no forma parte de `all`
        from .hydro_siaguapy import ingest_hydro_siaguapy

        for m in ingest_hydro_siaguapy(paths, refresh=args.refresh):
            f = m["files"][0]
            print(
                f"hydro-siaguapy {m['layer_id']}: {m['feature_count']} features, {f['bytes']} bytes, "
                f"sha256={f['sha256'][:12]}"
            )
    if t == "chirps":  # manual: no forma parte de `all` (cron diario); incremental
        from .chirps import ingest_chirps

        for product in ("final", "prelim"):  # el preliminar solo cubre días posteriores al último final
            run = ingest_chirps(paths, product=product)
            print(
                f"chirps/{product} {run['dataset']}: {run['status']} "
                f"días_disponibles={run['available_days']} "
                f"leídos={run['records_read']} escritos={run['records_written']} "
                f"sin_dato={run['records_rejected']}"
                + (f" error={run['error_message']}" if run["error_message"] else "")
            )
    if (
        t == "sentinel1"
    ):  # no forma parte de `all`; en CI corre como paso aparte que no puede romper la ingesta DMH
        from .sar.run import run_sentinel1

        r = run_sentinel1(paths, since=args.since, max_new=args.max_new, workers=args.workers)
        c = r["manifest"]["counts"]
        print(
            f"sentinel1: encontradas={r['found']} nuevas={r['new']} máscaras={r['written']} "
            f"baja_cobertura={r['low_coverage']} parciales={r['partial']} fallidas={r['failed']} | total pasadas={c['passes']} "
            f"(ok={c['passes_ok']}) máscaras publicadas={c['masks']}"
        )
    if t in (
        "glofas",
        "all",
    ):  # pronóstico/archivo diario; la reanálisis es incremental (o completa con --backfill)
        from .glofas import ingest_glofas

        for run in ingest_glofas(paths, backfill=args.backfill, only=args.point):
            print(
                f"{run['dataset']}: {run['status']} leídos={run['records_read']} escritos={run['records_written']}"
                + (f" error={run['error_message']}" if run["error_message"] else "")
            )
    if t in ("ana", "ina", "all"):
        from .upstream import ingest_upstream

        for run in ingest_upstream(paths, only_source=None if t == "all" else t):
            print(
                f"{run['dataset']}: {run['status']} leídos={run['records_read']} escritos={run['records_written']}"
                + (f" error={run['error_message']}" if run["error_message"] else "")
            )
    if t == "news":  # recolector de titulares: workflow propio, no forma parte de `all`
        from .news import build_news

        r = build_news(paths)
        print(f"news: {r['items']} titulares; {r['ok']} fuentes leídas, {r['failed']} con error; cambió={r['changed']}")
        return 0 if r["ok"] else 1
    if t == "press":  # curado a mano: no forma parte de `all`
        from .press import build_press

        for sid, n in build_press(paths, verify=args.verify).items():
            print(f"press {sid}: {n} registros")
    if t == "affected":  # curado a mano (S25): no forma parte de `all`
        from .affected import build_affected

        doc = build_affected(paths, verify=args.verify)
        ok = sum(1 for r in doc["records"] if r["quote_verified"])
        print(f"affected: {len(doc['records'])} registros, {ok} con cita verificada")
    if t == "return-periods":  # derivado y curado (S25): no forma parte de `all`
        from .returnperiods import write_return_periods

        doc = write_return_periods(paths)
        print(f"return-periods: titular={doc['headline_id']}, {len(doc['own'])} ajustes propios + tabla BID")
    if t == "emas":  # horario (emas.yml): no forma parte de `all`; falla suave
        from datetime import date as _date

        from .emas import ingest_emas

        r = ingest_emas(paths, days=args.days, since=_date.fromisoformat(args.since) if args.since else None)
        print(
            f"emas: {r['status']} estaciones={r['stations']} al_día={r.get('fresh')} sin_transmitir={r.get('stale')} "
            f"días_consultados={r['fetched_days']} días_cambiados={r.get('changed_days')} revisiones={r.get('revised_rows')}"
            + (f" errores={r['errors']}" if r["errors"] else "")
        )
    if t == "automaticas":  # cada 3 h (emas.yml): no forma parte de `all`; falla suave
        from .automaticas import ingest_automaticas

        r = ingest_automaticas(paths)
        if r["status"] != "success":
            print(f"automaticas: {r['status']} {r['error']} (se conserva lo publicado)", file=sys.stderr)
        else:
            print(f"automaticas: {r['read']} filas, sin reconocer: {r['unknown']}")
            for row in r["stations"]:
                print("  {} estado={} fecha={} nivel={} desactualizada={}".format(*row))
    if t in ("catalog", "all"):
        from .catalog import build_catalog

        build_catalog(paths, datetime.now(UTC))
        print("catalog: sources, events, stations escritos")
    return 0  # fallas de fuente quedan registradas en runs.json; bugs/contrato lanzan excepción
