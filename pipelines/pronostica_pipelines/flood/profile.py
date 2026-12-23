"""Perfil de la superficie del agua a lo largo del río Paraguay a partir de las escalas de la DMH.

Problema: solo el cero de la escala de Asunción es público (54,04 m, CEMIT-UNA 2024). Para las demás estaciones el cero
se ESTIMA con una cadena de supuestos declarados (ver `estimate_zeros`), siempre con su incertidumbre:

1. El DEM Copernicus GLO-30 «aplana» el agua del río (hidro-aplanado). Su altura sobre el cauce de cada estación es la
   superficie del agua el día de la toma del DEM (fecha desconocida; resolución de ~0,5 m).
2. Ese día Asunción estaba en `L_A0 = z_dem(Asunción) − 54,04` (≈ 0 m).
3. La relación entre escalas `L_i = a_i + b_i · L_A` sale de las series diarias de la DMH (2021–2026).
4. Entonces `cero_i = z_dem_i − (a_i + b_i · L_A0)`.

Incertidumbre: cuantización del DEM, residuo de la regresión y, sobre todo, que el DEM de cada tramo se tomó en una
fecha distinta con un caudal distinto (`EPOCH_SIGMA_M`, supuesto). No es una medición: es una estimación de ~±1,2 m.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

EPOCH_SIGMA_M = 1.0  # supuesto: el DEM de cada tramo es de otra fecha/caudal que el de Asunción
DEM_QUANT_SIGMA_M = 0.15  # cuantización ~0,5 m (uniforme ±0,25 m → σ 0,14)
LA0_SIGMA_M = 0.5  # incertidumbre del nivel de Asunción en la fecha del DEM
MIN_DEM_STEP_M = 1.0  # por debajo, el tramo se interpola lineal en latitud (el perfil del DEM no distingue)


@dataclass(frozen=True)
class Regression:
    a: float
    b: float
    sigma: float
    n: int


def regress(x: list[float], y: list[float]) -> Regression:
    """L_i = a + b·L_A por mínimos cuadrados. σ = desvío estándar del residuo."""
    xa, ya = np.asarray(x, float), np.asarray(y, float)
    if len(xa) < 30:
        raise ValueError(f"pocos días en común ({len(xa)}) para ajustar la relación entre escalas")
    b, a = np.polyfit(xa, ya, 1)
    res = ya - (a + b * xa)
    return Regression(a=float(a), b=float(b), sigma=float(res.std()), n=int(len(xa)))


def estimate_zero(
    z_dem: float, z_dem_anchor: float, anchor_zero: float, reg: Regression
) -> tuple[float, float]:
    """(cero estimado, σ) de una estación. Para la estación ancla devuelve (anchor_zero, 0,05)."""
    la0 = z_dem_anchor - anchor_zero
    zero = z_dem - (reg.a + reg.b * la0)
    sigma = math.sqrt(EPOCH_SIGMA_M**2 + 2 * DEM_QUANT_SIGMA_M**2 + reg.sigma**2 + (reg.b * LA0_SIGMA_M) ** 2)
    return round(zero, 2), round(sigma, 2)


def monotone_profile(
    lats: np.ndarray, z: np.ndarray, bin_deg: float = 0.05
) -> tuple[list[float], list[float]]:
    """Perfil del DEM sobre el cauce: mediana por franja de latitud y no decreciente hacia el norte (el agua baja hacia el sur)."""
    lo, hi = float(lats.min()), float(lats.max())
    edges = np.arange(math.floor(lo / bin_deg) * bin_deg, hi + bin_deg, bin_deg)
    cx, cz = [], []
    for a, b in zip(edges[:-1], edges[1:], strict=True):
        m = (lats >= a) & (lats < b) & np.isfinite(z)
        if m.sum() >= 2:
            cx.append(float((a + b) / 2))
            cz.append(float(np.median(z[m])))
    cz_arr = np.maximum.accumulate(np.asarray(cz))  # no decreciente con la latitud
    return [round(v, 3) for v in cx], [round(float(v), 2) for v in cz_arr]


@dataclass(frozen=True)
class Knot:
    lat: float
    z: float  # cota del agua (m s.n.m.)
    d: float  # altura del DEM sobre el cauce en esa latitud (forma del perfil)


def surface_at(lat: float, knots: list[Knot], profile_lat: list[float], profile_z: list[float]) -> float:
    """Cota del agua a una latitud: entre dos estaciones, la caída se reparte según el perfil del DEM (no linealmente en
    latitud) cuando este distingue el tramo; fuera de las estaciones extremas, se mantiene la cota del extremo."""
    ks = sorted(knots, key=lambda k: k.lat)
    if lat <= ks[0].lat:
        return ks[0].z
    if lat >= ks[-1].lat:
        return ks[-1].z
    for lo, hi in zip(ks[:-1], ks[1:], strict=True):
        if lo.lat <= lat <= hi.lat:
            lin = (lat - lo.lat) / (hi.lat - lo.lat)
            if hi.d - lo.d >= MIN_DEM_STEP_M and len(profile_lat) >= 2:
                d = float(np.interp(lat, profile_lat, profile_z))
                w = min(1.0, max(0.0, (d - lo.d) / (hi.d - lo.d)))
            else:
                w = lin
            return lo.z + w * (hi.z - lo.z)
    return ks[-1].z
