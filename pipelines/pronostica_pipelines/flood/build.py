"""`python -m pronostica_pipelines flood build`: terreno sin edificios + cauces quemados + perfil del río + calibración + calles.

Reescribe `scenarios/connect-level-*.tif` y `scenarios/manifest.json` (mismo contrato que `scenarios build`, ampliado),
y publica `scenarios/water-profile.json`, `scenarios/flood-calibration.json`, `optical/masks/*.tif` y `roads/*.json`.
Necesita red (FABDEM, GLO-30 por /vsicurl, Planetary Computer, Overpass) salvo con `--offline` (reusa lo ya publicado).
"""

from __future__ import annotations

import json
import time
from datetime import UTC, datetime

import numpy as np
import rasterio
import yaml
from rasterio.shutil import copy as rio_copy

from ..io import iso, validate, write_text_if_changed, write_validated
from ..paths import CURATED_DIR, Paths
from ..scenarios import build as sb
from ..scenarios.connect import NODATA_LEVEL, aggregates, connect_level
from . import calibrate as C
from . import defenses as D
from . import gauges as G
from . import optical, roads, terrain, zones

REGION = sb.REGION
OPTICAL_DATES = ["2026-12-13", "2026-12-18"]
CAL_MIN_LEVEL_M = (
    5.0  # solo pasadas con el río fuera de su cauce (nivel en Asunción ≥ 5 m): ahí la inundación es fluvial
)
AMBER_U_M = 2.5  # incertidumbre vertical solo del ámbar (ver flood-simulation.md §S24)
BURN_GRID = [0.0, 1.0, 2.0, 3.0]
BURN_F2_TOLERANCE = 0.005  # pérdida máxima de F2 medio aceptada a cambio de mayor acierto cerca de arroyos
OBSTRUCTION_M = (
    1.0  # DSM − FABDEM ≥ 1 m: celda con edificio o árbol alto (donde el radar y el óptico no ven bien)
)
NEAR_STREAM_CELLS = 3
OLD_SLOPE_M_PER_KM = 0.015  # pendiente media del modelo anterior (banda 0–3 cm/km), para el «antes»
KM_PER_DEG_LAT = 111.19

TERRAIN_NOTICE = (
    "Escenario hipotético calculado con el relieve sin edificios ni bosques (FABDEM, 30 m), el perfil del río entre "
    "estaciones; se compara con agua observada por satélite, pero no se resta agua por esa comparación. No considera "
    "caudal, duración ni desagües; de las defensas solo estima costaneras y terraplenes de OSM. No es una predicción ni una alerta."
)


def _row_lats(transform, height: int) -> np.ndarray:
    return transform.f + transform.e * (np.arange(height) + 0.5)


def _old_surface(level_a: float, zero: float, port_lat: float, row_lats: np.ndarray) -> np.ndarray:
    """El modelo anterior: cero + nivel + 1,5 cm/km × distancia al norte del puerto."""
    return zero + level_a + OLD_SLOPE_M_PER_KM * (row_lats - port_lat) * KM_PER_DEG_LAT


def _levels(paths: Paths) -> dict[str, float]:
    rec = json.loads((paths.published / "outlook" / "dmh-2000086218.reconstructed.json").read_text("utf-8"))
    return {o[0]: float(o[1]) for o in rec["observations"]}


def ensure_optical(paths: Paths, profile: dict, refresh: bool) -> list[dict]:
    """Máscaras de agua Sentinel-2 (cacheadas en `optical/masks/`)."""
    out = []
    d = paths.published / "optical" / "masks"
    d.mkdir(parents=True, exist_ok=True)
    for date in OPTICAL_DATES:
        p = d / f"{date.replace('-', '')}.tif"
        if refresh or not p.exists():
            items = optical.search_items(list(profile["bbox"]), date)
            if not items:
                continue
            m = optical.water_mask_for_items(items, profile)
            with rasterio.MemoryFile() as mem:
                prof = {"driver": "GTiff", "dtype": "uint8", "count": 1, "crs": profile["crs"], "transform": profile["transform"],
                        "height": profile["height"], "width": profile["width"], "nodata": optical.NODATA}  # fmt: skip
                with mem.open(**prof) as tmp:
                    tmp.write(m, 1)
                    rio_copy(tmp, p, driver="COG", compress="DEFLATE", blocksize=256, overviews="NONE")
            ids = [i.id for i in items]
        else:
            ids = []
        out.append(
            {
                "date": date,
                "path": f"optical/masks/{p.name}",
                "sha256": terrain.sha256(p),
                "bytes": p.stat().st_size,
                "scenes": ids,
            }
        )
    return out


def observation_sets(paths: Paths, levels: dict[str, float], optical_files: list[dict]) -> list[dict]:
    pub = paths.published
    sar = json.loads((pub / "sar" / "manifest.json").read_text("utf-8"))
    sets = []
    for k in sar["masks"]:
        lv = levels.get(k["date"])
        if lv is None or lv < CAL_MIN_LEVEL_M:
            continue
        a = rasterio.open(pub / k["path"]).read(1)
        sets.append(
            {
                "id": f"S1 {k['date']}",
                "sensor": "Sentinel-1 (radar)",
                "date": k["date"],
                "obs": (a == 1) | (a == 2),
                "valid": a != 255,
                "level": lv,
                "path": k["path"],
            }
        )
    for f in optical_files:
        lv = levels.get(f["date"])
        if lv is None or lv < CAL_MIN_LEVEL_M:
            continue
        a = rasterio.open(pub / f["path"]).read(1)
        sets.append(
            {
                "id": f"S2 {f['date']}",
                "sensor": "Sentinel-2 (óptico, MNDWI)",
                "date": f["date"],
                "obs": a == 1,
                "valid": a != 255,
                "level": lv,
                "path": f["path"],
            }
        )
    return sets


def run_calibration(
    paths: Paths,
    dsm: np.ndarray,
    fab: np.ndarray,
    seeds: np.ndarray,
    lines: list[dict],
    transform,
    sets: list[dict],
    profile: dict,
    perm: np.ndarray,
    zero_a: float,
    port_lat: float,
) -> dict:
    rl = _row_lats(transform, dsm.shape[0])
    obstructed = (dsm - fab) >= OBSTRUCTION_M
    domains = {"all": ~perm, "open": ~perm & ~obstructed, "obstructed": ~perm & obstructed}
    # cerca de cauces OSM (arroyos): celdas a ≤ 3 celdas de un cauce quemable
    from scipy.ndimage import binary_dilation

    streams = terrain.burn_streams(np.zeros_like(dsm), lines, transform, 1.0, skip=seeds)[0] < 0
    near_stream = binary_dilation(streams, iterations=NEAR_STREAM_CELLS) & ~perm
    domains["near_streams"] = near_stream
    t_cache: dict[tuple[str, float], np.ndarray] = {}

    def conn(name: str, depth: float) -> np.ndarray:
        key = (name, depth)
        if key not in t_cache:
            base = dsm if name == "dsm" else fab
            e = terrain.burn_streams(base, lines, transform, depth, skip=seeds)[0] if depth > 0 else base
            t_cache[key] = connect_level(e, seeds)
        return t_cache[key]

    def surface(kind: str, s: dict) -> np.ndarray:
        if kind == "old":
            return _old_surface(s["level"], zero_a, port_lat, rl)
        return G.surface_rows(profile, s["date"], s["level"], rl)

    def eval_option(terrain_name: str, depth: float, surf_kind: str) -> dict:
        cl = conn(terrain_name, depth)
        per, offs = [], []
        for s in sets:
            z = surface(surf_kind, s)
            row = {"id": s["id"], "date": s["date"], "level_m": round(s["level"], 2)}
            row["at_zero"] = {}
            for dn, dm in domains.items():
                dom = dm & s["valid"]
                row["at_zero"][dn] = C.agreement(C.simulate(cl, z, 0.0), s["obs"], dom).rounded()
            off, a = C.fit_offset(cl, z, s["obs"], domains["all"] & s["valid"])
            row["best_offset_m"] = off
            offs.append(off)
            per.append(row)
        return {"per_pass": per, "offsets": offs, "summary": C.summarize_offsets(offs)}

    options = {}
    for tn in ("dsm", "fabdem"):
        for surf in ("old", "profile"):
            key = f"{tn}|burn0|{surf}"
            options[key] = eval_option("dsm" if tn == "dsm" else "fab", 0.0, surf)
    # quemado: se elige la profundidad con mayor F2 medio a su desvío ajustado (empate → la menor)
    burn_rows = []
    for dpt in BURN_GRID:
        r = eval_option("fab", dpt, "profile")
        f2s = []
        for s, off in zip(sets, r["offsets"], strict=True):
            z = surface("profile", s)
            f2s.append(
                C.agreement(C.simulate(conn("fab", dpt), z, off), s["obs"], domains["all"] & s["valid"]).f2
            )
        ns = []
        for s in sets:
            z = surface("profile", s)
            a = C.agreement(
                C.simulate(conn("fab", dpt), z, r["summary"]["median_m"]),
                s["obs"],
                domains["near_streams"] & s["valid"],
            )
            ns.append(a.hit_rate)
        burn_rows.append(
            {
                "depth_m": dpt,
                "mean_f2_fitted": round(float(np.mean(f2s)), 4),
                "mean_hit_near_streams": round(float(np.mean(ns)), 4),
                "median_offset_m": r["summary"]["median_m"],
            }
        )
    # regla: la mayor profundidad cuyo F2 medio no baja más de BURN_F2_TOLERANCE respecto de no quemar (gana acierto cerca de arroyos)
    f2_ref = burn_rows[0]["mean_f2_fitted"]
    best_burn = max(b["depth_m"] for b in burn_rows if f2_ref - b["mean_f2_fitted"] <= BURN_F2_TOLERANCE)
    final_cl = conn("fab", best_burn)
    final = eval_option("fab", best_burn, "profile")
    bias = final["summary"]["median_m"]
    # evaluación del final con el desvío (dentro de muestra y dejando una pasada afuera)
    loo = []
    for i, s in enumerate(sets):
        others = [o for j, o in enumerate(final["offsets"]) if j != i]
        b = float(np.median(others)) if others else 0.0
        z = surface("profile", s)
        row = {
            "id": s["id"],
            "date": s["date"],
            "level_m": round(s["level"], 2),
            "offset_used_m": round(b, 2),
            "in_sample_offset_m": round(bias, 2),
        }
        for dn, dm in domains.items():
            dom = dm & s["valid"]
            row[dn] = C.agreement(C.simulate(final_cl, z, b), s["obs"], dom).rounded()
            row[f"{dn}_in_sample"] = C.agreement(C.simulate(final_cl, z, bias), s["obs"], dom).rounded()
        loo.append(row)
    return {
        "domains": {k: int(v.sum()) for k, v in domains.items()},
        "options": options,
        "burn": burn_rows,
        "best_burn_m": best_burn,
        "final": final,
        "final_loo": loo,
        "bias_m": bias,
        "final_cl": final_cl,
        "obstructed_fraction": round(float(obstructed[~perm].mean()), 3),
    }


def build(paths: Paths, refresh_optical: bool = False, refresh_roads: bool = False) -> dict:
    t0 = time.perf_counter()
    pub = paths.published
    now = datetime.now(UTC)
    dsm_path = pub / "dem" / f"cop-glo30-{REGION}.tif"
    with rasterio.open(dsm_path) as src:
        dsm = src.read(1).astype("float32")
        transform, crs, bounds = src.transform, src.crs, src.bounds
    bbox = (bounds.left, bounds.bottom, bounds.right, bounds.top)
    h, w = dsm.shape
    fab_path = pub / "dem" / f"fabdem-{REGION}.tif"
    if fab_path.exists():
        fab = rasterio.open(fab_path).read(1).astype("float32")
        fab[fab == terrain.NODATA] = np.nan
    else:
        fab = terrain.read_window(bbox, transform, w, h)
        terrain.write_cog(fab_path, fab, {"crs": crs, "transform": transform})
        fab = rasterio.open(fab_path).read(1).astype("float32")
        fab[fab == terrain.NODATA] = np.nan
    hydro = json.loads((pub / "hydro" / f"{sb.HYDRO_LAYER}.geojson").read_text("utf-8"))
    drain = json.loads((pub / "hydro" / "osm-pilot-drainage.geojson").read_text("utf-8"))
    lines = hydro["features"] + drain["features"]
    seeds, seed_info = sb.seeds_from_geojson(hydro, dsm.shape, transform)
    gauge, presets = sb._gauge_and_presets()
    profile = G.build_profile(paths, now)
    levels = _levels(paths)
    prof_grid = {"crs": crs, "transform": transform, "width": w, "height": h, "bbox": list(bbox)}
    optical_files = ensure_optical(paths, prof_grid, refresh_optical)
    sets = observation_sets(paths, levels, optical_files)
    perm = rasterio.open(pub / "sar" / f"permanent-water-{REGION}.tif").read(1).astype(bool)
    cal = run_calibration(
        paths,
        dsm,
        fab,
        seeds,
        lines,
        transform,
        sets,
        profile,
        perm,
        gauge["zero_msnm"],
        gauge["port"]["lat"],
    )
    final_cl = cal.pop("final_cl")
    # defensas contra el río (S28, `flood zones`): paredes en el terreno; detrás, el río entra recién al superarlas
    defs = D.estimate(zones.load_features(paths), fab, transform, seeds)
    if defs:
        walled = D.apply(terrain.burn_streams(fab, lines, transform, cal["best_burn_m"], skip=seeds)[0], defs)
        final_cl = connect_level(walled, seeds)
    # ráster publicado: conectividad con el terreno elegido (+ cauces quemados + defensas)
    out_dir = pub / "scenarios"
    out_path = out_dir / f"connect-level-{REGION}.tif"
    terrain.write_cog(out_path, final_cl, {"crs": crs, "transform": transform}, decimals=2)
    published_level = rasterio.open(out_path).read(1)
    se = fab[seeds & (published_level != NODATA_LEVEL)]
    p5, p50, p95 = (round(float(np.nanpercentile(se, q)), 2) for q in (5, 50, 95))
    min_m = float(np.floor(p5 / sb.STEP_M) * sb.STEP_M)
    max_m = float(np.ceil((p95 + sb.RANGE_ABOVE_M) / sb.STEP_M) * sb.STEP_M)
    cotas, areas, cells = aggregates(published_level, bbox, min_m, max_m, sb.STEP_M)
    diff = (fab - dsm)[~np.isnan(fab)]
    bias = float(cal["bias_m"])
    applied = C.applied_offset(bias)
    field = yaml.safe_load((CURATED_DIR / "field_observations.yml").read_text("utf-8"))
    robust = cal["final"]["summary"]
    n_s1 = sum(1 for x in sets if x["id"].startswith("S1"))
    n_s2 = len(sets) - n_s1
    ys = sorted({x["date"][:4] for x in sets if x["id"].startswith("S1")})
    years = f"{ys[0]} y {ys[-1]}" if len(ys) > 1 else ys[0]
    calibration = {
        "dataset": "flood-calibration",
        "version": "1",
        "generated_at": iso(now),
        "region_id": REGION,
        "notice": "Calibración con agua observada por satélite: compara lo simulado con lo que se ve desde el espacio. El radar y el óptico no ven agua bajo edificios, copas ni vegetación inundada: la «falsa alarma» está inflada de forma desconocida.",
        "method": {
            "observations": "Sentinel-1 RTC (agua fuera del cauce permanente, clases 1–2 de las máscaras publicadas) y Sentinel-2 L2A (MNDWI > 0, nubes y sombras descartadas con SCL), en las pasadas con el río fuera de su cauce (nivel en Asunción ≥ 5 m).",
            "domain": "celdas válidas fuera del cauce permanente (JRC GSW ≥ 50 %); «abierto» = DSM − FABDEM < 1 m; «construido/arbolado» = ≥ 1 m; «cerca de arroyos» = a ≤ 3 celdas de un cauce OSM.",
            "simulation": "connect_level ≤ cota del agua de la fila (perfil del río entre estaciones; modelo anterior = cero + nivel + 1,5 cm/km al norte del puerto) + desvío.",
            "fit": "El desvío vertical se elige por pasada maximizando F2 (acierto ×2) y se resume con la mediana; se informa también dejando una pasada afuera.",
            "caveat": f"{len(sets)} observaciones ({n_s1} de radar entre {years} y {n_s2} ópticas de diciembre de 2026): el desvío es una estimación con pocos datos, no una constante universal.",
        },
        "observations": [
            {
                "id": s["id"],
                "sensor": s["sensor"],
                "date": s["date"],
                "level_asuncion_m": round(s["level"], 2),
                "path": s["path"],
                "obs_cells_outside_channel": int((s["obs"] & s["valid"] & ~perm).sum()),
            }
            for s in sets
        ],
        "optical_masks": [
            {k: v for k, v in f.items() if k != "scenes"} | {"scenes": f["scenes"]} for f in optical_files
        ],
        "domains_cells": cal["domains"],
        "obstructed_fraction": cal["obstructed_fraction"],
        "options": {
            k: {"per_pass": v["per_pass"], "offset_summary": v["summary"]} for k, v in cal["options"].items()
        },
        "burn": cal["burn"],
        "selected": {
            "terrain": "fabdem",
            "burn_depth_m": cal["best_burn_m"],
            "surface": "profile",
            "bias_m": bias,
            "applied_bias_m": applied,
            "bias_robust_sd_m": robust["robust_sd_m"],
            "bias_range_m": [robust["min_m"], robust["max_m"]],
            "n_passes": robust["n"],
        },
        "final_per_pass": cal["final_loo"],
        "field_observations": field["observations"],
        "field_decision": field["decision"],
        "limitations": [
            f"{len(sets)} observaciones (radar de {years} y óptico de diciembre de 2026): poco para validar. El desvío puede cambiar con la crecida o el año.",
            "Las máscaras no ven agua bajo edificios y árboles ni vegetación inundada: el acierto en zonas construidas está subestimado y la falsa alarma sobreestimada.",
            "El desvío absorbe a la vez el datum (EGM2008 vs escala local), el error vertical del DEM y el nivel real del agua en la orilla; no se puede separar.",
            "Las observaciones son de una sola hora del día (~06 h local radar, ~11 h óptico); el nivel diario del río puede haber cambiado unos cm.",
        ],
    }
    write_validated(out_dir / "flood-calibration.json", "flood-calibration", calibration)
    # manifest de escenarios (mismo contrato, ampliado)
    gauge["calibration_bias_m"] = applied
    gauge["calibration_bias_sd_m"] = robust["robust_sd_m"]
    gauge["slope_cm_per_km"] = {
        "min": 0.0,
        "max": 0.0,
    }  # la pendiente ahora sale del perfil del río (water-profile.json)
    gauge["distance_assumption"] = (
        "Cota del agua por latitud según el perfil entre estaciones de la DMH (scenarios/water-profile.json)."
    )
    # Incertidumbre vertical del «peor caso» (ámbar): se conserva la de siempre (±2,5 m = datum ±1 m y DEM ±2 m en cuadratura, gauge_datum.yml).
    # El ámbar = nivel alto + máx(desvío, 0) + U. S33: el azul tampoco resta el desvío negativo (ver applied_offset).
    gauge["vertical_uncertainty_m"] = AMBER_U_M
    manifest = {
        "dataset": "scenario-connect-level",
        "version": "2",
        "method": sb.METHOD
        + f" Terreno: FABDEM V1-2 (sin edificios ni bosques) con cauces OSM quemados {cal['best_burn_m']:g} m.",
        "notice": TERRAIN_NOTICE,
        "vertical_datum": "EGM2008",
        "bbox": [round(v, 6) for v in bbox],
        "width": w,
        "height": h,
        "nodata": NODATA_LEVEL,
        "file": {
            "path": f"scenarios/{out_path.name}",
            "sha256": terrain.sha256(out_path),
            "bytes": out_path.stat().st_size,
        },
        "dem_source": {"path": f"dem/{fab_path.name}", "sha256": terrain.sha256(fab_path)},
        "seeds": {
            "description": sb.SEED_RULE + f" Conteos: {seed_info}.",
            "hydro_layer": sb.HYDRO_LAYER,
            "hydro_sha256": sb._sha(pub / "hydro" / f"{sb.HYDRO_LAYER}.geojson"),
            "cell_count": int(seeds.sum()),
            "elevation_m": {"p5": p5, "p50": p50, "p95": p95},
            "wbm": None,
        },
        "suggested_range": {"min_m": min_m, "max_m": max_m, "step_m": sb.STEP_M},
        "aggregates": {"min_m": min_m, "step_m": sb.STEP_M, "area_km2": areas, "cells": cells},
        "gauge": gauge,
        "presets": presets,
        "terrain": {
            "product": "FABDEM V1-2",
            "kind": "terreno desnudo (edificios y bosques removidos de Copernicus GLO-30)",
            "license": terrain.FABDEM_LICENSE,
            "license_url": terrain.FABDEM_LICENSE_URL,
            "attribution": terrain.FABDEM_ATTRIBUTION,
            "paper": terrain.FABDEM_PAPER,
            "source": "https://huggingface.co/datasets/links-ads/fabdem-v12 (espejo de los datos de la Univ. de Bristol, DOI 10.5523/bris.s5hqmjcdj8yo2ibzi9b4ew3sn)",
            "difference_vs_dsm_m": {
                "median": round(float(np.median(diff)), 2),
                "p5": round(float(np.percentile(diff, 5)), 2),
                "p95": round(float(np.percentile(diff, 95)), 2),
            },
            "burn": {
                "depth_m": cal["best_burn_m"],
                "kinds": list(terrain.BURN_KINDS),
                "note": "Se baja esa profundidad en las celdas de cauces OSM (arroyos, canales, alcantarillas) para que el agua entre por cauces más angostos que 30 m y por debajo de puentes y terraplenes.",
            },
        },
        "calibration": {
            "bias_m": bias,
            "robust_sd_m": robust["robust_sd_m"],
            "range_m": [robust["min_m"], robust["max_m"]],
            "n_passes": robust["n"],
            "file": "scenarios/flood-calibration.json",
            "note": "Desvío MEDIDO con satélite (m), solo de referencia. Negativo = el satélite ve menos agua que el modelo, pero no ve bajo techos ni árboles: desde S33 no se resta (se aplica gauge.calibration_bias_m = máx(medido, 0)).",
        },
        "warnings": [
            f"Screening topográfico con relieve sin edificios (FABDEM 30 m, CC BY-NC-SA 4.0), perfil del río entre estaciones (ceros estimados), comparado con {len(sets)} observaciones satelitales sin restar agua (S33): no es un mapa de inundación, un pronóstico ni un mapa de riesgo.",
            "No considera caudal, duración, desagües ni bombeo; de las defensas solo las costaneras y terraplenes de OSM, con cota estimada (S28). La lluvia local se trata aparte.",
            "OSM puede estar incompleto o desalineado: una semilla o un cauce desplazado cambia el resultado.",
            "Ver docs/methodology/flood-simulation.md (S24) para supuestos, calibración y límites.",
        ],
        "generated_at": iso(now),
    }
    write_validated(out_dir / "manifest.json", "scenario-manifest", manifest)
    # calles
    raw_path = paths.raw / "osm-roads-pilot.json"
    raw_path.parent.mkdir(parents=True, exist_ok=True)
    if refresh_roads or not raw_path.exists():
        raw_path.write_text(json.dumps(roads.fetch(roads.query(list(bbox)))), "utf-8")
    raw = json.loads(raw_path.read_text("utf-8"))
    from scipy.ndimage import binary_dilation

    pond = rasterio.open(pub / "pluvial" / f"ponding-{REGION}.tif").read(1)
    hollow = binary_dilation(
        (pond == 1) | (pond == 2), iterations=2
    )  # hondonadas del relieve (S20) y ≈ 60 m alrededor
    rd = roads.build_roads(raw, published_level, bbox, NODATA_LEVEL, pluvial_keep=hollow)
    rd_doc = {
        "dataset": "pilot-roads",
        "version": "1",
        "generated_at": iso(now),
        "bbox": [round(v, 6) for v in bbox],
        "license": roads.LICENSE,
        "attribution": roads.ATTRIBUTION,
        "source": "OpenStreetMap vía Overpass (highway=motorway…living_street)",
        "terrain_sha256": manifest["file"]["sha256"],
        "level_unit": "decímetros (m×10) del nivel de conexión del terreno; -1 = sin dato",
        "densify_m": roads.DENSIFY_M,
        "classes": rd["classes"],
        "dropped_never_flooded": rd["dropped_never_flooded"],
        "limitations": [
            "OSM es colaborativo: puede omitir calles, tener nombres faltantes o trazados desplazados.",
            "Con celdas de 30 m no se resuelven terraplenes angostos, cordones ni desagües: una calle puede estar más alta o más baja que su celda.",
            "Los puentes y túneles no se marcan. Se publican los tramos que el río alguna vez puede mojar (nivel de conexión ≤ 66 m) y los que tocan hondonadas del relieve (anegamiento por lluvia, S20).",
            "«Anegada» significa que el terreno de la calle queda por debajo del agua simulada; no es un parte de transitabilidad.",
        ],
        "ways": rd["ways"],
    }
    validate("pilot-roads", rd_doc)
    rp = pub / "roads" / "pilot-roads.json"
    write_text_if_changed(rp, _compact_roads(rd_doc))  # una línea por tramo: pesa menos
    manifest["_timing"] = {"total_s": round(time.perf_counter() - t0, 1)}
    manifest["_roads"] = {"ways": len(rd["ways"]), "bytes": rp.stat().st_size}
    manifest["_calibration"] = cal["final"]["summary"]
    return manifest


def _compact_roads(doc: dict) -> str:
    head = {k: v for k, v in doc.items() if k != "ways"}
    parts = json.dumps(head, ensure_ascii=False, indent=1)[:-2]  # sin la llave final
    ways = ",\n".join(json.dumps(w, ensure_ascii=False, separators=(",", ":")) for w in doc["ways"])
    return parts + ',\n "ways": [\n' + ways + "\n ]\n}\n"
