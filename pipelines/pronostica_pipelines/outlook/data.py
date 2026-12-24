"""Carga y alinea las series (Asunción reconstruida + aguas arriba) en un eje diario común."""

from __future__ import annotations

from datetime import date, timedelta

import numpy as np

from ..io import read_json
from ..paths import Paths
from .models import Data
from .reconstruct import Reconstruction

LADARIO, PORTO_MURTINHO = "ana-66825000", "ana-67100000"


def _upstream(paths: Paths, sid: str, first: date, n: int, max_gap: int = 5) -> np.ndarray:
    a = np.full(n, np.nan)
    doc = read_json(paths.published / "upstream" / f"{sid}.json")
    if doc:
        for o in doc["observations"]:
            i = (date.fromisoformat(o[0]) - first).days
            if 0 <= i < n:
                a[i] = o[1]
    ok = np.isfinite(a)  # huecos cortos: interpolación lineal (solo rasgos, no objetivo)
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


def glofas_log_q(paths: Paths, first: date, n: int, point: str = "asuncion") -> np.ndarray:
    """ln(caudal GloFAS) diario: reanálisis y, donde no llega, archivo operativo (empalme sin corrección; ver docs)."""
    q = np.full(n, np.nan)
    doc = read_json(paths.published / "glofas" / f"{point}.json")
    if doc:
        for key in ("operational", "reanalysis"):  # la reanálisis pisa al archivo operativo donde ambas existen
            for dt, v in doc[key]:
                i = (date.fromisoformat(dt) - first).days
                if 0 <= i < n and v is not None and v > 0:
                    q[i] = v
    return np.log(q)


def build_data(paths: Paths, rec: Reconstruction, glofas_point: str | None = "asuncion", upstream: bool = True) -> Data:
    """`upstream=False` / `glofas_point=None` (Paraná): sin esos rasgos, los modelos que los usan quedan fuera del backtest."""
    n = len(rec.value)
    none = np.full(n, np.nan)
    return Data(
        first=rec.first, x=rec.value.copy(), lq=glofas_log_q(paths, rec.first, n, glofas_point) if glofas_point else none.copy(),
        lad=_upstream(paths, LADARIO, rec.first, n) if upstream else none.copy(),
        pm=_upstream(paths, PORTO_MURTINHO, rec.first, n) if upstream else none.copy(),
    )  # fmt: skip


def date_of(d: Data, i: int) -> date:
    return d.first + timedelta(days=int(i))
