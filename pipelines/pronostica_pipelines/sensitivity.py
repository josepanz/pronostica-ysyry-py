"""Sensibilidad de CHIRPS v3: variante `rnl` (reparto con ERA5) vs `sat` (reparto con IMERG), análisis manual.

No publica nada en `data/published`: calcula estadísticas sobre los días comunes y las imprime / escribe en un
JSON (`--out`). La serie `rnl` se toma de lo ya publicado (misma media areal); `sat` se lee de la fuente por
HTTP range con el mismo lector que la ingesta. Todo lo de `docs/methodology/rain.md` sale de acá.
"""

from __future__ import annotations

import math
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import date

import numpy as np

from . import chirps as ingest
from .adapters import chirps
from .io import read_json
from .paths import Paths

WET_MM = 1.0
HEAVY_MM = 20.0


def variant_cfg(base: dict, variant: str, product: str = "final") -> dict:
    """Config de dataset (url/patrón) de otra variante, derivada de la `final/rnl` de `rain_areas.yml`."""
    cfg = dict(base)
    if product == "final":
        cfg["base_url"] = base["base_url"].replace("/final/rnl", f"/final/{variant}")
        cfg["file_pattern"] = base["file_pattern"].replace(".rnl.", f".{variant}.")
    else:
        cfg["base_url"] = base["base_url"].replace("/final/rnl", "/prelim/sat")
        cfg["file_pattern"] = base["file_pattern"].replace(".rnl.", ".prelim.")
    return cfg


def _ranks(x: np.ndarray) -> np.ndarray:
    """Rangos con empates promediados (hay muchísimos ceros)."""
    order = np.argsort(x, kind="mergesort")
    ranks = np.empty(len(x), dtype="float64")
    sx = x[order]
    i = 0
    while i < len(x):
        j = i
        while j + 1 < len(x) and sx[j + 1] == sx[i]:
            j += 1
        ranks[order[i : j + 1]] = (i + j) / 2 + 1
        i = j + 1
    return ranks


def _pearson(a: np.ndarray, b: np.ndarray) -> float | None:
    if len(a) < 3 or a.std() == 0 or b.std() == 0:
        return None
    return float(np.corrcoef(a, b)[0, 1])


def pentad_key(d: date) -> tuple[int, int, int]:
    """Pentada CHIRPS: días 1-5, 6-10, 11-15, 16-20, 21-25 y 26-fin de mes (la sexta es más corta o larga)."""
    return d.year, d.month, min((d.day - 1) // 5, 5)


def _block_sums(
    a: dict[str, float], b: dict[str, float], key: Callable[[date], tuple]
) -> tuple[np.ndarray, np.ndarray]:
    """Suma por bloque, solo de bloques completos en ambas series (sin días faltantes)."""
    from collections import defaultdict

    sa: dict = defaultdict(float)
    sb: dict = defaultdict(float)
    cnt: dict = defaultdict(int)
    for iso in sorted(set(a) & set(b)):
        k = key(date.fromisoformat(iso))
        sa[k] += a[iso]
        sb[k] += b[iso]
        cnt[k] += 1
    keys = sorted(k for k in cnt if cnt[k] == _block_len(k, key))
    return np.array([sa[k] for k in keys]), np.array([sb[k] for k in keys])


def _block_len(k: tuple, key: Callable[[date], tuple]) -> int:
    if len(k) == 3:  # pentada
        y, m, p = k
        first = date(y, m, 1 + 5 * p)
        nxt = date(y + (m == 12), m % 12 + 1, 1)
        return ((nxt - first).days) if p == 5 else 5
    y, m = k
    return (date(y + (m == 12), m % 12 + 1, 1) - date(y, m, 1)).days


def compare(a: dict[str, float], b: dict[str, float]) -> dict:
    """Estadísticas de `b` frente a `a` (ISO-fecha → mm) sobre los días comunes."""
    days = sorted(set(a) & set(b))
    if not days:
        return {"days": 0}
    x = np.array([a[d] for d in days])
    y = np.array([b[d] for d in days])
    diff = y - x
    pear = _pearson(x, y)
    spear = _pearson(_ranks(x), _ranks(y))
    p5a, p5b = _block_sums(a, b, pentad_key)
    mma, mmb = _block_sums(a, b, lambda d: (d.year, d.month))
    hv = (x >= HEAVY_MM) | (y >= HEAVY_MM)
    by_year = {}
    for yr in sorted({d[:4] for d in days}):
        idx = np.array([d[:4] == yr for d in days])
        by_year[yr] = {
            "days": int(idx.sum()),
            "total_a_mm": round(float(x[idx].sum()), 1),
            "total_b_mm": round(float(y[idx].sum()), 1),
            "wet_days_a": int((x[idx] >= WET_MM).sum()),
            "wet_days_b": int((y[idx] >= WET_MM).sum()),
        }
    return {
        "days": len(days),
        "from": days[0],
        "to": days[-1],
        "total_a_mm": round(float(x.sum()), 1),
        "total_b_mm": round(float(y.sum()), 1),
        "ratio_total_b_over_a": round(float(y.sum() / x.sum()), 4) if x.sum() else None,
        "mean_diff_mm_day": round(float(diff.mean()), 3),
        "mae_mm_day": round(float(np.abs(diff).mean()), 3),
        "rmse_mm_day": round(float(math.sqrt((diff**2).mean())), 3),
        "pearson_daily": None if pear is None else round(pear, 3),
        "spearman_daily": None if spear is None else round(spear, 3),
        "pentads_complete": len(p5a),
        "pearson_pentad": None if len(p5a) < 3 else round(_pearson(p5a, p5b) or float("nan"), 4),
        "max_abs_pentad_diff_mm": None if not len(p5a) else round(float(np.abs(p5b - p5a).max()), 2),
        "mean_abs_pentad_diff_mm": None if not len(p5a) else round(float(np.abs(p5b - p5a).mean()), 3),
        "months_complete": len(mma),
        "pearson_month": None if len(mma) < 3 else round(_pearson(mma, mmb) or float("nan"), 4),
        "wet_days_a": int((x >= WET_MM).sum()),
        "wet_days_b": int((y >= WET_MM).sum()),
        "wet_day_agreement_pct": round(float(((x >= WET_MM) == (y >= WET_MM)).mean() * 100), 1),
        "heavy_days_a": int((x >= HEAVY_MM).sum()),
        "heavy_days_b": int((y >= HEAVY_MM).sum()),
        "heavy_days_in_both": int(((x >= HEAVY_MM) & (y >= HEAVY_MM)).sum()),
        "heavy_days_either": int(hv.sum()),
        "max_daily_a_mm": round(float(x.max()), 1),
        "max_daily_b_mm": round(float(y.max()), 1),
        "by_year": by_year,
    }


def fetch_series(
    ds: dict,
    area: dict,
    days: list[date],
    reader_factory: Callable | None = None,
    sleep: Callable[[float], None] = time.sleep,
) -> dict[str, float]:
    """Media areal por día de una variante; días fallidos o sin celdas válidas se omiten (no se interpola)."""
    x0, y0, res = chirps.grid_params()
    windows = {area["id"]: chirps.cell_window(area["bbox"], x0, y0, res)}
    reader = (reader_factory or chirps.make_reader)(ds, windows)
    workers = max(1, int(ds.get("workers", 1)))
    out: dict[str, float] = {}

    def one(d: date):
        try:
            return d, reader(d)[area["id"]]
        except Exception:  # red/HTTP/GDAL: el día queda fuera de la comparación
            return d, None

    with ThreadPoolExecutor(max_workers=workers) as pool:
        for i in range(0, len(days), workers):
            if i:
                sleep(ds.get("pause_seconds", 0.4))
            for d, cells in pool.map(one, days[i : i + workers]):
                m = None if cells is None else chirps.areal_mean(cells, ds["nodata"])
                if m is not None:
                    out[d.isoformat()] = m[0]
    return out


def _published(paths: Paths, area_id: str, product: str) -> dict[str, float]:
    suffix = ".prelim" if product == "prelim" else ""
    doc = read_json(paths.published / "rain" / f"{area_id}{suffix}.json") or {}
    return {o["date"]: o["value"] for o in doc.get("observations", [])}


def run_sensitivity(paths: Paths, area_id: str | None = None, reader_factory: Callable | None = None) -> dict:
    """rnl (publicada) vs sat final (fuente); prelim/sat vs final/sat donde el preliminar sigue publicado."""
    cfg = ingest.load_config()
    area = next(a for a in cfg["areas"] if area_id in (None, a["id"]))
    rnl = _published(paths, area["id"], "final")
    if not rnl:
        raise SystemExit("no hay serie rnl publicada: corré `ingest chirps` primero")
    days = [date.fromisoformat(d) for d in sorted(rnl)]
    sat_cfg = variant_cfg(cfg["dataset"], "sat")
    sat = fetch_series(sat_cfg, area, days, reader_factory)
    result = {
        "area_id": area["id"],
        "rnl_source": "serie publicada (data/published/v1/rain)",
        "sat_source": sat_cfg["base_url"],
        "rnl_days_published": len(rnl),
        "sat_days_read": len(sat),
        "rnl_vs_sat": compare(rnl, sat),
    }
    pre_cfg = variant_cfg(cfg["dataset"], "sat", product="prelim")
    pre = fetch_series(pre_cfg, area, [d for d in days if d >= date(2025, 1, 1)], reader_factory)
    result["prelim_sat_days_read"] = len(pre)
    result["final_sat_vs_prelim_sat"] = compare(sat, pre)
    result["final_rnl_vs_prelim_sat"] = compare(rnl, pre)
    return result
