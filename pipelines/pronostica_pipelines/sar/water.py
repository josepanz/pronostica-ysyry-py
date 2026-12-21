"""Clasificación de agua en una escena VV (dB): Otsu por escena acotado + máscaras de plausibilidad.

Valores de la máscara (uint8): 0 = sin agua, 1 = agua fuera del cauce permanente (anegamiento observado),
2 = agua dentro del cauce permanente, 255 = sin dato.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

CLASS_LAND, CLASS_FLOOD, CLASS_CHANNEL, CLASS_NODATA = 0, 1, 2, 255

HIST_RANGE_DB = (-30.0, 5.0)
HIST_BINS = 350  # 0,1 dB por bin
THRESHOLD_BOUNDS_DB = (-17.0, -14.0)  # cota del umbral Otsu; ver docs/methodology/sar-water.md
ZONE_MAX_CONNECT_LEVEL_M = 62.0  # zona «de planicie» donde se calcula el histograma (≈ 20 % del AOI)
PLAUSIBLE_MAX_CONNECT_LEVEL_M = 70.0  # = tope del rango de escenarios (DSM screening)
CHANNEL_MIN_OCCURRENCE = 50  # % de ocurrencia JRC GSW para considerar «cauce/agua permanente»
MIN_ZONE_PIXELS = 5000


def to_db(vv_linear: np.ndarray) -> np.ndarray:
    with np.errstate(divide="ignore", invalid="ignore"):
        return (10.0 * np.log10(vv_linear)).astype("float32")


def otsu_threshold(values: np.ndarray, bins: int = HIST_BINS, value_range=HIST_RANGE_DB) -> float:
    """Umbral de Otsu (1979) sobre el histograma de `values` (dB). Maximiza la varianza entre clases."""
    hist, edges = np.histogram(values[np.isfinite(values)], bins=bins, range=value_range)
    centers = (edges[:-1] + edges[1:]) / 2
    total = hist.sum()
    if total == 0:
        raise ValueError("histograma vacío")
    w0 = np.cumsum(hist)
    w1 = total - w0
    m0 = np.cumsum(hist * centers)
    mt = m0[-1]
    with np.errstate(divide="ignore", invalid="ignore"):
        mu0 = m0 / w0
        mu1 = (mt - m0) / w1
        between = w0 * w1 * (mu0 - mu1) ** 2
    between[~np.isfinite(between)] = -1
    best = between.max()
    ties = np.flatnonzero(
        between >= best * (1 - 1e-9)
    )  # meseta (hueco vacío entre modos): centro de la meseta
    k = int(ties[len(ties) // 2])
    return float(edges[k + 1])  # borde superior del bin k: «agua» = valor < umbral


@dataclass(frozen=True)
class Classification:
    otsu_db: float | None
    threshold_db: float
    clamped: bool
    zone_pixels: int


def choose_threshold(db: np.ndarray, zone: np.ndarray | None, bounds=THRESHOLD_BOUNDS_DB) -> Classification:
    """Otsu en la zona de planicie (histograma menos desbalanceado que el de toda el AOI) y acotado.

    Sin zona suficiente (o sin Otsu calculable) se usa el centro geométrico de las cotas y se marca `clamped`.
    """
    valid = np.isfinite(db)
    sel = valid & zone if zone is not None else valid
    n = int(sel.sum())
    if n < MIN_ZONE_PIXELS:
        return Classification(None, float(np.mean(bounds)), True, n)
    raw = otsu_threshold(db[sel])
    thr = float(min(max(raw, bounds[0]), bounds[1]))
    return Classification(round(raw, 2), round(thr, 2), thr != raw, n)


def classify(
    db: np.ndarray,
    threshold_db: float,
    plausible: np.ndarray | None,
    channel: np.ndarray | None,
) -> np.ndarray:
    """Máscara uint8 (ver encabezado). `plausible` False ⇒ se descarta (sombra/falsos positivos en lo alto)."""
    valid = np.isfinite(db)
    water = valid & (db < threshold_db)
    if plausible is not None:
        water &= plausible
    out = np.zeros(db.shape, dtype="uint8")
    if channel is None:
        out[water] = CLASS_FLOOD
    else:
        out[water & ~channel] = CLASS_FLOOD
        out[water & channel] = CLASS_CHANNEL
    out[~valid] = CLASS_NODATA
    return out


def pixel_area_km2(transform, height: int) -> np.ndarray:
    """Área (km²) de cada fila de celdas de una grilla geográfica (EPSG:4326, esfera de 6371 km)."""
    lat = transform.f + (np.arange(height) + 0.5) * transform.e
    dlat = np.radians(abs(transform.e))
    dlon = np.radians(abs(transform.a))
    r = 6371.0088
    return (r * r * dlat * dlon * np.cos(np.radians(lat))).astype("float64")


def areas_km2(mask: np.ndarray, row_area: np.ndarray) -> dict[str, float]:
    def km2(sel: np.ndarray) -> float:
        return float((sel.sum(axis=1) * row_area).sum())

    return {
        "valid_km2": km2(mask != CLASS_NODATA),
        "flooded_km2": km2(mask == CLASS_FLOOD),
        "channel_water_km2": km2(mask == CLASS_CHANNEL),
    }


def agreement(mask: np.ndarray, reference: np.ndarray) -> dict[str, float | None]:
    """Precisión/exhaustividad/F1 del agua total (clases 1+2) contra una referencia booleana, en celdas válidas."""
    valid = mask != CLASS_NODATA
    pred = (mask == CLASS_FLOOD) | (mask == CLASS_CHANNEL)
    ref = reference & valid
    tp = int((pred & ref).sum())
    npred = int(pred.sum())
    nref = int(ref.sum())
    p = tp / npred if npred else None
    r = tp / nref if nref else None
    f1 = 2 * p * r / (p + r) if p and r else None
    return {"precision": p, "recall": r, "f1": f1}
