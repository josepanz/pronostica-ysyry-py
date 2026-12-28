"""Métricas de acuerdo simulación-observación y ajuste del desvío vertical.

La simulación (`connect_level ≤ cota del agua`) se compara con agua observada (radar Sentinel-1 y óptico Sentinel-2) en
las celdas válidas fuera del cauce permanente (JRC GSW ≥ 50 %). Métricas por celda de 30 m:

- IoU (intersección sobre unión), acierto = tp/(tp+fn) y falsa alarma = fp/(tp+fp).
- F2 = (1+4)·p·r/(4p+r): pesa el acierto el doble que la precisión. Motivo: el radar y el óptico NO ven agua bajo
  edificios, copas ni vegetación inundada, así que la «falsa alarma» está inflada de forma desconocida; en cambio, el agua
  que sí ven debería estar dentro de lo simulado.

El desvío vertical (m) se elige maximizando F2 por pasada y se resume con la mediana entre pasadas.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

NODATA_LEVEL = -9999.0


@dataclass(frozen=True)
class Agreement:
    iou: float
    hit_rate: float
    false_alarm: float
    f2: float
    obs_cells: int
    sim_cells: int

    def rounded(self) -> dict:
        return {
            "iou": round(self.iou, 3),
            "hit_rate": round(self.hit_rate, 3),
            "false_alarm": round(self.false_alarm, 3),
            "f2": round(self.f2, 3),
            "obs_cells": self.obs_cells,
            "sim_cells": self.sim_cells,
        }


def agreement(sim: np.ndarray, obs: np.ndarray, domain: np.ndarray) -> Agreement:
    s = sim & domain
    o = obs & domain
    tp = int((s & o).sum())
    fp = int((s & ~o).sum())
    fn = int((~s & o).sum())
    p = tp / (tp + fp) if tp + fp else 0.0
    r = tp / (tp + fn) if tp + fn else 0.0
    iou = tp / (tp + fp + fn) if tp + fp + fn else 0.0
    f2 = 5 * p * r / (4 * p + r) if (4 * p + r) else 0.0
    return Agreement(iou, r, 1 - p if tp + fp else 0.0, f2, int(o.sum()), int(s.sum()))


def applied_offset(measured_m: float) -> float:
    """Desvío que se APLICA al azul (S33): nunca negativo.

    El desvío medido con satélite puede ser negativo (−1,62 m en el piloto), pero el radar y el óptico no ven agua bajo techos
    y árboles: en zonas con casas eso hacía que el azul subestimara (observación ciudadana en Limpio, 27-12-2026). El valor
    medido se sigue publicando como referencia; al agua solo se le suma si es positivo.
    """
    return max(float(measured_m), 0.0)


def simulate(connect: np.ndarray, surface_row: np.ndarray, offset_m: float) -> np.ndarray:
    """Agua simulada: celdas con nivel de conexión ≤ cota del agua de su fila + desvío. `surface_row`: (alto,) m s.n.m."""
    return (connect != NODATA_LEVEL) & (connect <= (surface_row + offset_m)[:, None])


def fit_offset(
    connect: np.ndarray,
    surface_row: np.ndarray,
    obs: np.ndarray,
    domain: np.ndarray,
    grid: np.ndarray | None = None,
    key: str = "f2",
) -> tuple[float, Agreement]:
    """Desvío (m) que maximiza `key` (f2|iou) en una pasada. Empates: el de menor módulo."""
    grid = np.arange(-4.0, 2.01, 0.25) if grid is None else grid
    best: tuple[float, float, Agreement] | None = None
    for off in grid:
        a = agreement(simulate(connect, surface_row, float(off)), obs, domain)
        val = getattr(a, key)
        if best is None or val > best[0] + 1e-12 or (abs(val - best[0]) <= 1e-12 and abs(off) < abs(best[1])):
            best = (val, float(off), a)
    assert best is not None
    return best[1], best[2]


def summarize_offsets(offsets: list[float]) -> dict:
    """Mediana y dispersión (MAD escalado ×1,4826, mínimo observado/máximo) del desvío entre pasadas."""
    a = np.asarray(offsets, float)
    med = float(np.median(a))
    mad = float(np.median(np.abs(a - med)) * 1.4826)
    return {
        "median_m": round(med, 2),
        "robust_sd_m": round(mad, 2),
        "min_m": round(float(a.min()), 2),
        "max_m": round(float(a.max()), 2),
        "n": int(a.size),
    }
