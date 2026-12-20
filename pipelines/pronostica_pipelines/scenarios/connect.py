"""Nivel de conexión (priority-flood / minimax) sobre una grilla de elevación.

`connect_level[celda]` = mínimo nivel de superficie de agua al que la celda queda conectada a una
semilla por un camino de 8 vecinos = mínimo, sobre los caminos semilla→celda, del máximo de elevación
del camino (incluyendo la celda y la semilla). Es el criterio de "bañera conectada" (bathtub con
conectividad hidráulica) de Priority-Flood (Barnes et al. 2014), no un modelo hidráulico.
"""

from __future__ import annotations

import heapq

import numpy as np

NODATA_LEVEL = -9999.0

_NEIGHBORS8 = ((-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1))


def connect_level(elevation: np.ndarray, seeds: np.ndarray, nodata: float | None = None) -> np.ndarray:
    """Devuelve `connect_level` (float32) con `NODATA_LEVEL` en celdas sin dato.

    `elevation`: 2D float; NaN o `nodata` = sin dato (barrera: nunca se atraviesa).
    `seeds`: 2D bool, celdas de agua del río. Una semilla sin dato se ignora.
    Cada celda se encola una sola vez (se marca al encolar): O(N log N).
    """
    if elevation.shape != seeds.shape:
        raise ValueError("elevation y seeds deben tener la misma forma")
    h, w = elevation.shape
    elev = elevation.astype(np.float64)
    invalid = np.isnan(elev)
    if nodata is not None:
        invalid |= elev == nodata
    wp = w + 2
    # Borde de 1 celda "ya visitado" para evitar chequeos de límites.
    padded_elev = np.full((h + 2, wp), np.inf)
    padded_elev[1:-1, 1:-1] = np.where(invalid, np.inf, elev)
    visited = np.ones((h + 2, wp), dtype=bool)
    visited[1:-1, 1:-1] = invalid  # las celdas sin dato cuentan como visitadas (barrera)
    flat_elev = padded_elev.ravel().tolist()
    flat_visited = visited.ravel().tolist()
    level = [NODATA_LEVEL] * flat_visited.__len__()
    offsets = [dy * wp + dx for dy, dx in _NEIGHBORS8]

    heap: list[tuple[float, int]] = []
    seed_idx = np.flatnonzero(np.pad(seeds & ~invalid, 1, constant_values=False).ravel())
    for i in seed_idx.tolist():
        flat_visited[i] = True
        level[i] = flat_elev[i]
        heap.append((flat_elev[i], i))
    heapq.heapify(heap)
    pop, push = heapq.heappop, heapq.heappush
    while heap:
        lv, i = pop(heap)
        for o in offsets:
            j = i + o
            if flat_visited[j]:
                continue
            flat_visited[j] = True
            e = flat_elev[j]
            nl = e if e > lv else lv
            level[j] = nl
            push(heap, (nl, j))
    out = np.asarray(level, dtype=np.float64).reshape(h + 2, wp)[1:-1, 1:-1]
    return out.astype(np.float32)


def cell_area_km2(height: int, width: int, bbox: tuple[float, float, float, float]) -> np.ndarray:
    """Área (km²) de cada fila de una grilla geográfica regular (una columna de `height` valores)."""
    west, south, east, north = bbox
    dlon = (east - west) / width
    dlat = (north - south) / height
    rows = np.arange(height)
    lat = north - (rows + 0.5) * dlat
    phi = np.radians(lat)
    m_lat = 111132.92 - 559.82 * np.cos(2 * phi) + 1.175 * np.cos(4 * phi)
    m_lon = 111412.84 * np.cos(phi) - 93.5 * np.cos(3 * phi) + 0.118 * np.cos(5 * phi)
    return (dlat * m_lat) * (dlon * m_lon) / 1e6


def aggregates(
    level: np.ndarray, bbox: tuple[float, float, float, float], min_m: float, max_m: float, step_m: float
) -> tuple[list[float], list[float], list[int]]:
    """Área (km²) y nº de celdas con `connect_level <= cota`, para cotas min_m..max_m cada step_m."""
    h, w = level.shape
    row_area = cell_area_km2(h, w, bbox)
    valid = level != NODATA_LEVEL
    n = round((max_m - min_m) / step_m) + 1
    cotas = min_m + step_m * np.arange(n)
    areas, cells = [], []
    # Histograma ponderado por fila: ordenar niveles válidos y acumular.
    vals = level[valid].astype(np.float64)
    weights = np.broadcast_to(row_area[:, None], level.shape)[valid]
    order = np.argsort(vals, kind="stable")
    vals, weights = vals[order], weights[order]
    cum_area = np.cumsum(weights)
    for c in cotas:
        k = int(np.searchsorted(vals, c + 1e-9, side="right"))
        areas.append(round(float(cum_area[k - 1]), 4) if k else 0.0)
        cells.append(k)
    return [round(float(c), 4) for c in cotas], areas, cells
