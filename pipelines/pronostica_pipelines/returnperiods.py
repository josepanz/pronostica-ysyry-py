"""Períodos de retorno del nivel del río Paraguay en Asunción (S25).

Dos fuentes que se muestran lado a lado y NUNCA se mezclan:

* **BID**: la tabla de la Nota Técnica IDB-TN-02494 (curada a mano en `curated/return_periods_bid.yml`, con página,
  tabla y cita). No se recalcula nada.
* **Propio**: análisis de frecuencia de los máximos anuales publicados por este proyecto (ANNP 1980-2025 y serie
  reconstruida 1910-2025), con GEV y Gumbel por máxima verosimilitud e intervalos de confianza por bootstrap
  paramétrico (semilla fija, reproducible).

Un máximo anual es el mayor nivel diario del año calendario. Un año cuenta solo si hay lectura en el 90 % de sus
días (la reconstrucción tiene huecos). El año en curso nunca entra al ajuste (está incompleto).
"""

from __future__ import annotations

import math
from datetime import UTC, datetime

import numpy as np
import yaml
from scipy import stats

from .io import read_json, write_validated
from .paths import CURATED_DIR, Paths

STATION_ID = "dmh-2000086218"
RETURN_PERIODS = [2, 5, 10, 25, 50, 100, 500]
MIN_COVERAGE = 0.90
N_BOOT = 1000
SEED = 20261223
CI_LEVEL = 0.95
LAST_FULL_YEAR = 2025  # 2026 está en curso (la crecida actual no terminó): no entra al ajuste


def annual_maxima_from_daily(rows: list, last_year: int = LAST_FULL_YEAR, min_coverage: float = MIN_COVERAGE) -> dict[int, float]:
    """Máximos anuales de filas `[fecha, valor, ...]`; descarta años con menos cobertura que `min_coverage`."""
    by_year: dict[int, list[float]] = {}
    for row in rows:
        v = row[1]
        if v is None or not math.isfinite(v):
            continue
        by_year.setdefault(int(row[0][:4]), []).append(float(v))
    out = {}
    for y, vs in by_year.items():
        days = 366 if (y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)) else 365
        if y <= last_year and len(vs) >= min_coverage * days:
            out[y] = round(max(vs), 3)
    return dict(sorted(out.items()))


def _gev_level(params: tuple[float, float, float], t: float) -> float:
    c, loc, scale = params
    return float(stats.genextreme.ppf(1 - 1 / t, c, loc=loc, scale=scale))


def _gum_level(params: tuple[float, float], t: float) -> float:
    loc, scale = params
    return float(stats.gumbel_r.ppf(1 - 1 / t, loc=loc, scale=scale))


def fit(maxima: np.ndarray, dist: str) -> dict | None:
    """Ajuste por máxima verosimilitud. `gev`: (c, loc, scale) de scipy (xi = -c). `gumbel`: (loc, scale)."""
    try:
        if dist == "gev":
            p = stats.genextreme.fit(maxima)
            ll = float(np.sum(stats.genextreme.logpdf(maxima, *p)))
            k = 3
        else:
            p = stats.gumbel_r.fit(maxima)
            ll = float(np.sum(stats.gumbel_r.logpdf(maxima, *p)))
            k = 2
    except Exception:  # noqa: BLE001 - un ajuste que no converge se descarta, no se inventa
        return None
    if not all(math.isfinite(x) for x in p) or not math.isfinite(ll) or p[-1] <= 0:
        return None
    n = len(maxima)
    return {"params": tuple(float(x) for x in p), "loglik": ll, "aic": 2 * k - 2 * ll, "aicc": 2 * k - 2 * ll + 2 * k * (k + 1) / max(n - k - 1, 1)}


def levels(params: tuple[float, ...], dist: str, periods: list[int]) -> list[float]:
    f = _gev_level if dist == "gev" else _gum_level
    return [f(params, t) for t in periods]  # type: ignore[arg-type]


def bootstrap_levels(params: tuple[float, ...], dist: str, n: int, periods: list[int], seed: int = SEED, n_boot: int = N_BOOT) -> tuple[np.ndarray, int]:
    """Bootstrap PARAMÉTRICO: simula `n_boot` muestras del modelo ajustado, reajusta y recalcula los niveles."""
    rng = np.random.default_rng(seed)
    out = []
    for _ in range(n_boot):
        s = stats.genextreme.rvs(*params, size=n, random_state=rng) if dist == "gev" else stats.gumbel_r.rvs(*params, size=n, random_state=rng)
        f = fit(s, dist)
        if f is None:
            continue
        lv = levels(f["params"], dist, periods)
        if all(math.isfinite(x) and abs(x) < 100 for x in lv):  # descarta ajustes degenerados (cola absurda)
            out.append(lv)
    return np.array(out), n_boot - len(out)


def analyze(maxima: dict[int, float], dist: str, periods: list[int] = RETURN_PERIODS, n_boot: int = N_BOOT) -> dict | None:
    arr = np.array(list(maxima.values()), dtype=float)
    f = fit(arr, dist)
    if f is None:
        return None
    est = levels(f["params"], dist, periods)
    boot, dropped = bootstrap_levels(f["params"], dist, len(arr), periods, n_boot=n_boot)
    lo = (1 - CI_LEVEL) / 2 * 100
    hi = 100 - lo
    ci = [(float(np.percentile(boot[:, i], lo)), float(np.percentile(boot[:, i], hi))) for i in range(len(periods))] if len(boot) >= 50 else [(None, None)] * len(periods)
    if dist == "gev":
        params = {"shape_xi": -f["params"][0], "location_m": f["params"][1], "scale_m": f["params"][2]}
    else:
        params = {"shape_xi": None, "location_m": f["params"][0], "scale_m": f["params"][1]}
    return {
        "distribution": dist, "params": params, "loglik": round(f["loglik"], 3), "aic": round(f["aic"], 3), "aicc": round(f["aicc"], 3),
        "bootstrap": {"kind": "paramétrico", "n_requested": n_boot, "n_failed": dropped, "seed": SEED, "level": CI_LEVEL},
        "levels": [
            {"return_period_years": t, "level_m": round(e, 2), "ci_low_m": None if c[0] is None else round(c[0], 2), "ci_high_m": None if c[1] is None else round(c[1], 2)}
            for t, e, c in zip(periods, est, ci, strict=True)
        ],
    }  # fmt: skip


def empirical_points(maxima: dict[int, float]) -> list[dict]:
    """Posiciones de graficado de Weibull: T = (n+1)/rango (rango 1 = el mayor)."""
    n = len(maxima)
    ordered = sorted(maxima.items(), key=lambda kv: -kv[1])
    return [{"year": y, "max_m": round(v, 2), "return_period_years": round((n + 1) / (i + 1), 2)} for i, (y, v) in enumerate(ordered)]


def load_bid() -> dict:
    return yaml.safe_load((CURATED_DIR / "return_periods_bid.yml").read_text("utf-8"))


def build_bid(raw: dict) -> dict:
    zero = float(raw["zero_msnm"])
    return {
        "source": raw["source"],
        "method": raw["method"],
        "series": raw["series"],
        "zero_msnm": zero,
        "levels": [
            {"return_period_years": int(r["return_period_years"]), "level_msnm": float(r["level_msnm"]), "level_m": round(float(r["level_msnm"]) - zero, 2)}
            for r in raw["levels"]
        ],
        "notes": raw["notes"],
    }


LIMITATIONS = [
    "Es un análisis estadístico de máximos anuales del pasado: supone que el clima y el cauce no cambian (estacionariedad). Con El Niño, el cambio climático o cambios en el cauce, el pasado puede subestimar el futuro.",
    "«1 en 100 años» NO significa «una vez cada 100 años»: es una probabilidad de 1 % de que ese nivel se alcance o supere en un año cualquiera; puede ocurrir dos años seguidos.",
    "Las colas (100 y 500 años) extrapolan mucho más allá de los datos: con 46 a 116 años de registro los intervalos son anchos. Tomalos como orden de magnitud.",
    "La muestra ANNP 1980-2025 es una transcripción manual de un gráfico (sin segundo lector); los máximos anteriores a 1980 son de la serie RECONSTRUIDA (Puerto Pilcomayo + offset), no lecturas de Asunción.",
    "La serie reconstruida y la ANNP no son independientes: el offset de la reconstrucción se fijó con los extremos anuales ANNP 1980-2019.",
    "Los años con menos del 90 % de días con dato quedan fuera; el año en curso (2026) no entra al ajuste porque la crecida actual no terminó.",
    "Los máximos son de lectura DIARIA de la escala (no instantáneos) y por año calendario: una crecida que cruza el 31 de diciembre se parte en dos años.",
    "No es un pronóstico: no dice si el río va a subir o bajar.",
]


def build_return_periods(paths: Paths, now: datetime | None = None, n_boot: int = N_BOOT) -> dict:
    now = now or datetime.now(UTC)
    annp = read_json(paths.published / "annual-extremes" / f"{STATION_ID}.json")
    recon = read_json(paths.published / "outlook" / f"{STATION_ID}.reconstructed.json")
    if not annp or not recon:
        raise FileNotFoundError("faltan annual-extremes o la serie reconstruida de Asunción")
    samples = {
        "annp-1980-2025": (
            "ANNP, máximos anuales 1980-2025 (transcripción de gráfico)",
            {y["year"]: float(y["max"]) for y in annp["years"] if y["partial_until"] is None and y["year"] <= LAST_FULL_YEAR},
            "annp",
        ),
        "reconstruida-1910-2025": (
            "Serie reconstruida 1910-2025 (DMH donde existe; antes, Puerto Pilcomayo + offset)",
            annual_maxima_from_daily(recon["observations"]),
            "reconstruida",
        ),
    }
    analyses = []
    for sid, (label, maxima, kind) in samples.items():
        for dist in ("gev", "gumbel"):
            a = analyze(maxima, dist, n_boot=n_boot)
            if a is None:
                continue
            years = list(maxima)
            analyses.append({
                "id": f"{sid}-{dist}", "sample_id": sid, "sample_label": label, "sample_kind": kind, "n_years": len(maxima),
                "first_year": years[0], "last_year": years[-1], **a,
                "annual_maxima": empirical_points(maxima),
            })  # fmt: skip
    if not analyses:
        raise RuntimeError("ningún ajuste convergió")
    # Regla fija (no elegida a posteriori): muestra más larga, y dentro de ella la distribución con menor AICc.
    longest = max(a["n_years"] for a in analyses)
    cands = [a for a in analyses if a["n_years"] == longest]
    headline = min(cands, key=lambda a: a["aicc"])
    bid = build_bid(load_bid())
    bid_by_t = {r["return_period_years"]: r["level_m"] for r in bid["levels"]}
    comparison = [
        {
            "return_period_years": r["return_period_years"], "bid_level_m": bid_by_t.get(r["return_period_years"]), "own_level_m": r["level_m"],
            "difference_m": None if bid_by_t.get(r["return_period_years"]) is None else round(r["level_m"] - bid_by_t[r["return_period_years"]], 2),
            "bid_inside_own_ci": None if bid_by_t.get(r["return_period_years"]) is None or r["ci_low_m"] is None else bool(r["ci_low_m"] <= bid_by_t[r["return_period_years"]] <= r["ci_high_m"]),
        }
        for r in headline["levels"]
    ]  # fmt: skip
    return {
        "station_id": STATION_ID, "unit": "m", "generated_at": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "return_periods_years": RETURN_PERIODS, "headline_id": headline["id"],
        "headline_rule": "Muestra más larga publicada; dentro de ella, la distribución con menor AICc.",
        "bid": bid, "own": analyses, "comparison_headline_vs_bid": comparison,
        "limitations": LIMITATIONS,
        "attribution": "BID (IDB-TN-02494, 2023); ANNP (extremos anuales, transcripción manual); DMH e INA (serie reconstruida, ver outlook/).",
    }  # fmt: skip


def write_return_periods(paths: Paths, now: datetime | None = None, n_boot: int = N_BOOT) -> dict:
    doc = build_return_periods(paths, now, n_boot)
    write_validated(paths.published / "return-periods" / f"{STATION_ID}.json", "return-periods", doc)
    return doc
