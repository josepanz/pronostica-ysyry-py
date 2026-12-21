"""Hondonadas (depresiones) y acumulación de flujo sobre el DSM: base del aviso de anegamiento por lluvia (S20).

Método (Priority-Flood con punteros, Barnes et al. 2014):
- Los *desagües* de la lluvia son los bordes de la grilla y el cauce del río Paraguay (mismas semillas que los escenarios).
- `fill_level[celda]` = mínimo, sobre los caminos celda→desagüe, del máximo de elevación del camino
  (el mismo minimax de `scenarios.connect`, aquí con los bordes como desagüe adicional).
- `fill_depth = fill_level − elevación`: cuánta agua cabe en la hondonada antes de rebalsar. 0 = drena solo.
- Cada celda apunta a la vecina por la que fue alcanzada en la inundación; el orden inverso de extracción da el
  *área aportante* (acumulación de flujo en celdas) sin resolver planicies a mano.

El DSM incluye edificios y árboles y tiene error vertical de metros: una «hondonada» puede ser un techo o un
error del modelo. Es un indicador de susceptibilidad, no un mapa de anegamiento ni un modelo hidráulico.
"""

from __future__ import annotations

import heapq

import numpy as np
from scipy import ndimage

_NEIGHBORS8 = ((-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1))

# Umbrales de clasificación. Son decisiones de diseño (no valores de una fuente): se publican en el manifest.
MIN_DEPTH_M = 0.5
MIN_CELLS = 4  # componente mínima (≈ 0,36 ha a 30 m)
DEEP_DEPTH_M = 1.0
NODATA_CLASS = 255


def fill_and_accumulate(
    elevation: np.ndarray, outlets: np.ndarray, nodata: float | None = None
) -> tuple[np.ndarray, np.ndarray]:
    """Devuelve (`fill_level` float32 con NaN sin dato, `accumulation` int32 en celdas, 1 = solo la propia celda).

    `outlets`: bool, celdas por las que el agua sale (se agregan los bordes de la grilla).
    Celdas sin dato (NaN o `nodata`) son barrera y no aportan ni reciben.
    """
    if elevation.shape != outlets.shape:
        raise ValueError("elevation y outlets deben tener la misma forma")
    h, w = elevation.shape
    elev = elevation.astype(np.float64)
    invalid = np.isnan(elev)
    if nodata is not None:
        invalid |= elev == nodata
    wp = w + 2
    padded = np.full((h + 2, wp), np.inf)
    padded[1:-1, 1:-1] = np.where(invalid, np.inf, elev)
    visited = np.ones((h + 2, wp), dtype=bool)
    visited[1:-1, 1:-1] = invalid
    flat = padded.ravel().tolist()
    seen = visited.ravel().tolist()
    n = len(flat)
    level = [float("nan")] * n
    parent = [-1] * n
    offsets = [dy * wp + dx for dy, dx in _NEIGHBORS8]

    edge = np.zeros((h, w), dtype=bool)
    edge[0, :] = edge[-1, :] = edge[:, 0] = edge[:, -1] = True
    start = np.flatnonzero(np.pad((outlets | edge) & ~invalid, 1, constant_values=False).ravel())
    heap: list[tuple[float, int]] = []
    for i in start.tolist():
        seen[i] = True
        level[i] = flat[i]
        heap.append((flat[i], i))
    heapq.heapify(heap)
    order: list[int] = []
    pop, push = heapq.heappop, heapq.heappush
    while heap:
        lv, i = pop(heap)
        order.append(i)
        for o in offsets:
            j = i + o
            if seen[j]:
                continue
            seen[j] = True
            e = flat[j]
            nl = e if e > lv else lv
            level[j] = nl
            parent[j] = i
            push(heap, (nl, j))
    acc = [1] * n
    for i in reversed(order):
        p = parent[i]
        if p >= 0:
            acc[p] += acc[i]
    fill = np.asarray(level, dtype=np.float64).reshape(h + 2, wp)[1:-1, 1:-1]
    accumulation = np.asarray(acc, dtype=np.int64).reshape(h + 2, wp)[1:-1, 1:-1]
    return fill.astype(np.float32), accumulation.astype(np.int32)


def ponding_classes(
    elevation: np.ndarray,
    fill_level: np.ndarray,
    *,
    min_depth_m: float = MIN_DEPTH_M,
    min_cells: int = MIN_CELLS,
    deep_depth_m: float = DEEP_DEPTH_M,
    nodata: float | None = None,
) -> tuple[np.ndarray, np.ndarray]:
    """Clasifica (uint8): 0 = sin hondonada, 1 = hondonada somera (≥ `min_depth_m`), 2 = profunda (≥ `deep_depth_m`),
    255 = sin dato. Se descartan las manchas de menos de `min_cells` celdas conectadas (ruido de un píxel del DSM).
    Devuelve también la profundidad de relleno (float32, 0 donde no hay hondonada)."""
    invalid = np.isnan(elevation) | np.isnan(fill_level)
    if nodata is not None:
        invalid |= elevation == nodata
    depth = np.where(invalid, 0.0, fill_level.astype(np.float64) - elevation.astype(np.float64))
    depth = np.where(depth < 0, 0.0, depth)
    mask = depth >= min_depth_m
    labels, count = ndimage.label(mask, structure=np.ones((3, 3), dtype=int))
    if count:
        sizes = np.bincount(labels.ravel())
        keep = sizes >= min_cells
        keep[0] = False
        mask = keep[labels]
    cls = np.zeros(elevation.shape, dtype=np.uint8)
    cls[mask] = 1
    cls[mask & (depth >= deep_depth_m)] = 2
    cls[invalid] = NODATA_CLASS
    return cls, np.where(mask, depth, 0.0).astype(np.float32)


def accumulation_classes(acc: np.ndarray, invalid: np.ndarray) -> np.ndarray:
    """Área aportante en clases logarítmicas (uint8): 0 = < 4 celdas, 1 = 4–15, 2 = 16–63, 3 = 64–255, 4 = ≥ 256
    (≈ 0,36 ha, 1,4 ha, 5,8 ha, 23 ha a 30 m). 255 = sin dato."""
    cls = np.zeros(acc.shape, dtype=np.uint8)
    for k, lo in enumerate((4, 16, 64, 256), start=1):
        cls[acc >= lo] = k
    cls[invalid] = NODATA_CLASS
    return cls
