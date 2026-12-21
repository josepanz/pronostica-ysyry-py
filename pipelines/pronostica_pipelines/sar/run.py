"""Orquesta `ingest sentinel1`: pasadas nuevas → máscara de agua → serie, manifiesto y validación."""

from __future__ import annotations

import hashlib
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np
import rasterio
import yaml
from rasterio.shutil import copy as rio_copy

from ..catalog import _write_stable, new_run, record_run
from ..io import iso, read_json
from ..paths import CONFIG_DIR, Paths
from . import stac, water

REGION_ID = "gran-asuncion-limpio"
LEVEL_STATION_ID = "dmh-2000086218"
EVENT_WINDOW_START = "2026-10-01"
DATASET = "sentinel-1-rtc"
SOURCE_ID = "sentinel1-rtc"
SCHEMA_VERSION = "1"
NOTICE = (
    "Observado por satélite (radar), estimación automática, puede fallar. Estimación informativa, no "
    "constituye una alerta oficial ni sustituye indicaciones de las autoridades."
)
ATTRIBUTION = (
    "Contains modified Copernicus Sentinel data {years} processed by ESA; Sentinel-1 RTC by Catalyst, "
    "distributed by Microsoft Planetary Computer. JRC Global Surface Water (Pekel et al., 2016), "
    "European Commission JRC."
)
LICENSE = (
    "Sentinel-1 RTC (Planetary Computer): CC-BY-4.0 según el campo `license` de la colección STAC; datos "
    "Copernicus Sentinel de acceso libre y gratuito (aviso legal Copernicus). JRC GSW: la colección STAC lo "
    "declara «proprietary»; el JRC lo ofrece de acceso libre con cita obligatoria (Pekel et al., 2016). "
    "Solo se publica una máscara derivada del cauce permanente."
)
SOURCE_URL = "https://planetarycomputer.microsoft.com/dataset/sentinel-1-rtc"
TERMS_URL = "https://planetarycomputer.microsoft.com/terms"
LIMITATIONS = [
    "Un radar ve rugosidad, no «inundación»: el viento sobre el agua abierta la hace brillar y puede ocultarla.",
    "En zona urbana el rebote doble (suelo inundado + paredes) hace que el agua entre edificios se vea brillante: "
    "el área anegada en barrios construidos está subestimada.",
    "La vegetación alta o el monte inundado dispersan la señal: tampoco se detecta el agua bajo copas.",
    "Superficies lisas (asfalto, pistas, techos metálicos) y sombras de radar pueden dar falsos positivos.",
    "Resolución efectiva ≈ 30 m: no resuelve calles ni viviendas; no mide profundidad.",
    "Una pasada cada 6 a 12 días (a las ~06 h hora local): la crecida entre pasadas no se observa.",
    "El área «anegada» excluye el cauce permanente según JRC Global Surface Water (≥ 50 % de ocurrencia), "
    "que cubre 1984–2021: cambios posteriores del cauce o de lagunas cuentan como anegamiento.",
    "El archivo RTC de Planetary Computer tiene huecos (p. ej. pocas pasadas en 2022–2024): la serie no es diaria.",
]
METHOD = (
    "Sentinel-1 IW RTC (γ⁰, VV) promediado a la grilla del DEM (≈30 m); dB = 10·log10(VV). Umbral por pasada: "
    f"Otsu sobre las celdas de la zona de planicie (nivel de conexión DSM ≤ {water.ZONE_MAX_CONNECT_LEVEL_M:g} m), "
    f"acotado a [{water.THRESHOLD_BOUNDS_DB[0]:g}, {water.THRESHOLD_BOUNDS_DB[1]:g}] dB. Agua = VV < umbral y "
    f"nivel de conexión DSM ≤ {water.PLAUSIBLE_MAX_CONNECT_LEVEL_M:g} m (descarta sombras y zonas altas). "
    f"Cauce permanente = JRC GSW occurrence ≥ {water.CHANNEL_MIN_OCCURRENCE} %."
)
CLASS_LEGEND = [
    {"value": 0, "label": "Sin agua detectada"},
    {"value": 1, "label": "Agua observada fuera del cauce permanente"},
    {"value": 2, "label": "Agua dentro del cauce permanente"},
    {"value": 255, "label": "Sin dato (sombra o fuera de la pasada)"},
]
PEAKS_BY_LEVEL = 8
PEAKS_BY_AREA = 6
PEAK_MIN_SEPARATION_DAYS = 20
PEAK_MIN_JRC_PRECISION = 0.6
LOOKBACK_DAYS = 30  # ventana de búsqueda incremental (el archivo RTC llega con retraso)


def load_region() -> dict:
    regions = yaml.safe_load((CONFIG_DIR / "regions.yml").read_text("utf-8"))["regions"]
    return next(r for r in regions if r["id"] == REGION_ID)


def local_date(dt: datetime) -> str:
    return dt.astimezone(ZoneInfo("America/Asuncion")).date().isoformat()


class Grid:
    """DEM de la región (grilla común), plausibilidad y zona derivadas del nivel de conexión del DSM."""

    def __init__(self, paths: Paths):
        dem_path = paths.published / "dem" / f"cop-glo30-{REGION_ID}.tif"
        with rasterio.open(dem_path) as d:
            self.profile = {
                "crs": d.crs,
                "transform": d.transform,
                "width": d.width,
                "height": d.height,
            }
            self.bounds = [round(v, 6) for v in d.bounds]
        self.row_area = water.pixel_area_km2(self.profile["transform"], self.profile["height"])
        self.area_km2 = float(self.row_area.sum() * self.profile["width"])
        self.zone = self.plausible = None
        cl_path = paths.published / "scenarios" / f"connect-level-{REGION_ID}.tif"
        if cl_path.exists():
            with rasterio.open(cl_path) as c:
                cl = c.read(1)
                nodata = c.nodata
            ok = cl != nodata if nodata is not None else np.ones(cl.shape, bool)
            self.zone = ok & (cl <= water.ZONE_MAX_CONNECT_LEVEL_M)
            self.plausible = ok & (cl <= water.PLAUSIBLE_MAX_CONNECT_LEVEL_M)
        self.channel = load_or_fetch_channel(paths, self.profile)


def write_cog_uint8(path: Path, arr: np.ndarray, profile: dict, nodata: int | None = None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    prof = {
        "driver": "GTiff", "dtype": "uint8", "count": 1, "crs": profile["crs"],
        "transform": profile["transform"], "height": arr.shape[0], "width": arr.shape[1],
        "nodata": nodata,
    }  # fmt: skip
    with rasterio.MemoryFile() as mem:
        with mem.open(**prof) as tmp:
            tmp.write(arr, 1)
            rio_copy(
                tmp, path, driver="COG", compress="DEFLATE", predictor=2, blocksize=256, overviews="NONE"
            )


def load_or_fetch_channel(paths: Paths, profile: dict) -> np.ndarray:
    """Cauce permanente (JRC GSW occurrence ≥ 50 %) en la grilla del DEM; se descarga una vez y se publica."""
    path = paths.published / "sar" / f"permanent-water-{REGION_ID}.tif"
    if not path.exists():
        from rasterio.enums import Resampling
        from rasterio.vrt import WarpedVRT

        cat = stac.open_catalog()
        w, s, e, n = load_region()["bbox"]
        items = list(cat.search(collections=["jrc-gsw"], bbox=[w, s, e, n]).items())
        if not items:
            raise RuntimeError("jrc-gsw: sin ítems para el AOI")
        with rasterio.open(stac.sign_href(items[0].assets["occurrence"].href)) as src:
            with WarpedVRT(
                src, crs=profile["crs"], transform=profile["transform"], width=profile["width"],
                height=profile["height"], resampling=Resampling.average,
            ) as vrt:  # fmt: skip
                occ = vrt.read(1)
        write_cog_uint8(path, (occ >= water.CHANNEL_MIN_OCCURRENCE).astype("uint8"), profile)
    with rasterio.open(path) as d:
        return d.read(1).astype(bool)


def process_scene(
    vv_linear: np.ndarray, grid: Grid, p: stac.Pass, coverage: float
) -> tuple[dict, np.ndarray | None]:
    """Registro de pasada y máscara (None si la cobertura es insuficiente)."""
    rec = {
        "id": p.pass_id,
        "datetime": iso(p.start),
        "date": local_date(p.start),
        "orbit": p.orbit,
        "direction": p.direction,
        "platform": p.platform,
        "scenes": [i.id for i in p.items],
        "coverage": round(coverage, 4),
        "status": "ok",
        "threshold_db": None, "otsu_db": None, "threshold_clamped": None,
        "valid_km2": None, "flooded_km2": None, "channel_water_km2": None,
        "jrc_precision": None, "jrc_recall": None,
        "level_m": None, "mask": None,
    }  # fmt: skip
    if coverage < stac.MIN_PARTIAL_COVERAGE:
        rec["status"] = "low_coverage"
        return rec, None
    if coverage < stac.MIN_COVERAGE:
        rec["status"] = (
            "partial"  # área comparable solo dentro de la franja cubierta: no entra en series ni correlaciones
        )
    db = water.to_db(vv_linear)
    cls = water.choose_threshold(db, grid.zone)
    mask = water.classify(db, cls.threshold_db, grid.plausible, grid.channel)
    ag = water.agreement(mask, grid.channel)
    ar = water.areas_km2(mask, grid.row_area)
    rec.update(
        threshold_db=cls.threshold_db, otsu_db=cls.otsu_db, threshold_clamped=cls.clamped,
        valid_km2=round(ar["valid_km2"], 3), flooded_km2=round(ar["flooded_km2"], 3),
        channel_water_km2=round(ar["channel_water_km2"], 3),
        jrc_precision=None if ag["precision"] is None else round(ag["precision"], 4),
        jrc_recall=None if ag["recall"] is None else round(ag["recall"], 4),
    )  # fmt: skip
    return rec, mask


def mask_rel_path(rec: dict) -> str:
    return f"sar/masks/{rec['id']}.tif"


# ---- niveles, validación y selección ----


def load_levels(paths: Paths) -> dict[str, float]:
    s = read_json(paths.published / "series" / f"{LEVEL_STATION_ID}.json")
    return {o["date"]: o["value"] for o in (s or {"observations": []})["observations"]}


def _rank(a: np.ndarray) -> np.ndarray:
    order = a.argsort(kind="mergesort")
    ranks = np.empty(len(a))
    ranks[order] = np.arange(len(a))
    for v in np.unique(a):  # empates: rango medio
        idx = a == v
        if idx.sum() > 1:
            ranks[idx] = ranks[idx].mean()
    return ranks


def correlations(x: list[float], y: list[float]) -> dict:
    n = len(x)
    if n < 5 or np.std(x) == 0 or np.std(y) == 0:
        return {"n": n, "pearson": None, "spearman": None}
    xa, ya = np.array(x, float), np.array(y, float)
    pear = float(np.corrcoef(xa, ya)[0, 1])
    spear = float(np.corrcoef(_rank(xa), _rank(ya))[0, 1])
    return {"n": n, "pearson": round(pear, 3), "spearman": round(spear, 3)}


def _stat(vals: list[float]) -> dict:
    if not vals:
        return {"n": 0, "median": None, "p10": None, "p90": None}
    a = np.array(vals, float)
    return {
        "n": len(vals),
        "median": round(float(np.median(a)), 3),
        "p10": round(float(np.percentile(a, 10)), 3),
        "p90": round(float(np.percentile(a, 90)), 3),
    }


def compute_validation(passes: list[dict]) -> dict:
    ok = [p for p in passes if p["status"] == "ok"]
    with_level = [p for p in ok if p["level_m"] is not None]
    low_thr = None
    low: list[dict] = []
    if len(with_level) >= 8:
        low_thr = round(float(np.percentile([p["level_m"] for p in with_level], 25)), 2)
        low = [p for p in with_level if p["level_m"] <= low_thr]

    def f1(p):
        pr, rc = p["jrc_precision"], p["jrc_recall"]
        return 2 * pr * rc / (pr + rc) if pr and rc else None

    def vals(ps, key):
        return [p[key] for p in ps if p[key] is not None]

    corr_x = [p["level_m"] for p in with_level]
    uq_min = round(float(np.percentile(corr_x, 75)), 2) if len(corr_x) >= 8 else None
    uq = [p for p in with_level if uq_min is not None and p["level_m"] >= uq_min]
    return {
        "reference": f"JRC GSW occurrence ≥ {water.CHANNEL_MIN_OCCURRENCE} % (1984–2021)",
        "low_water_level_max_m": low_thr,
        "channel_recall_low_water": _stat(vals(low, "jrc_recall")),
        "channel_recall_all": _stat(vals(ok, "jrc_recall")),
        "jrc_precision_low_water": _stat(vals(low, "jrc_precision")),
        "jrc_f1_low_water": _stat([v for v in map(f1, low) if v is not None]),
        "level_vs_flooded_km2": correlations(corr_x, [p["flooded_km2"] for p in with_level]),
        "upper_quartile_level_min_m": uq_min,
        "level_vs_flooded_km2_upper_quartile": correlations(
            [p["level_m"] for p in uq], [p["flooded_km2"] for p in uq]
        ),
        "level_vs_total_water_km2": correlations(
            corr_x, [p["flooded_km2"] + p["channel_water_km2"] for p in with_level]
        ),
        "threshold_clamped_fraction": (
            round(sum(1 for p in ok if p["threshold_clamped"]) / len(ok), 3) if ok else None
        ),
        "notes": [
            "El nivel es el de la estación DMH Asunción (río Paraguay) del mismo día local; solo hay nivel diario "
            "2021–2025 y los últimos días de 2026: el resto de la serie no tiene contraparte de nivel.",
            "La correlación mide si el área anegada observada sube con el nivel del río; no valida la forma "
            "ni la profundidad de la inundación. Las pasadas son pocas y el nivel puede cambiar entre la "
            "pasada (06 h) y el promedio del día.",
            "La concordancia con JRC es en celdas de ≈30 m: la orilla mezcla agua y tierra y penaliza la "
            "precisión; JRC es un compuesto histórico, no el estado del día.",
        ],
    }


def select_mask_passes(passes: list[dict]) -> dict[str, str]:
    """id → motivo. Evento completo + picos históricos (por nivel DMH y, sin nivel, por área SAR)."""
    chosen: dict[str, str] = {}
    ok = [p for p in passes if p["status"] == "ok"]
    for p in passes:
        if p["status"] != "low_coverage" and p["date"] >= EVENT_WINDOW_START:
            chosen[p["id"]] = "evento"

    def top(cands: list[dict], key, n: int, reason: str) -> None:
        picked: list[date] = []
        for p in sorted(cands, key=key, reverse=True):
            d = date.fromisoformat(p["date"])
            if all(abs((d - q).days) >= PEAK_MIN_SEPARATION_DAYS for q in picked):
                picked.append(d)
                chosen.setdefault(p["id"], reason)
            if len(picked) >= n:
                break

    hist = [p for p in ok if p["date"] < EVENT_WINDOW_START]
    top([p for p in hist if p["level_m"] is not None], lambda p: p["level_m"], PEAKS_BY_LEVEL, "pico-nivel")
    # Sin nivel, el pico se elige por área SAR, pero solo entre pasadas con concordancia JRC razonable: las de baja
    # precisión (p. ej. 2020, año de río muy bajo con áreas enormes) son sospechosas de falsos positivos, no picos.
    top(
        [p for p in hist if p["level_m"] is None and (p["jrc_precision"] or 0) >= PEAK_MIN_JRC_PRECISION],
        lambda p: p["flooded_km2"],
        PEAKS_BY_AREA,
        "pico-area-sar",
    )
    return chosen


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def finalize(paths: Paths, passes: list[dict], now: datetime, grid: Grid) -> dict:
    levels = load_levels(paths)
    for p in passes:
        p["level_m"] = levels.get(p["date"])
    passes.sort(key=lambda p: p["datetime"])
    chosen = select_mask_passes(passes)
    out_dir = paths.published / "sar" / "masks"
    for p in passes:
        rel = mask_rel_path(p)
        f = paths.published / rel
        if p["id"] in chosen and f.exists():
            p["mask"] = rel
        else:
            p["mask"] = None
            f.unlink(missing_ok=True)  # poda: máscaras históricas fuera de la selección
    if out_dir.exists():
        for f in out_dir.glob("*.tif"):
            if f.stem not in {p["id"] for p in passes if p["mask"]}:
                f.unlink()
    ok = [p for p in passes if p["status"] == "ok"]
    usable = [p for p in passes if p["status"] != "low_coverage"]
    years = sorted({p["date"][:4] for p in passes})
    first, last = (passes[0]["date"], passes[-1]["date"]) if passes else (None, None)
    common = {
        "dataset": DATASET,
        "version": SCHEMA_VERSION,
        "region_id": REGION_ID,
        "bbox": grid.bounds,
        "notice": NOTICE,
        "generated_at": iso(now),
    }
    series = {
        **common,
        "level_station_id": LEVEL_STATION_ID,
        "area_aoi_km2": round(grid.area_km2, 2),
        "unit": "km2",
        "event_window_start": EVENT_WINDOW_START,
        "passes": passes,
    }
    _write_stable(paths.published / "sar" / "flooded-area.json", "sar-flooded-area", series, now)
    masks = []
    for p in passes:
        if p["mask"]:
            f = paths.published / p["mask"]
            masks.append(
                {
                    "id": p["id"],
                    "date": p["date"],
                    "datetime": p["datetime"],
                    "path": p["mask"],
                    "reason": chosen[p["id"]],
                    "sha256": sha256_file(f),
                    "bytes": f.stat().st_size,
                }  # fmt: skip
            )
    channel_file = paths.published / "sar" / f"permanent-water-{REGION_ID}.tif"
    manifest = {
        **common,
        "source": {
            "stac_url": stac.STAC_URL,
            "collection": stac.COLLECTION,
            "polarization": "VV",
            "source_url": SOURCE_URL,
            "terms_url": TERMS_URL,
            "license": LICENSE,
            "attribution": ATTRIBUTION.format(years=f"{years[0]}–{years[-1]}" if years else "2015–2026"),
            "validation_reference": "JRC Global Surface Water (collection jrc-gsw), occurrence v1.4",
        },
        "grid": {
            "crs": "EPSG:4326",
            "width": grid.profile["width"],
            "height": grid.profile["height"],
            "approx_resolution_m": 30,
        },  # fmt: skip
        "classification": {
            "method": METHOD,
            "threshold_bounds_db": list(water.THRESHOLD_BOUNDS_DB),
            "classes": CLASS_LEGEND,
        },
        "permanent_water_file": {
            "path": f"sar/{channel_file.name}",
            "sha256": sha256_file(channel_file),
            "bytes": channel_file.stat().st_size,
        },  # fmt: skip
        "event_window_start": EVENT_WINDOW_START,
        "counts": {
            "passes": len(passes),
            "passes_ok": len(ok),
            "passes_partial": len(usable) - len(ok),
            "masks": len(masks),
            "first_date": first,
            "last_date": last,
        },  # fmt: skip
        "masks": masks,
        "validation": compute_validation(passes),
        "limitations": LIMITATIONS,
    }
    _write_stable(paths.published / "sar" / "manifest.json", "sar-manifest", manifest, now)
    return manifest


# ---- ingesta ----


def regenerate_masks(paths: Paths, recs: list[dict], grid: Grid, workers: int, catalog, reader) -> int:
    """Vuelve a leer las pasadas seleccionadas cuya máscara se podó (cambió la selección de picos)."""
    if not recs:
        return 0
    reader = reader or stac.read_pass
    bbox = load_region()["bbox"]
    n = 0
    for rec in recs:
        found = [
            p for p in stac.search_passes(bbox, rec["date"], rec["date"], catalog) if p.pass_id == rec["id"]
        ]
        if not found:
            continue
        vv, cov = reader(found[0], grid.profile)
        new_rec, mask = process_scene(vv, grid, found[0], cov)
        if mask is not None:
            write_cog_uint8(paths.published / mask_rel_path(new_rec), mask, grid.profile, nodata=255)
            n += 1
    return n


def run_sentinel1(
    paths: Paths,
    since: str | None = None,
    max_new: int | None = None,
    workers: int = 4,
    catalog=None,
    reader=None,
) -> dict:
    """Incremental: busca pasadas desde `since` (o los últimos 30 días / el inicio del evento) y procesa las nuevas."""
    started = datetime.now(UTC)
    reader = reader or stac.read_pass
    try:
        grid = Grid(paths)
        state = read_json(paths.published / "sar" / "flooded-area.json")
        passes = state["passes"] if state else []
        seen = {p["id"] for p in passes}
        if since is None:
            since = (
                (date.fromisoformat(passes[-1]["date"]) - timedelta(days=LOOKBACK_DAYS)).isoformat()
                if passes
                else EVENT_WINDOW_START
            )
        end = (datetime.now(UTC) + timedelta(days=1)).date().isoformat()
        found = stac.search_passes(load_region()["bbox"], since, end, catalog)
        new = [p for p in found if p.pass_id not in seen]
        new.sort(key=lambda p: p.start, reverse=True)  # lo más reciente primero (útil con --max-new)
        if max_new is not None:
            new = new[:max_new]
        written = rejected = failed = partial = 0
        last_error = None

        def work(p: stac.Pass):
            try:
                vv, cov = reader(p, grid.profile)
            except (
                Exception
            ) as exc:  # una pasada que falla no tumba el resto (se reintenta en la próxima corrida)
                return p, None, f"{type(exc).__name__}: {exc}"
            return p, vv, cov

        with ThreadPoolExecutor(max_workers=workers) as ex:
            for p, vv, cov in ex.map(work, new):
                if vv is None:
                    failed += 1
                    last_error = f"{p.pass_id}: {cov}"
                    continue
                rec, mask = process_scene(vv, grid, p, cov)
                if mask is not None:
                    write_cog_uint8(paths.published / mask_rel_path(rec), mask, grid.profile, nodata=255)
                    written += 1
                    if rec["status"] == "partial":
                        partial += 1
                else:
                    rejected += 1
                passes.append(rec)
        levels = load_levels(paths)
        for p in passes:
            p["level_m"] = levels.get(p["date"])
        missing = [
            p
            for pid, _ in select_mask_passes(passes).items()
            for p in passes
            if p["id"] == pid and not (paths.published / mask_rel_path(p)).exists()
        ]
        regen = regenerate_masks(paths, missing, grid, workers, catalog, reader)
        written += regen
        manifest = finalize(paths, passes, started, grid)
    except Exception as exc:
        record_run(
            paths,
            new_run(
                SOURCE_ID, DATASET, started, datetime.now(UTC), "failed", error=f"{type(exc).__name__}: {exc}"
            ),
        )
        raise
    status = "success" if not failed else ("partial" if written or rejected else "failed")
    record_run(
        paths,
        new_run(
            SOURCE_ID, DATASET, started, datetime.now(UTC), status,
            read=len(new), written=written, rejected=rejected, error=last_error,
        ),
    )  # fmt: skip
    return {
        "found": len(found), "new": len(new), "written": written, "low_coverage": rejected, "partial": partial,
        "failed": failed, "manifest": manifest,
    }  # fmt: skip
