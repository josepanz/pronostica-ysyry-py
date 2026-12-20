"""Regla de calidad `suspect` (ver docs/data-sources/quality.md). Nunca altera `value` ni `raw_value`."""

from __future__ import annotations

from datetime import date

EPS = 1e-9


def apply_suspect_rule(series: dict, extremes: dict | None) -> int:
    """Marca `quality: "suspect"` toda observación fechada hasta `extremes["as_of"]` cuyo valor cae fuera de
    [min, max] históricos que publica la propia tabla de la DMH (`indexconvencional.php`); las que vuelven a
    caer dentro se restituyen a `raw`. No toca `estimated` (corrección documentada) ni las observaciones
    posteriores a `as_of` (un valor nuevo puede ser un récord legítimo). Devuelve cuántas quedan `suspect`."""
    if not extremes:
        return 0
    lo, hi = extremes["min"], extremes["max"]
    as_of = date.fromisoformat(str(extremes["as_of"])).isoformat()
    suspects = 0
    for o in series["observations"]:
        if o["quality"] == "estimated" or o["date"] > as_of:
            continue
        outside = o["value"] > hi + EPS or o["value"] < lo - EPS
        o["quality"] = "suspect" if outside else "raw"
        suspects += outside
    return suspects
