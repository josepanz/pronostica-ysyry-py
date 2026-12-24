"""S27: perspectiva estacional para las demás estaciones DMH del río Paraguay.

Cada estación se reconstruye hacia atrás con UN proxy elegido por los datos entre varias series largas (INA Puerto
Pilcomayo 1910+, INA Formosa 2006+, ANA Ladário 1900+, ANA Porto Murtinho 1939+ y la propia reconstrucción de Asunción):
para cada candidato y cada rezago (−30…+60 días) se ajusta `DMH(t) ≈ a + b·proxy(t+rezago)` en el solapamiento 2021+ y
se elige el de menor error FUERA DE MUESTRA (validación cruzada dejando un año afuera). Un rezago positivo usa el
proxy del futuro: es válido porque solo reconstruye el pasado (el modelo de pronóstico nunca ve ese dato).

Sin extremos anuales independientes ni prensa suficiente fuera de Asunción: la incertidumbre antes de 2021 suma una
componente de cambio de época (`EPOCH_EXTRA_SIGMA`, la misma magnitud ≈ 0,18–0,2 m que se midió en Asunción).
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

import numpy as np

from ..io import read_json
from ..paths import Paths
from .reconstruct import STATION_ID as ASUNCION_ID
from .reconstruct import Reconstruction

LAGS = tuple(range(-30, 61))
MIN_OVERLAP = 300
MIN_R = 0.90  # por debajo, la reconstrucción es demasiado pobre: se retiene la perspectiva
MIN_R_EXT = 0.85  # proxy de extensión (solo donde el principal no llega hacia atrás)
EXT_MIN_GAIN_YEARS = 5
EPOCH_EXTRA_SIGMA = 0.20  # m, antes de 2021 (cambio de cero de escala/cauce no observable)
EPOCH_SPLIT = date(2020, 12, 31)
MAX_INTERP_GAP = 5
MIN_YEAR_DAYS = 60


@dataclass(frozen=True)
class StationSpec:
    id: str
    name: str
    glofas: str | None  # id del punto GloFAS (data/published/v1/glofas/{glofas}.json); None = sin GloFAS
    bounding: tuple[str, str] | None = None  # (aguas arriba, aguas abajo) para el perfil
    river: str = "paraguay"  # "paraguay" | "parana" (S29)
    note: str | None = None  # explicación propia de la estación si se retiene la perspectiva


STATIONS: dict[str, StationSpec] = {s.id: s for s in (
    StationSpec(ASUNCION_ID, "Asunción", "asuncion"),
    StationSpec("dmh-2000086033", "Bahía Negra", "bahia-negra"),
    StationSpec("dmh-2000086010", "Fuerte Olimpo", "fuerte-olimpo"),
    StationSpec("dmh-2000086088", "Vallemí", "vallemi"),
    StationSpec("dmh-2000086134", "Concepción", "concepcion"),
    StationSpec("dmh-2000086183", "Rosario", "rosario"),
    StationSpec("dmh-2000086211", "Villeta", "villeta"),
    StationSpec("dmh-2000086254", "Alberdi", "alberdi"),
    StationSpec("dmh-2000086255", "Pilar", "pilar"),
    # S29: río Paraná (regulado por Itaipú y Yacyretá). Sin punto GloFAS: el modelo global no representa la operación de las represas.
    StationSpec("dmh-2000086210", "Salto del Guairá", None, river="parana", note="Está en el embalse de Itaipú: el nivel lo fija la operación de la represa, no el río."),
    StationSpec("dmh-2000086248", "Ciudad del Este", None, river="parana"),
    StationSpec("dmh-2000086297", "Encarnación", None, river="parana", note="Está en el embalse de Yacyretá: el nivel lo fija la represa y casi no varía (cerca de 10 m), así que no hay nada que pronosticar."),
    StationSpec("dmh-2000086261", "Ayolas", None, river="parana"),
    StationSpec("dmh-2000086288", "Itá Corá", None, river="parana"),
    StationSpec("dmh-2000086257", "Itá Pirú", None, river="parana"),
)}  # fmt: skip
OTHER_STATIONS = tuple(s for s, v in STATIONS.items() if s != ASUNCION_ID and v.river == "paraguay")
PARANA_STATIONS = tuple(s for s, v in STATIONS.items() if v.river == "parana")

PROXY_LABELS = {
    "ina-55": "INA Puerto Pilcomayo (1910+)",
    "ina-57": "INA Formosa (2006+)",
    "ana-66825000": "ANA Ladário (1900+)",
    "ana-67100000": "ANA Porto Murtinho (1939+)",
    "asuncion": "Reconstrucción de Asunción (1910+)",
    "ina-9": "INA Puerto Iguazú (1995+)",
    "ina-14": "INA Posadas (1995+)",
    "ina-15": "INA Ituzaingó (1995+)",
    "ina-16": "INA Itá Ibaté (1995+)",
    "ina-17": "INA Itatí (1995+)",
    "ina-18": "INA Paso de la Patria (1995+)",
    "ina-19": "INA Corrientes (1995+)",
}
UPSTREAM_FILES = ("ina-55", "ina-57", "ana-66825000", "ana-67100000")
PARANA_FILES = ("ina-9", "ina-14", "ina-15", "ina-16", "ina-17", "ina-18", "ina-19")
PARANA_ATTRIBUTION = "DMH Paraguay (series publicadas por este proyecto); proxies: INA Argentina (escalas de la Prefectura Naval en el río Paraná)."
REGULATED_NOTE = (
    "El río Paraná está regulado por las represas de Itaipú y Yacyretá: su nivel depende de cuánta agua se turbina y se vierte, "
    "cosa que este modelo no conoce ni anticipa."
)

QUALITIES = {
    "d": "DMH observado (serie publicada `series/{id}.json`; tiene prioridad)",
    "p": "Proxy: regresión lineal sobre la serie larga elegida (ver `method.proxy_station`, `lag_days`); incertidumbre en `sigma_m`",
    "i": "Interpolación lineal de un hueco ≤ 5 días del proxy; incertidumbre en `sigma_m`",
}
ATTRIBUTION = (
    "DMH Paraguay (series publicadas por este proyecto); proxies: INA Argentina (Puerto Pilcomayo, Formosa), ANA Brasil "
    "(Ladário, Porto Murtinho) y la reconstrucción de Asunción de este proyecto."
)


def _arr(first: date, n: int, pairs) -> np.ndarray:
    a = np.full(n, np.nan)
    for d, v in pairs:
        i = (d - first).days
        if 0 <= i < n and v is not None:
            a[i] = v
    return a


def _interp_short(a: np.ndarray, max_gap: int = MAX_INTERP_GAP) -> np.ndarray:
    a = a.copy()
    ok = np.isfinite(a)
    n = len(a)
    i = 0
    while i < n:
        if ok[i]:
            i += 1
            continue
        j = i
        while j < n and not ok[j]:
            j += 1
        if i > 0 and j < n and j - i <= max_gap:
            a[i:j] = np.linspace(a[i - 1], a[j], j - i + 2)[1:-1]
        i = j
    return a


def load_proxies(paths: Paths, river: str = "paraguay") -> dict[str, tuple[date, np.ndarray, np.ndarray]]:
    """{id: (primer día, valores, sigma)} de cada serie candidata, con huecos ≤ 5 días interpolados."""
    out: dict[str, tuple[date, np.ndarray, np.ndarray]] = {}
    for pid in PARANA_FILES if river == "parana" else UPSTREAM_FILES:
        doc = read_json(paths.published / "upstream" / f"{pid}.json")
        if not doc or not doc.get("observations"):
            continue
        pairs = [(date.fromisoformat(o[0]), o[1]) for o in doc["observations"]]
        first, last = min(p[0] for p in pairs), max(p[0] for p in pairs)
        a = _interp_short(_arr(first, (last - first).days + 1, pairs))
        out[pid] = (first, a, np.zeros(len(a)))
    if river == "parana":
        return out
    rec = read_json(paths.published / "outlook" / f"{ASUNCION_ID}.reconstructed.json")
    if rec and rec.get("observations"):
        pairs = [(date.fromisoformat(o[0]), o[1]) for o in rec["observations"]]
        sg = [(date.fromisoformat(o[0]), o[3] or 0.0) for o in rec["observations"]]
        first, last = pairs[0][0], pairs[-1][0]
        n = (last - first).days + 1
        out["asuncion"] = (first, _arr(first, n, pairs), _arr(first, n, sg))
    return out


def _shift(first: date, a: np.ndarray, tfirst: date, n: int, lag: int) -> np.ndarray:
    """proxy(t + lag) alineado al eje [tfirst, tfirst+n)."""
    out = np.full(n, np.nan)
    off = (tfirst - first).days + lag  # índice del proxy para t = tfirst
    lo, hi = max(0, -off), min(n, len(a) - off)
    if hi > lo:
        out[lo:hi] = a[off + lo : off + hi]
    return out


def _fit_cv(x: np.ndarray, y: np.ndarray, years: np.ndarray) -> tuple[float, float, float, float]:
    """(a, b, r, σ fuera de muestra) de y ≈ a + b·x; σ = RMS del error dejando un año afuera."""
    b, a = np.polyfit(x, y, 1)
    r = float(np.corrcoef(x, y)[0, 1])
    errs = []
    for yy in np.unique(years):
        te = years == yy
        if te.sum() < MIN_YEAR_DAYS or (~te).sum() < MIN_OVERLAP:
            continue
        b2, a2 = np.polyfit(x[~te], y[~te], 1)
        errs.append(y[te] - (a2 + b2 * x[te]))
    if not errs:
        res = y - (a + b * x)
        return float(a), float(b), r, float(math.sqrt(np.mean(res**2)))
    e = np.concatenate(errs)
    return float(a), float(b), r, float(math.sqrt(np.mean(e**2)))


@dataclass
class ProxyFit:
    proxy: str
    lag: int
    a: float
    b: float
    r: float
    sigma_cv: float
    sigma_in: float
    n: int
    first_date: date


def search_proxy(dmh_first: date, dmh: np.ndarray, proxies: dict, exclude: tuple[str, ...] = ()) -> tuple[list[ProxyFit], ProxyFit | None]:
    """Mejor rezago por candidato (menor σ fuera de muestra) y el ganador global."""
    n = len(dmh)
    years = np.array([(dmh_first + timedelta(days=i)).year for i in range(n)])
    best_by: dict[str, ProxyFit] = {}
    for pid, (pfirst, pa, _sg) in proxies.items():
        if pid in exclude:
            continue
        for lag in LAGS:
            x = _shift(pfirst, pa, dmh_first, n, lag)
            ok = np.isfinite(x) & np.isfinite(dmh)
            if ok.sum() < MIN_OVERLAP:
                continue
            xo, yo = x[ok], dmh[ok]
            if xo.std() < 1e-6:
                continue
            a, b, r, scv = _fit_cv(xo, yo, years[ok])
            res = yo - (a + b * xo)
            fit = ProxyFit(pid, lag, a, b, r, scv, float(res.std()), int(ok.sum()), pfirst)
            if pid not in best_by or fit.sigma_cv < best_by[pid].sigma_cv:
                best_by[pid] = fit
    fits = sorted(best_by.values(), key=lambda f: f.sigma_cv)
    if not fits:
        return [], None
    # entre los candidatos a ≤ 10 % del mejor σ se prefiere el de historia más larga (más años reconstruidos)
    near = [f for f in fits if f.sigma_cv <= fits[0].sigma_cv * 1.10 and f.r >= MIN_R]
    pick = min(near, key=lambda f: (f.first_date, f.sigma_cv)) if near else fits[0]
    return fits, pick


def reconstruct_station(paths: Paths, spec: StationSpec, now: datetime | None = None) -> Reconstruction | None:
    """Serie diaria larga del nivel DMH de la estación: observado (`d`) > proxy regresado (`p`) > interpolación (`i`)."""
    now = now or datetime.now(UTC)
    dmh = read_json(paths.published / "series" / f"{spec.id}.json")
    if not dmh or not dmh.get("observations"):
        return None
    d_obs = [(date.fromisoformat(o["date"]), o["value"]) for o in dmh["observations"]]
    dfirst, dlast = min(d for d, _ in d_obs), max(d for d, _ in d_obs)
    dn = (dlast - dfirst).days + 1
    dmh_a = _arr(dfirst, dn, d_obs)
    proxies = load_proxies(paths, spec.river)
    fits, pick = search_proxy(dfirst, dmh_a, proxies)
    if pick is None:
        return None
    pfirst, pa, psg = proxies[pick.proxy]
    first = min(pfirst - timedelta(days=pick.lag), dfirst)
    last = dlast
    n = (last - first).days + 1
    x = _shift(pfirst, pa, first, n, pick.lag)
    xs = _shift(pfirst, psg, first, n, pick.lag)
    dmh_f = _arr(first, n, d_obs)
    sig_new = pick.sigma_cv
    sig_old = math.sqrt(sig_new**2 + EPOCH_EXTRA_SIGMA**2)
    # extensión hacia atrás: si el proxy principal empieza tarde, otro candidato con más historia (peor, con su propio σ)
    ext = None
    longer = [f for f in fits if f.proxy != pick.proxy and f.r >= MIN_R_EXT and f.first_date < pick.first_date - timedelta(days=365 * EXT_MIN_GAIN_YEARS)]
    if longer:
        ext = min(longer, key=lambda f: f.sigma_cv)
        efirst, ea, esg = proxies[ext.proxy]
        ex = _shift(efirst, ea, first, n, ext.lag)
        exs = _shift(efirst, esg, first, n, ext.lag)
        first = min(first, efirst - timedelta(days=ext.lag))
        n = (last - first).days + 1
        x = _shift(pfirst, pa, first, n, pick.lag)
        xs = _shift(pfirst, psg, first, n, pick.lag)
        ex = _shift(efirst, ea, first, n, ext.lag)
        exs = _shift(efirst, esg, first, n, ext.lag)
        dmh_f = _arr(first, n, d_obs)
    value = np.full(n, np.nan)
    qual = np.full(n, "", dtype="<U1")
    sigma = np.full(n, np.nan)
    for i in range(n):
        if np.isfinite(dmh_f[i]):
            value[i], qual[i], sigma[i] = dmh_f[i], "d", 0.0
        elif not np.isfinite(x[i]) and ext is not None and np.isfinite(ex[i]):
            sg = math.sqrt(ext.sigma_cv**2 + EPOCH_EXTRA_SIGMA**2 + (ext.b * (exs[i] if np.isfinite(exs[i]) else 0.0)) ** 2)
            value[i], qual[i], sigma[i] = ext.a + ext.b * ex[i], "p", sg
        elif np.isfinite(x[i]):
            sg = sig_new if (first + timedelta(days=i)) > EPOCH_SPLIT else sig_old
            sg = math.sqrt(sg**2 + (pick.b * (xs[i] if np.isfinite(xs[i]) else 0.0)) ** 2)
            value[i], qual[i], sigma[i] = pick.a + pick.b * x[i], "p", sg
    ok = np.isfinite(value)
    i = 0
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
        i = j
    fin = np.nonzero(np.isfinite(value))[0]
    cov = {c: int((qual == c).sum()) for c in "dpi"}
    cands = [
        {"proxy": f.proxy, "label": PROXY_LABELS.get(f.proxy, f.proxy), "lag_days": f.lag, "pearson_r": round(f.r, 4), "slope": round(f.b, 4), "intercept_m": round(f.a, 3), "sigma_cv_m": round(f.sigma_cv, 3), "overlap_days": f.n, "history_from": f.first_date.isoformat()}
        for f in fits
    ]  # fmt: skip
    meta = {
        "annual_extremes_check": {"years": 0, "mean_error_m": None, "mae_m": None, "note": "Sin extremos anuales independientes para esta estación: no hay control de coherencia histórico."},
        "press_check": {"n": 0, "mean_error_m": None, "mae_m": None, "max_abs_error_m": None, "note": "No se usó prensa en la reconstrucción de esta estación."},
        "period": {"start": (first + timedelta(days=int(fin[0]))).isoformat(), "end": (first + timedelta(days=int(fin[-1]))).isoformat()},
        "coverage": {"days_with_value": int(len(fin)), "days_in_period": int(fin[-1] - fin[0] + 1), "by_quality": cov},
        "method": {
            "proxy_station": pick.proxy, "lag_days": int(pick.lag), "slope": round(pick.b, 4), "epoch_split": EPOCH_SPLIT.isoformat(),
            "offset_new_m": round(pick.a, 3), "offset_new_drift_m_per_year": 0.0, "offset_old_m": round(pick.a, 3),
            "sigma_new_m": round(sig_new, 3), "sigma_old_m": round(sig_old, 3), "sigma_pre1980_m": round(sig_old, 3),
            "overlap_days": pick.n, "overlap_pearson_r": round(pick.r, 4), "max_interp_gap_days": MAX_INTERP_GAP,
            "offsets_implied_by_annual_extremes": [],
            "kind": "regression", "intercept_m": round(pick.a, 3), "epoch_extra_sigma_m": EPOCH_EXTRA_SIGMA,
            "selection": "menor σ fuera de muestra (validación cruzada dejando un año afuera); a ≤ 10 % del mejor se prefiere la historia más larga",
            "candidates": cands,
            **({"extension": {"proxy_station": ext.proxy, "lag_days": int(ext.lag), "slope": round(ext.b, 4), "intercept_m": round(ext.a, 3), "pearson_r": round(ext.r, 4), "sigma_cv_m": round(ext.sigma_cv, 3), "used_before": pick.first_date.isoformat()}} if ext else {}),
        },
    }  # fmt: skip
    qualities = {k: v.replace("{id}", spec.id) for k, v in QUALITIES.items()}
    return Reconstruction(first=first, last=last, value=value, qual=qual, sigma=sigma, meta=meta, station_id=spec.id, qualities=qualities, limitations=limitations_for(spec, pick), attribution=PARANA_ATTRIBUTION if spec.river == "parana" else ATTRIBUTION)


def limitations_for(spec: StationSpec, pick: ProxyFit) -> list[str]:
    regulated = [REGULATED_NOTE] if spec.river == "parana" else []
    return regulated + [
        f"RECONSTRUCCIÓN, no observación: antes de 2021 los valores `p` de {spec.name} salen de una regresión lineal sobre {PROXY_LABELS.get(pick.proxy, pick.proxy)} (rezago {pick.lag:+d} días, r = {pick.r:.3f}); no son lecturas de la DMH.",
        f"Los coeficientes se ajustan con solo ≈ 5 años de lecturas DMH (2021+). Antes de 2021 se suma una incertidumbre de cambio de época de ±{EPOCH_EXTRA_SIGMA:.2f} m (la que se midió en Asunción); no hay extremos anuales independientes para verificarla.",
        "La regresión es lineal: fuera del rango visto en 2021–2026 (crecidas como 1983, 1992, 1998, 2014 o estiajes extremos) extrapola y puede errar más que su σ.",
    ]
