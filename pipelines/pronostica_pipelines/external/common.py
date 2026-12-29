"""Utilidades comunes: credenciales por variable de entorno, cuenca, descarga CDS/EWDS y lectura netCDF."""

from __future__ import annotations

import os
import zipfile
from datetime import datetime
from pathlib import Path

import numpy as np

from ..paths import Paths

UA = "PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py)"
NOTICE = "Experimental, no oficial, solo de referencia, puede fallar. No es una alerta."
# Misma caja que la lluvia CHIRPS (alto Paraguay / Pantanal): aproximada, no es el polígono hidrográfico.
UPPER_BASIN = [-59.5, -19.0, -54.5, -14.0]  # oeste, sur, este, norte
SUBBASINS = {
    "alto-paraguay": ("Alto Paraguay y Cuiabá (Brasil)", UPPER_BASIN),
    "taquari-miranda": ("Pantanal sur: Taquari, Miranda y Aquidauana", [-57.5, -21.5, -54.0, -18.0]),
    "apa-medio": ("Apa y Paraguay medio", [-58.5, -24.0, -55.5, -21.5]),
}


class Skipped(Exception):
    """Falta una credencial (u otra condición esperada): la fuente se omite sin fallar."""


def credentials(*names: str) -> list[str]:
    values = [os.environ.get(n, "").strip() for n in names]
    if not all(values):
        raise Skipped(f"sin credencial ({', '.join(names)}), se omite")
    return values


def raw_dir(paths: Paths, name: str) -> Path:
    d = paths.raw / "external" / name
    d.mkdir(parents=True, exist_ok=True)
    return d


def out_dir(paths: Paths) -> Path:
    return paths.published / "external"


def months_between(a: tuple[int, int], b: tuple[int, int]) -> list[tuple[int, int]]:
    out, (y, m) = [], a
    while (y, m) <= b:
        out.append((y, m))
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return out


def cds_retrieve(which: str, dataset: str, request: dict, target: Path) -> list[Path]:
    """Descarga de CDS (`which="CDS"`) o EWDS (`"EWDS"`). Devuelve los netCDF (desempaqueta zip)."""
    (key,) = credentials(f"{which}_API_KEY")
    import cdsapi  # dependencia opcional: pipelines[external]

    host = "cds" if which == "CDS" else "ewds"
    client = cdsapi.Client(url=f"https://{host}.climate.copernicus.eu/api", key=key, quiet=True, progress=False)
    tmp = target.with_suffix(".download")
    client.retrieve(dataset, request, str(tmp))
    return unpack(tmp, target)


def unpack(tmp: Path, target: Path) -> list[Path]:
    if zipfile.is_zipfile(tmp):
        out = []
        with zipfile.ZipFile(tmp) as z:
            for i, name in enumerate(n for n in z.namelist() if n.endswith(".nc")):
                p = target.with_name(f"{target.stem}-{i}.nc")
                p.write_bytes(z.read(name))
                out.append(p)
        tmp.unlink()
        return out
    tmp.replace(target)
    return [target]


def read_nc(path: Path, names: tuple[str, ...] | None = None) -> dict:
    """{'vars': {nombre: (dims, array float con NaN)}, 'coords': {nombre: (dims, array, units)}}."""
    import netCDF4

    out: dict = {"vars": {}, "coords": {}}
    with netCDF4.Dataset(path) as ds:
        for name, v in ds.variables.items():
            if getattr(v.dtype, "kind", "O") not in "iuf":  # las variables de texto (p. ej. expver) traen dtype=str
                continue
            data = np.ma.filled(np.ma.asarray(v[:]).astype(float), np.nan)
            is_data = len(v.dimensions) >= 2 and any(d.startswith("lat") for d in v.dimensions) and not name.startswith(("lat", "lon"))
            if is_data:
                if names is None or name in names:
                    out["vars"][name] = (v.dimensions, data)
            else:
                out["coords"][name] = (v.dimensions, data, getattr(v, "units", ""))
    return out


def decode_times(values: np.ndarray, units: str) -> list[datetime]:
    """«<unidad> since AAAA-MM-DD…» → datetimes (solo calendario estándar)."""
    from datetime import timedelta

    unit, _, ref = units.partition(" since ")
    base = datetime.fromisoformat(ref.strip().replace("Z", "").replace(" UTC", "").split("+")[0].strip().replace(" ", "T")[:19])
    seconds = {"seconds": 1, "hours": 3600, "days": 86400}[unit.strip()]
    return [base + timedelta(seconds=float(x) * seconds) for x in np.ravel(values)]


def area_mean(cells: np.ndarray, lats: np.ndarray) -> np.ndarray:
    """Media ponderada por cos(lat) sobre los dos últimos ejes (lat, lon), ignorando NaN."""
    w = np.broadcast_to(np.cos(np.radians(lats))[:, None], cells.shape[-2:])
    w = np.where(np.isfinite(cells), w, 0.0)
    total = w.sum(axis=(-2, -1))
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(total > 0, np.nansum(cells * w, axis=(-2, -1)) / total, np.nan)


def nwse(box: list[float]) -> list[float]:
    """[oeste, sur, este, norte] → [norte, oeste, sur, este] (orden de CDS)."""
    w, s, e, n = box
    return [n, w, s, e]
