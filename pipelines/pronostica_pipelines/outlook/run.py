"""`forecast outlook`: reconstruye la serie, hace el backtest, reentrena con TODOS los datos de hoy y publica la
perspectiva hasta el 31-03-2027, más el historial de corridas verificado contra lo observado."""

from __future__ import annotations

import math
import os  # noqa: E402
from datetime import UTC, date, datetime, timedelta

import numpy as np
import yaml

from .. import __version__
from ..io import iso, read_json, write_validated
from ..paths import CURATED_DIR, Paths
from . import backtest as bt
from .data import build_data
from .models import (
    CANDIDATES,
    CHALLENGERS,
    GRID_H,
    MODEL_LABELS,
    MODELS,
    SEASON_MONTHS,
    Data,
    analog_detail,
    features,
    predict_models,
)  # fmt: skip
from .reconstruct import STATION_ID, Reconstruction, build
from .stations import (  # noqa: F401
    EPOCH_SPLIT,
    MIN_R,
    OTHER_STATIONS,
    PROXY_LABELS,
    REGULATED_NOTE,
    STATIONS,
    StationSpec,
    reconstruct_station,
)

MIN_END = date.fromisoformat(os.environ.get("OUTLOOK_MIN_END", "2027-03-31"))  # horizonte MÍNIMO (piso, no tope)
MAX_HORIZON = int(os.environ.get("OUTLOOK_MAX_DAYS", "200"))  # alcance del ensamble GloFAS (≈ julio 2027)
LONG_RANGE_FROM_DAYS = 110  # más allá de esto la evaluación tiene menos orígenes independientes: más incierto
PARANA_MAX_HORIZON = 45  # días: río regulado; más allá la banda pierde demasiada cobertura en las pruebas recientes
SHORT_KEY_OFFSETS = (7, 14, 30, 45)  # fechas clave cuando no entra ningún fin de mes (o en el Paraná)
UNRELIABLE_REASON = (
    "El rango de incertidumbre no fue confiable en las pruebas con años recientes: a 7 días ya incluyó lo que pasó "
    "menos del 70 % de las veces."
)
KEY_DATES = (date(2027, 1, 31), date(2027, 2, 28), date(2027, 3, 31), date(2027, 4, 30), date(2027, 5, 31), date(2027, 6, 30))
ANALOG_KEYS = 3
PUBLISH_FROM = date(2020, 1, 1)  # filas publicadas de las reconstrucciones que no son la de Asunción
MAX_AGE_DAYS = 3
HISTORY_H = tuple(range(7, 206, 7))
REPORT_H = (7, 14, 30, 60, 90, 100, 130, 150, 175, 200)
DISCLAIMER = (
    "Experimental, no oficial, solo de referencia, puede fallar. El modelo se reentrena cada día con los datos "
    "nuevos y va mejorando. Estimación informativa, no constituye una alerta oficial ni sustituye indicaciones "
    "de las autoridades."
)
LIMITATIONS_ASU = [
    "No hay habilidad de pronóstico de lluvia a 3 meses: lo que aporta el modelo es el estado actual del río y de la cuenca (nivel, tendencia, caudal modelado) y cómo evolucionaron años parecidos; no sabe cuánto va a llover.",
    "El historial (1910–2020) es una reconstrucción a partir de Puerto Pilcomayo (INA) con un offset que cambió ≈ 0,18 m entre épocas; los niveles de años distintos no son exactamente comparables.",
    "Las bandas p10–p90 se calibran con pruebas hasta 2017 y se verifican con 2018 en adelante; publicamos hasta el último plazo donde acertaron al menos el 70 % de las veces (se busca 80 %) y marcamos «menos confiable» los tramos intermedios que no llegan. Si el régimen cambia (cauce, cero de escala, clima), pueden quedar cortas.",
    "El nivel actual está en el borde superior de lo visto en el entrenamiento reciente: los modelos lineales pueden subestimar o sobrestimar en extremos nunca vistos.",
    "No es profundidad de agua en ningún barrio ni una alerta oficial.",
]
LIMITATIONS = LIMITATIONS_ASU
SOURCES = [
    "Serie reconstruida de Asunción (DMH + Puerto Pilcomayo INA + prensa verificada)",
    "Niveles aguas arriba: ANA Brasil (Ladário, Porto Murtinho)", "Caudal modelado GloFAS v4 (Open-Meteo)",
]


NO_REFERENCE_REASON = (
    "En las pruebas con años pasados ningún modelo le gana a la referencia simple (climatología o persistencia) "
    "en los plazos con un rango confiable."
)
FALLBACK_REASON = (
    "Hoy faltan datos que necesita el método elegido, y el método de reemplazo no fue confiable en las pruebas con años recientes."
)


def _limitations(spec: StationSpec, rec: Reconstruction) -> list[str]:
    if spec.id == STATION_ID:
        return LIMITATIONS_ASU
    m = rec.meta["method"]
    first_year = rec.meta["period"]["start"][:4]
    if spec.river == "parana":
        return [
            REGULATED_NOTE,
            "No sabe cuánto va a llover ni cuánta agua van a largar las represas: usa el nivel y la tendencia actuales del río y cómo evolucionaron años parecidos.",
            f"El historial ({first_year}–2020) es una reconstrucción por regresión lineal sobre {PROXY_LABELS.get(m['proxy_station'], m['proxy_station'])} (rezago {m['lag_days']:+d} días, r = {m['overlap_pearson_r']}) ajustada con ≈ 5 años de lecturas DMH; antes de 2021 se suma ±{m['epoch_extra_sigma_m']} m de incertidumbre.",  # noqa: E501
            "La historia usada es corta (desde 1995): crecidas o estiajes nunca vistos en ese período pueden quedar fuera de la banda.",
            LIMITATIONS_ASU[4],
        ]
    return [
        LIMITATIONS_ASU[0],
        f"El historial ({first_year}–2020) es una reconstrucción por regresión lineal sobre {PROXY_LABELS.get(m['proxy_station'], m['proxy_station'])} (rezago {m['lag_days']:+d} días, r = {m['overlap_pearson_r']}) ajustada con ≈ 5 años de lecturas DMH; antes de 2021 se suma ±{m['epoch_extra_sigma_m']} m de incertidumbre de cambio de época. Los niveles de años distintos no son exactamente comparables.",  # noqa: E501
        LIMITATIONS_ASU[2],
        "La regresión extrapola fuera del rango visto en 2021–2026: las crecidas o estiajes extremos históricos pueden estar peor reconstruidos que su σ.",
        LIMITATIONS_ASU[4],
    ]


def _sources(spec: StationSpec, rec: Reconstruction) -> list[str]:
    if spec.id == STATION_ID:
        return SOURCES
    m = rec.meta["method"]
    if spec.river == "parana":
        return [f"Serie reconstruida de {spec.name} (DMH 2021+ y {PROXY_LABELS.get(m['proxy_station'], m['proxy_station'])} por regresión)"]
    return [
        f"Serie reconstruida de {spec.name} (DMH 2021+ y {PROXY_LABELS.get(m['proxy_station'], m['proxy_station'])} por regresión)",
        "Niveles aguas arriba: ANA Brasil (Ladário, Porto Murtinho)", f"Caudal modelado GloFAS v4 (Open-Meteo), punto {spec.glofas}",
    ]


def _r(x, nd=3):
    return None if x is None or not math.isfinite(x) else round(float(x), nd)


def _metrics_rows(summary: dict, grid_h: tuple[int, ...]) -> list[dict]:
    rows = []
    for (sname, pname, h), models in sorted(summary.items()):
        if sname not in ("nov_ene", "dic") or h not in grid_h:
            continue
        for m, v in models.items():
            rows.append({
                "subset": sname, "period": pname, "horizon_days": h, "model": m, "n": v["n"], "mae_m": _r(v["mae"]),
                "pinball_m": _r(v["pinball"]), "coverage": _r(v["coverage"]), "width_m": _r(v["width"]),
                "pinball_cal_m": _r(v["pinball_cal"]), "coverage_cal": _r(v["coverage_cal"]), "width_cal_m": _r(v["width_cal"]),
            })  # fmt: skip
    return rows


def _glofas_oracle(d: Data, horizons=(30, 60, 90)) -> list[dict]:
    """¿Aporta el cambio FUTURO de caudal GloFAS (reanálisis, 'bola de cristal') al nivel de Asunción? Validación cruzada por años."""
    from sklearn.linear_model import Ridge
    from sklearn.preprocessing import StandardScaler

    from .models import FEATS, features, target_change

    if d.lq is None or not np.isfinite(d.lq).any():
        return []
    year, month = d.year(), d.month()
    out = []
    for h in horizons:
        o = np.arange(100, d.n - h)
        o = o[np.isin(month[o], SEASON_MONTHS) & (year[o] >= 1998) & (year[o] <= 2024) & (o % 2 == 0)]
        y = target_change(d, o, h)
        f = features(d, o)
        X0 = np.column_stack([f[k] for k in FEATS["loc"]])
        gh = d.lq[o + h] - d.lq[o]
        X1 = np.column_stack([X0, gh])
        ok = np.isfinite(X1).all(axis=1) & np.isfinite(y)
        if ok.sum() < 300:
            continue
        err = {"sin": [], "con": []}
        for yy in np.unique(year[o][ok]):
            te = ok & (year[o] == yy)
            tr = ok & (np.abs(year[o] - yy) > 1)
            for nm, X in (("sin", X0), ("con", X1)):
                sc = StandardScaler().fit(X[tr])
                p = Ridge(alpha=10).fit(sc.transform(X[tr]), y[tr]).predict(sc.transform(X[te]))
                err[nm] += list(np.abs(y[te] - p))
        out.append({"horizon_days": h, "n": int(ok.sum()), "mae_without_m": _r(np.mean(err["sin"])), "mae_with_future_glofas_m": _r(np.mean(err["con"]))})
    return out


def _glofas_signal(paths: Paths, origin: date, point: str | None = "asuncion") -> dict | None:
    if point is None:
        return None
    doc = read_json(paths.published / "glofas" / f"{point}.forecast.json")
    if not doc:
        return None
    rows = doc["rows"]
    cols = doc["columns"]
    ip50, ip10, ip90 = cols.index("p50"), cols.index("p10"), cols.index("p90")
    base = next((r for r in rows if r[0] >= origin.isoformat()), None)
    if not base or not base[ip50]:
        return None
    pts = []
    for dt in (*KEY_DATES,):
        r = next((x for x in rows if x[0] == dt.isoformat()), None)
        if r and r[ip50]:
            pts.append({"date": dt.isoformat(), "ratio_p10": _r(r[ip10] / base[ip50]), "ratio_p50": _r(r[ip50] / base[ip50]), "ratio_p90": _r(r[ip90] / base[ip50])})
    return {
        "reference_date": base[0], "reference_discharge_m3s": _r(base[ip50], 1), "fetched_at": doc["fetched_at"], "points": pts,
        "note": "Cambio relativo del caudal GloFAS (ensamble de 50 miembros) respecto de hoy. NO entra en las bandas: con el cambio futuro del reanálisis como 'bola de cristal' no mejora el nivel de Asunción (ver `glofas_oracle` en la evaluación) y no hay archivo de pronósticos pasados para validarlo. El caudal de HOY sí es un rasgo del modelo `ridge_glofas`.",  # noqa: E501
    }  # fmt: skip


def _official_projections(origin: date) -> list[dict]:
    out = []
    presets = yaml.safe_load((CURATED_DIR / "level_presets.yml").read_text("utf-8"))["presets"]
    for p in presets:
        if p.get("kind") == "projection" and p.get("target_date"):
            td = date.fromisoformat(p["target_date"])
            if td >= origin:
                out.append({"date": p["target_date"], "level_m": p["level_m"], "label": p["label"], "issued_on": p.get("issued_on"), "source": p["source"], "source_url": p.get("source_url")})
    return out


def _interp_path(hs: list[int], qs: np.ndarray, hmax: int) -> np.ndarray:
    full = np.arange(0, hmax + 1)
    out = np.column_stack([np.interp(full, hs, qs[:, k]) for k in range(3)])
    k = 15  # suaviza los empalmes entre modelos de distintos horizontes (media móvil centrada, extremos replicados)
    pad = np.pad(out, ((k // 2, k // 2), (0, 0)), mode="edge")
    sm = np.column_stack([np.convolve(pad[:, j], np.ones(k) / k, mode="valid") for j in range(3)])
    sm[0] = out[0]
    return np.sort(sm, axis=1)


def load_history(paths: Paths, station_id: str = STATION_ID) -> dict:
    return read_json(paths.published / "outlook" / f"{station_id}.history.json") or {"runs": []}


def verify(runs: list[dict], rec: Reconstruction) -> dict:
    """Compara cada pronóstico archivado con lo OBSERVADO por la DMH (calidad `d`) cuando llega el día objetivo."""
    by_h: dict[int, list[tuple[float, bool, float]]] = {}
    for run in runs:
        o = date.fromisoformat(run["origin_date"])
        for h, q10, q50, q90 in run["points"]:
            t = o + timedelta(days=h)
            i = (t - rec.first).days
            if 0 <= i < len(rec.value) and str(rec.qual[i]) == "d" and math.isfinite(rec.value[i]):
                y = float(rec.value[i])
                by_h.setdefault(h, []).append((y - q50, q10 <= y <= q90, y))
    rows = []
    for h in sorted(by_h):
        e = np.array([a for a, _, _ in by_h[h]])
        rows.append({"horizon_days": h, "n": len(e), "mae_m": _r(np.mean(np.abs(e))), "bias_m": _r(np.mean(e)), "coverage": _r(np.mean([c for _, c, _ in by_h[h]]))})
    return {"by_horizon": rows, "verified_points": int(sum(len(v) for v in by_h.values()))}


def confidence_ranges(origin: date, days: dict[int, float]) -> list[dict]:
    """Agrupa los días poco confiables en tramos {from, to, coverage}; se separan si cambia el «X de cada 10»."""
    out: list[dict] = []
    last_h = None
    for h, cov in sorted(days.items()):
        iso_day = (origin + timedelta(days=h)).isoformat()
        cur = out[-1] if out else None
        if cur and last_h == h - 1 and int(cur["coverage"] * 10) == int(cov * 10):
            cur["to"] = iso_day
            cur["coverage"] = min(cur["coverage"], _r(cov, 3))
        else:
            out.append({"from": iso_day, "to": iso_day, "coverage": _r(cov, 3), "low_confidence": True})
        last_h = h
    return out


def run_outlook(paths: Paths, now: datetime | None = None, grid_h: tuple[int, ...] = GRID_H) -> dict:
    """Perspectiva de Asunción (estación de referencia; reconstrucción con extremos ANNP y prensa)."""
    return run_station(paths, now, grid_h, STATIONS[STATION_ID])


def run_station(paths: Paths, now: datetime | None, grid_h: tuple[int, ...], spec: StationSpec) -> dict:
    now = now or datetime.now(UTC)
    out_dir = paths.published / "outlook"
    sid = spec.id
    rec = build(paths, now) if sid == STATION_ID else reconstruct_station(paths, spec, now)
    if rec is None:
        return {"status": "skipped", "station_id": sid, "reason": "sin series de entrada (DMH/proxy)"}
    # Asunción se publica entera (es proxy candidato de otras estaciones); las demás, solo desde PUBLISH_FROM.
    art = rec.to_artifact(now, since=None if sid == STATION_ID else PUBLISH_FROM)
    write_validated(out_dir / f"{sid}.reconstructed.json", "reconstructed-series", art, compact=True)
    limitations, sources = _limitations(spec, rec), _sources(spec, rec)
    m_rec = rec.meta["method"]
    reconstruction = {
        "proxy_station": m_rec["proxy_station"], "proxy_label": PROXY_LABELS.get(m_rec["proxy_station"], m_rec["proxy_station"]),
        "lag_days": m_rec["lag_days"], "pearson_r": m_rec["overlap_pearson_r"], "sigma_new_m": m_rec["sigma_new_m"],
        "sigma_old_m": m_rec["sigma_old_m"], "history_from": rec.meta["period"]["start"],
    }  # fmt: skip
    d = build_data(paths, rec, spec.glofas, upstream=spec.river == "paraguay")
    fin = np.nonzero(np.isfinite(d.x))[0]
    origin = int(fin[-1])
    origin_date = d.first + timedelta(days=origin)
    month = origin_date.month
    age = (now.date() - origin_date).days

    # ---- backtest y selección ----
    res = bt.run_backtest(d, grid_h, models=tuple(m for m in MODELS if m not in CHALLENGERS))
    # los retadores solo se comparan desde 2010 (selección y confirmación): no hace falta recorrer 1945–2009
    res.update(bt.run_backtest(d, grid_h, first_test_year=bt.PERIODS["seleccion"][0], models=CHALLENGERS))
    summary = bt.summarize(res, d, grid_h)
    sel = bt.challenge(res, d, summary, bt.select(summary, grid_h))
    margins = {k: bt.holdout_margin(v, d) for k, v in res.items()}  # sin mirar `confirmacion`
    evaluation = {
        "station_id": sid, "generated_at": iso(now), "model_version": __version__,
        "protocol": {
            "origins": "octubre–marzo, cada 3 días", "horizons_days": list(grid_h), "block_years": bt.BLOCK_YEARS,
            "first_test_year": bt.FIRST_TEST_YEAR, "season_months": list(SEASON_MONTHS), "periods": {k: list(v) for k, v in bt.PERIODS.items()},
            "metrics": "mae_m = error absoluto medio de la mediana; pinball_m = pérdida pinball media sobre p10/p50/p90 (≈ CRPS aproximado); coverage = fracción de observaciones dentro de p10–p90 (objetivo 0,80); *_cal = con el margen de calibración CQR.",  # noqa: E501
            "selection_rule": "Por horizonte: la mejor línea base, salvo que un candidato la supere ≥ 2 % en `seleccion` (2010–2017) y no la empeore en `confirmacion` (2018–2026), con orígenes de nov–ene comunes a todos los modelos. Después, un retador con vecinas (`ridge_up_dmh`, `ridge_up_pn`) reemplaza lo elegido solo si lo supera ≥ 2 % en ambos periodos sin perder cobertura.",  # noqa: E501
            "calibration": "Margen CQR por (modelo, horizonte): cuantil 80 % de max(p10 − y, y − p90) en orígenes nov–ene 2010–2017 (si no alcanzan, 1990–2017). La banda publicada usa ese mismo margen: `confirmacion` (2018+) nunca calibra.",  # noqa: E501
            "publication_rule": f"Retenida si el primer plazo tiene cobertura p10–p90 < {round(bt.MIN_COVERAGE * 100)} % en `confirmacion` o si ningún plazo es a la vez confiable y mejor que la línea base. Si no, se publica hasta el último plazo que cumple ambas cosas; los tramos intermedios con cobertura menor van en `low_confidence_ranges`.",  # noqa: E501
        },
        "models": {m: MODEL_LABELS[m] for m in MODELS},
        "selected": [{"horizon_days": h, **v} for h, v in sorted(sel.items())],
        "metrics": _metrics_rows(summary, grid_h),
        "margins": [{"model": m, "horizon_days": h, "margin_m": _r(v)} for (m, h), v in sorted(margins.items()) if v is not None],
        "glofas_oracle": _glofas_oracle(d),
        "limitations": limitations,
    }  # fmt: skip
    write_validated(out_dir / f"{sid}.evaluation.json", "outlook-evaluation", evaluation)

    # ---- pronóstico de hoy (reentrenado con todos los datos) ----
    hist = load_history(paths, sid)
    dmh_days = int((rec.qual == "d").sum())
    n_days = int(np.isfinite(rec.value).sum())
    base = {
        "station_id": sid, "generated_at": iso(now), "model_version": __version__, "minimum_end": MIN_END.isoformat(), "long_range_from_days": LONG_RANGE_FROM_DAYS,
        "disclaimer": DISCLAIMER, "limitations": limitations, "sources": sources, "station_name": spec.name, "reconstruction": reconstruction, "unit": "m",
        "training": {"days_with_data": n_days, "days_dmh_observed": dmh_days, "period_start": rec.meta["period"]["start"], "period_end": rec.meta["period"]["end"], "runs_to_date": len(hist["runs"]) + 1},  # noqa: E501
    }  # fmt: skip
    reasons = []
    parana = spec.river == "parana"
    if m_rec["overlap_pearson_r"] < MIN_R:
        reasons.append(f"La reconstrucción histórica es demasiado pobre (r = {m_rec['overlap_pearson_r']} < {MIN_R}).")
    if month not in SEASON_MONTHS:
        reasons.append("El origen está fuera de la temporada evaluada (octubre–marzo): no hay backtest que respalde la perspectiva.")
    if age > MAX_AGE_DAYS:
        reasons.append(f"La última observación tiene {age} días de antigüedad (máximo {MAX_AGE_DAYS}).")
    if not sel:
        reasons.append("El backtest no produjo horizontes evaluables (historia reconstruida demasiado corta o sin datos suficientes).")
    train_all = np.arange(100, d.n)
    train_all = train_all[(train_all % 2 == 0) & np.isfinite(d.x[train_all])]
    # ¿el estado de hoy está fuera de lo visto en esta época? (nivel o tendencia de 30 días > p99 de la ventana estacional)
    doy_all = d.doy()
    wo = np.arange(100, origin - 120)
    wo = wo[(np.minimum(np.abs(doy_all[wo] - doy_all[origin]), 365 - np.abs(doy_all[wo] - doy_all[origin])) <= 45) & np.isfinite(d.x[wo])]
    f_now = features(d, np.array([origin]))
    f_win = features(d, wo)
    out_range = []
    for k, label in (("lvl", "el nivel"), ("d30", "la subida de los últimos 30 días")):
        v = f_win[k][np.isfinite(f_win[k])]
        if np.isfinite(f_now[k][0]) and f_now[k][0] > np.percentile(v, 99):
            out_range.append(f"{label} de hoy ({_r(f_now[k][0], 2)} m) supera el percentil 99 de esta época del año en {rec.meta["period"]["start"][:4]}–{origin_date.year - 1} ({_r(np.percentile(v, 99), 2)} m)")  # noqa: E501
    extrapolation = bool(out_range)
    cap = PARANA_MAX_HORIZON if parana else MAX_HORIZON
    grid: list[int] = []
    q_grid = [np.full(3, d.x[origin])]
    model_at: list[str] = ["-"]
    checks: list[bt.HorizonCheck] = []
    fallback_first = False
    for h in (h for h in grid_h if h <= cap and sel):
        near = min(sel, key=lambda k: abs(k - h))
        name = sel[near]["model"]
        tr = train_all[train_all + h < d.n]
        pr = predict_models(d, tr, np.array([origin]), h, month, (name,))[name][0]
        if not np.isfinite(pr).all():  # p. ej. sin GloFAS hoy: caer a la mejor línea base del horizonte cercano
            name = sel[near]["best_baseline"]
            fallback_first = fallback_first or not grid
            pr = predict_models(d, tr, np.array([origin]), h, month, (name,))[name][0]
        if not np.isfinite(pr).all():
            break
        delta = margins.get((name, near))
        if delta is not None:
            pr = pr + np.array([-delta, 0.0, delta])
        if extrapolation and name != "analog":  # fuera de rango: la banda abarca también a los años análogos (más conservador)
            pa = predict_models(d, tr, np.array([origin]), h, month, ("analog",))["analog"][0]
            if np.isfinite(pa).all():
                da = margins.get(("analog", near))
                pa = pa + (np.array([-da, 0.0, da]) if da is not None else 0.0)
                pr = np.array([min(pr[0], pa[0]), pr[1], max(pr[2], pa[2])])
        grid.append(h)
        q_grid.append(pr)
        model_at.append(name)
        checks.append(bt.HorizonCheck(h, bt.holdout_coverage(summary, h, name), name in (*CANDIDATES, *CHALLENGERS)))
    hmax, why_not = bt.horizon_plan(checks)
    if sel and why_not == "coverage":
        reasons.append(FALLBACK_REASON if fallback_first else UNRELIABLE_REASON)
    elif sel and why_not == "reference":
        reasons.append(NO_REFERENCE_REASON)
    if reasons:
        if spec.note:
            reasons.insert(0, spec.note)
        doc = {**base, "status": "withheld", "withheld_reasons": reasons, "origin": {"date": origin_date.isoformat(), "level_m": _r(d.x[origin], 2)}}
        write_validated(out_dir / f"{sid}.json", "outlook", doc)
        return doc
    keep = [h for h in grid if h <= hmax]
    grid, q_grid, model_at = keep, q_grid[: len(keep) + 1], model_at[: len(keep) + 1]
    low_ranges = confidence_ranges(origin_date, bt.low_confidence_days(checks, hmax))
    hs = [0, *grid]
    path = _interp_path(hs, np.array(q_grid), hmax)
    model_of = [model_at[int(np.argmin([abs(g - h) for g in hs[1:]])) + 1] if h > 0 else "-" for h in range(hmax + 1)]
    rows = []
    for h in range(hmax + 1):
        rows.append([(origin_date + timedelta(days=h)).isoformat(), h, _r(path[h, 0], 2), _r(path[h, 1], 2), _r(path[h, 2], 2)])

    key = []
    detail_h = []
    offsets = tuple(origin_date + timedelta(days=k) for k in sorted({*(k for k in SHORT_KEY_OFFSETS if k <= hmax), hmax}))
    month_ends = tuple(kd for kd in KEY_DATES if 1 <= (kd - origin_date).days <= hmax)
    key_dates = offsets if parana or not month_ends else month_ends
    for kd in key_dates:
        h = (kd - origin_date).days
        if h < 1 or h > hmax:
            continue
        detail_h.append(h)
        cmp_ = {}
        tr = train_all[train_all + h < d.n]
        allp = predict_models(d, tr, np.array([origin]), h, month, MODELS)
        for m, v in allp.items():
            if np.isfinite(v).all():
                cmp_[m] = [_r(x, 2) for x in v[0]]
        key.append({
            "date": kd.isoformat(), "horizon_days": h, "model": model_of[h], "p10": rows[h][2], "p50": rows[h][3], "p90": rows[h][4],
            "models_raw": [{"model": m, "p10": v[0], "p50": v[1], "p90": v[2]} for m, v in sorted(cmp_.items())],
        })  # fmt: skip
    analogs = analog_detail(d, origin, tuple(detail_h[:ANALOG_KEYS])) if detail_h else []
    skill = []
    for h in REPORT_H:
        s = summary.get(("nov_ene", "larga", h))
        c = summary.get(("nov_ene", "confirmacion", h))
        if (not s and not (parana and c)) or h not in sel or h > hmax:
            continue
        mname = sel[h]["model"]
        sk = {"horizon_days": h, "model": mname, "best_baseline": sel[h]["best_baseline"], "reason": sel[h]["reason"]}
        for tag, tbl in (("historic", s), ("recent", c)):
            if tbl and mname in tbl and "persist" in tbl and "clim" in tbl:
                sk[f"{tag}_mae_m"] = _r(tbl[mname]["mae"], 2)
                sk[f"{tag}_persistence_mae_m"] = _r(tbl["persist"]["mae"], 2)
                sk[f"{tag}_climatology_mae_m"] = _r(tbl["clim"]["mae"], 2)
                sk[f"{tag}_coverage_cal"] = _r(tbl[mname]["coverage_cal"], 2)
        skill.append(sk)

    notes = []
    if hmax < MAX_HORIZON:
        why = "el río está regulado y no se publica más allá" if parana and hmax >= PARANA_MAX_HORIZON else "es el último plazo en que el rango fue confiable en las pruebas con años recientes"
        notes.append(f"Publicamos hasta {hmax} días: {why}.")
    if low_ranges:
        notes.append(f"Hay tramos intermedios marcados «menos confiable»: en las pruebas con años recientes el rango 10–90 % acertó menos del {round(bt.MIN_COVERAGE * 100)} % de las veces.")  # noqa: E501
    base["limitations"] = [*notes, *limitations]
    base["minimum_end"] = min(MIN_END, origin_date + timedelta(days=hmax)).isoformat()

    doc = {
        **base, "target_end": (origin_date + timedelta(days=hmax)).isoformat(), "status": "published",
        "origin": {"date": origin_date.isoformat(), "level_m": _r(d.x[origin], 2), "quality": str(rec.qual[origin])},
        "horizon_days": hmax, "columns": ["date", "horizon_days", "p10", "p50", "p90"], "rows": rows,
        "model_by_horizon": [{"horizon_days": h, "model": sel[min(sel, key=lambda k: abs(k - h))]["model"]} for h in grid],
        "key_dates": key, "analogs": analogs, "official_projections": _official_projections(origin_date),
        "glofas_signal": _glofas_signal(paths, origin_date, spec.glofas), "skill": skill,
        "extrapolation": {"flag": extrapolation, "reasons": out_range, "note": "Si es verdadero, el estado actual está fuera de lo visto en esta época del año: la banda p10–p90 se ensancha con la de los años análogos y la incertidumbre real es mayor que la del backtest." if extrapolation else "El estado actual está dentro del rango visto en esta época del año."},  # noqa: E501
        "band": "p10–p90 calibrada con margen CQR del backtest (ver evaluación); la línea es la mediana p50.",
        "low_confidence_ranges": low_ranges,
    }  # fmt: skip

    # ---- historial y verificación ----
    pts = []
    for h in sorted({*HISTORY_H, *detail_h}):
        if h <= hmax:
            pts.append([h, rows[h][2], rows[h][3], rows[h][4]])
    run_rec = {"origin_date": origin_date.isoformat(), "run_at": iso(now), "origin_level_m": _r(d.x[origin], 2), "days_with_data": n_days, "days_dmh_observed": dmh_days, "points": pts}  # noqa: E501
    runs = [r for r in hist["runs"] if r["origin_date"] != run_rec["origin_date"]] + [run_rec]
    runs.sort(key=lambda r: r["origin_date"])
    ver = verify(runs, rec)
    r7 = next((x for x in ver["by_horizon"] if x["horizon_days"] == 7), None)
    bt7 = next((x for x in skill if x["horizon_days"] == 7), None)
    doc["history"] = {
        "runs": len(runs), "first_origin_date": runs[0]["origin_date"], "verified_points": ver["verified_points"],
        "mae_7d_m": r7["mae_m"] if r7 else None, "mae_7d_n": r7["n"] if r7 else 0, "backtest_mae_7d_m": (bt7 or {}).get("recent_mae_m") or (bt7 or {}).get("historic_mae_m"),
    }  # fmt: skip
    hist_doc = {"station_id": sid, "generated_at": iso(now), "note": "Una corrida por día (por fecha de origen). Cada pronóstico archivado se compara con lo observado por la DMH cuando llega la fecha objetivo.", "runs": runs, "verification": ver}  # noqa: E501
    write_validated(out_dir / f"{sid}.history.json", "outlook-history", hist_doc)
    write_validated(out_dir / f"{sid}.json", "outlook", doc)
    return doc


def format_report(doc: dict) -> str:
    if doc.get("status") != "published":
        return f"forecast outlook {doc.get('station_id', '')}: {doc.get('status')} {doc.get('withheld_reasons') or doc.get('reason')}"
    ks = "; ".join(f"{k['date']}: {k['p50']} m ({k['p10']}–{k['p90']})" for k in doc["key_dates"])
    return f"forecast outlook {doc['station_id']}: origen {doc['origin']['date']} {doc['origin']['level_m']} m → {ks}"


def fresh_today(paths: Paths, station_id: str, now: datetime) -> bool:
    """¿Ya se generó hoy (UTC) la perspectiva de la estación? Permite correr las lentas una sola vez al día."""
    doc = read_json(paths.published / "outlook" / f"{station_id}.json")
    return bool(doc) and doc.get("generated_at", "")[:10] == now.date().isoformat()


def run_all(paths: Paths, now: datetime | None = None, grid_h: tuple[int, ...] = GRID_H, stations: tuple[str, ...] | None = None, once_a_day: bool = False) -> dict[str, dict]:
    """Asunción primero (otras estaciones la usan como proxy candidato) y luego las demás; una falla no frena al resto."""
    import time
    import traceback

    out: dict[str, dict] = {}
    for sid in stations or (STATION_ID, *OTHER_STATIONS):
        if once_a_day and fresh_today(paths, sid, now or datetime.now(UTC)):
            continue
        t0 = time.time()
        try:
            out[sid] = run_station(paths, now, grid_h, STATIONS[sid])
        except Exception as e:  # noqa: BLE001 — falla blanda por estación
            traceback.print_exc()
            out[sid] = {"status": "error", "station_id": sid, "reason": f"{type(e).__name__}: {e}"}
        out[sid]["_seconds"] = round(time.time() - t0, 1)
    return out
