"""Serie diaria EXTENDIDA de Asunción: DMH observada (prioridad) → proxy de Puerto Pilcomayo → prensa → relleno corto.

Nunca reemplaza ni modifica `series/dmh-*.json`: se publica aparte (`outlook/dmh-2000086218.reconstructed.json`) con
procedencia y calidad por valor. El proxy es `Pilcomayo(t+1) + offset(época)`: el INA publica la última lectura del día
local, la DMH la de la mañana, y el mejor rezago en el solapamiento es +1 día (r = 0,997).
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

import numpy as np

from ..io import iso, read_json
from ..paths import Paths

STATION_ID = "dmh-2000086218"
PROXY_STATION = "ina-55"
LAG_DAYS = -1  # Asunción(t) ≈ Pilcomayo(t+1)
EPOCH_SPLIT = date(2020, 12, 31)  # DMH desde 2021 (anuarios) vs. escala histórica deducida de la ANNP
EXTREMES_FROM, EXTREMES_TO = 1980, 2019
MAX_INTERP_GAP = 5
PRE1980_EXTRA_SIGMA = 0.15  # m, sin verificación independiente antes de 1980
QUALITIES = {
    "d": "DMH observado (serie publicada `series/dmh-2000086218.json`: anuarios y nivel-río; tiene prioridad)",
    "p": "Proxy: nivel de Puerto Pilcomayo (INA) del día siguiente + offset de época; incertidumbre en `sigma_m`",
    "r": "Prensa de calidad (cita verificada), solo donde no hay DMH ni proxy",
    "i": "Interpolación lineal de un hueco ≤ 5 días del proxy; incertidumbre en `sigma_m`",
}

LIMITATIONS = [
    "RECONSTRUCCIÓN, no observación: antes de 2021 (y entre 2026-01 y 2026-12-05) los valores `p` son el nivel de Puerto Pilcomayo (INA, Argentina) más un offset; no son lecturas de la DMH.",
    "El offset Pilcomayo→Asunción no es constante: ≈ -0,39 m según los extremos anuales ANNP 1980-2019 y ≈ -0,57 m según la DMH 2021-2026 (salto ≈ 0,18 m de origen desconocido: cero de escala o cauce). Cada época usa su offset.",
    "Antes de 1980 no hay verificación independiente: se asume el offset de 1980-2019 con incertidumbre mayor.",
    "Los extremos anuales ANNP son una transcripción manual de un gráfico (sin segundo lector).",
]
ATTRIBUTION = (
    "DMH Paraguay (series publicadas por este proyecto); Instituto Nacional del Agua (INA), Argentina, "
    "estación Puerto Pilcomayo; extremos anuales: ANNP; prensa: ver `press/`."
)


def published_from_note(since: date) -> str:
    return (
        f"Este archivo publica solo las filas desde {since.isoformat()} (para no inflar el sitio); `period` y `coverage` describen la serie completa "
        "usada en el backtest, que se reproduce con los proxies publicados y los coeficientes de `method`."
    )


@dataclass
class Reconstruction:
    first: date
    last: date
    value: np.ndarray
    qual: np.ndarray  # '' | d | p | r | i
    sigma: np.ndarray
    meta: dict
    station_id: str = STATION_ID
    qualities: dict | None = None
    limitations: list | None = None
    attribution: str | None = None

    def index(self, d: date) -> int:
        return (d - self.first).days

    def to_artifact(self, now: datetime, since: date | None = None) -> dict:
        """`since`: publica solo las filas desde esa fecha (período y cobertura siguen describiendo la serie completa)."""
        rows = []
        for i in range(len(self.value)):
            if not math.isfinite(self.value[i]):
                continue
            day = self.first + timedelta(days=i)
            if since is not None and day < since:
                continue
            d = day.isoformat()
            q = str(self.qual[i])
            s = None if q == "d" else round(float(self.sigma[i]), 3)
            rows.append([d, round(float(self.value[i]), 3), q, s])
        meta, limitations = self.meta, list(self.limitations or LIMITATIONS)
        if since is not None:
            meta = {**meta, "method": {**meta["method"], "published_from": since.isoformat()}}
            limitations.append(published_from_note(since))
        return {
            "station_id": self.station_id, "kind": "reconstruido", "unit": "m", "generated_at": iso(now),
            "qualities": self.qualities or QUALITIES, **meta, "observations": rows,
            "limitations": limitations, "attribution": self.attribution or ATTRIBUTION,
        }  # fmt: skip


def _arr(first: date, last: date, pairs) -> np.ndarray:
    x = np.full((last - first).days + 1, np.nan)
    for d, v in pairs:
        i = (d - first).days
        if 0 <= i < len(x) and v is not None:
            x[i] = v
    return x


def _implied_offsets(proxy_next: np.ndarray, first: date, extremes: dict | None) -> list[dict]:
    """Offset implícito por año: extremo ANNP − extremo del proxy crudo (Pilcomayo(t+1))."""
    out = []
    if not extremes:
        return out
    for y in extremes["years"]:
        yr = y["year"]
        if not EXTREMES_FROM <= yr <= EXTREMES_TO:
            continue
        i0, i1 = (date(yr, 1, 1) - first).days, (date(yr, 12, 31) - first).days
        seg = proxy_next[max(i0, 0) : i1 + 1]
        if np.isfinite(seg).sum() < 300:
            continue
        out.append({
            "year": yr, "offset_from_max_m": round(float(y["max"] - np.nanmax(seg)), 3),
            "offset_from_min_m": round(float(y["min"] - np.nanmin(seg)), 3),
        })  # fmt: skip
    return out


def build(paths: Paths, now: datetime | None = None) -> Reconstruction | None:
    now = now or datetime.now(UTC)
    dmh = read_json(paths.published / "series" / f"{STATION_ID}.json")
    pil = read_json(paths.published / "upstream" / f"{PROXY_STATION}.json")
    if not dmh or not pil:
        return None
    ext = read_json(paths.published / "annual-extremes" / f"{STATION_ID}.json")
    press = read_json(paths.published / "press" / f"{STATION_ID}.json")
    p_obs = [(date.fromisoformat(o[0]), o[1]) for o in pil["observations"]]
    d_obs = [(date.fromisoformat(o["date"]), o["value"]) for o in dmh["observations"]]
    first = min(d for d, _ in p_obs)
    last = max(max(d for d, _ in d_obs), max(d for d, _ in p_obs) - timedelta(days=1))
    n = (last - first).days + 1
    pil_a = _arr(first, last + timedelta(days=1), p_obs)
    p_next = pil_a[1 : n + 1]  # Pilcomayo(t+1)
    p_same = pil_a[:n]
    dmh_a = _arr(first, last, d_obs)

    # offset época 2021+: solapamiento DMH ↔ Pilcomayo(t+1)
    both = np.isfinite(dmh_a) & np.isfinite(p_next)
    off_new = dmh_a[both] - p_next[both]
    if both.sum() < 365:
        return None
    # el offset de la época DMH deriva (≈ -0,5 en 2021 → ≈ -0,67 en 2026): tendencia lineal en el tiempo
    t_both = np.nonzero(both)[0].astype(float)
    slope_d, icpt = np.polyfit(t_both, off_new, 1)
    off_new_sd = float((off_new - (slope_d * t_both + icpt)).std())
    off_new_mean = float(off_new.mean())
    r = float(np.corrcoef(dmh_a[both], p_next[both])[0, 1])
    # offset época histórica: extremos ANNP 1980-2019
    imp = _implied_offsets(p_next, first, ext)
    if imp:
        vals = np.array([(o["offset_from_max_m"] + o["offset_from_min_m"]) / 2 for o in imp])
        off_old_mean = float(vals.mean())
        off_old_sd = float(np.sqrt(vals.std() ** 2 + 0.0))
    else:  # sin extremos: se usa el offset nuevo con incertidumbre grande
        off_old_mean, off_old_sd = off_new_mean, 0.3
    sig_new = off_new_sd
    sig_old = max(off_old_sd, off_new_sd)
    sig_pre = math.sqrt(sig_old**2 + PRE1980_EXTRA_SIGMA**2)

    value = np.full(n, np.nan)
    qual = np.full(n, "", dtype="<U1")
    sigma = np.full(n, np.nan)
    for i in range(n):
        d = first + timedelta(days=i)
        if np.isfinite(dmh_a[i]):
            value[i], qual[i], sigma[i] = dmh_a[i], "d", 0.0
            continue
        new_era = d > EPOCH_SPLIT
        off = (slope_d * i + icpt) if new_era else off_old_mean
        sg = sig_new if new_era else (sig_old if d.year >= EXTREMES_FROM else sig_pre)
        if np.isfinite(p_next[i]):
            value[i], qual[i], sigma[i] = p_next[i] + off, "p", sg
        elif np.isfinite(p_same[i]):
            value[i], qual[i], sigma[i] = p_same[i] + off, "p", sg * 1.5  # sin el día siguiente: rezago 0, más incierto
    # prensa solo donde no hay nada
    press_n = 0
    if press:
        for rec in press["records"]:
            if rec.get("quote_verified") is not True:
                continue
            i = (date.fromisoformat(rec["reading_date"]) - first).days
            if 0 <= i < n and not np.isfinite(value[i]):
                value[i], qual[i], sigma[i] = rec["level_m"], "r", 0.15
                press_n += 1
    # huecos cortos (≤ 5 días) entre valores
    ok = np.isfinite(value)
    i = 0
    interp_n = 0
    while i < n:
        if ok[i]:
            i += 1
            continue
        j = i
        while j < n and not ok[j]:
            j += 1
        if i > 0 and j < n and j - i <= MAX_INTERP_GAP:
            for k in range(i, j):
                w = (k - i + 1) / (j - i + 1)
                value[k] = value[i - 1] * (1 - w) + value[j] * w
                qual[k] = "i"
                sigma[k] = max(sigma[i - 1], sigma[j]) * 1.5 + 0.05
                interp_n += 1
        i = j

    meta = _validate(first, value, qual, sigma, press, ext, imp)
    fin = np.isfinite(value)
    cov = {c: int((qual == c).sum()) for c in "dpri"}
    fin_idx = np.nonzero(fin)[0]
    meta.update({
        "period": {"start": (first + timedelta(days=int(fin_idx[0]))).isoformat(), "end": (first + timedelta(days=int(fin_idx[-1]))).isoformat()},
        "coverage": {"days_with_value": int(fin.sum()), "days_in_period": int(fin_idx[-1] - fin_idx[0] + 1), "by_quality": cov},
        "method": {
            "proxy_station": PROXY_STATION, "lag_days": LAG_DAYS, "slope": 1.0, "epoch_split": EPOCH_SPLIT.isoformat(),
            "offset_new_m": round(off_new_mean, 3), "offset_new_drift_m_per_year": round(float(slope_d) * 365.25, 4), "offset_old_m": round(off_old_mean, 3),
            "sigma_new_m": round(sig_new, 3), "sigma_old_m": round(sig_old, 3), "sigma_pre1980_m": round(sig_pre, 3),
            "overlap_days": int(both.sum()), "overlap_pearson_r": round(r, 4), "max_interp_gap_days": MAX_INTERP_GAP,
            "offsets_implied_by_annual_extremes": imp,
        },
    })  # fmt: skip
    return Reconstruction(first=first, last=last, value=value, qual=qual, sigma=sigma, meta=meta)


def _validate(first, value, qual, sigma, press, ext, imp) -> dict:
    out: dict = {}
    # (1) extremos anuales ANNP 1980-2019 (los mismos que fijaron el offset: control de coherencia, no independiente)
    errs = []
    if ext:
        for y in ext["years"]:
            yr = y["year"]
            if not EXTREMES_FROM <= yr <= EXTREMES_TO:
                continue
            i0, i1 = (date(yr, 1, 1) - first).days, (date(yr, 12, 31) - first).days
            seg = value[max(i0, 0) : i1 + 1]
            if np.isfinite(seg).sum() < 300:
                continue
            errs += [float(np.nanmax(seg) - y["max"]), float(np.nanmin(seg) - y["min"])]
    out["annual_extremes_check"] = {
        "years": len(errs) // 2, "mean_error_m": round(float(np.mean(errs)), 3) if errs else None,
        "mae_m": round(float(np.mean(np.abs(errs))), 3) if errs else None,
        "note": "Control de coherencia (el offset histórico se fijó con estos mismos extremos); no es validación independiente.",
    }  # fmt: skip
    # (2) prensa verificada donde la serie es proxy (comparación independiente)
    pe = []
    if press:
        for rec in press["records"]:
            if rec.get("quote_verified") is not True:
                continue
            i = (date.fromisoformat(rec["reading_date"]) - first).days
            if 0 <= i < len(value) and qual[i] == "p":
                pe.append(float(value[i] - rec["level_m"]))
    out["press_check"] = {
        "n": len(pe), "mean_error_m": round(float(np.mean(pe)), 3) if pe else None,
        "mae_m": round(float(np.mean(np.abs(pe))), 3) if pe else None,
        "max_abs_error_m": round(float(np.max(np.abs(pe))), 3) if pe else None,
        "note": "Prensa de calidad con cita verificada vs. valores proxy (2026-01..2026-12-05): comparación independiente del ajuste.",
    }  # fmt: skip
    return out
