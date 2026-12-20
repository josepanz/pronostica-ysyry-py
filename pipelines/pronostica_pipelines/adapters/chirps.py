"""CHIRPS v3.0 (diario, 0.05°): lectura por ventana de GeoTIFF vía HTTP range y media areal.

Los diarios de v3 son GeoTIFF globales de ~12 MB (7200×2400, LZW, **por franjas de una fila**, sin tiles ni
overviews: no son COG). Como cada fila es una franja independiente, leer las 7 filas del bbox piloto (8×7
celdas) baja solo esas franjas por HTTP range. No se interpola ni se rellena nada: un día sin archivo o sin
celdas válidas queda como hueco.
"""

from __future__ import annotations

import math
import re
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date

import httpx
import numpy as np

USER_AGENT = "PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py)"
CHUNK = 5  # decimales del redondeo de la media; la fuente no justifica más


@dataclass(frozen=True)
class Window:
    col_off: int
    row_off: int
    width: int
    height: int


def cell_window(bbox: list[float], x0: float, y0: float, res: float) -> Window:
    """Ventana de celdas cuyo CENTRO cae dentro del bbox. Grilla norte→sur: origen (x0, y0), tamaño `res`."""
    min_lon, min_lat, max_lon, max_lat = bbox
    eps = 1e-6
    c0 = math.ceil((min_lon - x0) / res - 0.5 - eps)
    c1 = math.floor((max_lon - x0) / res - 0.5 + eps)
    r0 = math.ceil((y0 - max_lat) / res - 0.5 - eps)
    r1 = math.floor((y0 - min_lat) / res - 0.5 + eps)
    if c1 < c0 or r1 < r0:
        raise ValueError(f"el bbox {bbox} no contiene ningún centro de celda de {res}°")
    return Window(c0, r0, c1 - c0 + 1, r1 - r0 + 1)


def areal_mean(cells: np.ndarray, nodata: float) -> tuple[float, int] | None:
    """Media simple (sin ponderar por cos(lat): variación <0,1 % en 0,35°) de las celdas con dato.
    None si no hay ninguna celda válida. Valores negativos se tratan como sin dato."""
    arr = np.asarray(cells, dtype="float64")
    ok = np.isfinite(arr) & (arr != nodata) & (arr >= 0)
    n = int(ok.sum())
    if n == 0:
        return None
    return round(float(arr[ok].mean()), 3), n


def file_url(cfg: dict, d: date) -> str:
    rel = cfg["file_pattern"].format(year=d.year, month=d.month, day=d.day)
    return f"{cfg['base_url']}/{rel}"


def _href_regex(file_pattern: str) -> re.Pattern[str]:
    """Regex del nombre de archivo (sin el directorio del año) derivada de `file_pattern`."""
    name = file_pattern.rsplit("/", 1)[-1]
    esc = re.escape(name)
    for token, rx in (("year", r"(\d{4})"), ("month:02d", r"(\d{2})"), ("day:02d", r"(\d{2})")):
        esc = esc.replace(re.escape("{" + token + "}"), rx)
    return re.compile(esc)


def list_year(cfg: dict, year: int, client: httpx.Client | None = None) -> set[date]:
    """Fechas con archivo en el índice del directorio del año (1 solicitud). 404 ⇒ conjunto vacío."""
    url = f"{cfg['base_url']}/{year}/"
    own = client is None
    client = client or httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=60, follow_redirects=True)
    try:
        r = client.get(url)
        if r.status_code == 404:
            return set()
        r.raise_for_status()
        return {date(int(y), int(m), int(d)) for y, m, d in _href_regex(cfg["file_pattern"]).findall(r.text)}
    finally:
        if own:
            client.close()


def make_reader(cfg: dict, windows: dict[str, Window]) -> Callable[[date], dict[str, np.ndarray]]:
    """Reader real: abre el GeoTIFF del día por /vsicurl (o ruta local) y lee la ventana de cada área."""
    import rasterio
    from rasterio.windows import Window as RWindow

    env = rasterio.Env(
        GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
        CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif,.cog",
        GDAL_HTTP_USERAGENT=USER_AGENT,
        GDAL_HTTP_MAX_RETRY="5",
        GDAL_HTTP_RETRY_DELAY="5",
        GDAL_HTTP_TIMEOUT="60",
    )

    def read(d: date) -> dict[str, np.ndarray]:
        url = file_url(cfg, d)
        path = f"/vsicurl/{url}" if url.startswith("http") else url
        with env, rasterio.open(path) as ds:
            return {
                aid: ds.read(1, window=RWindow(w.col_off, w.row_off, w.width, w.height))
                for aid, w in windows.items()
            }

    return read


def grid_params() -> tuple[float, float, float]:
    """Grilla fija de CHIRPS v3 p05: origen (-180, 60), celda 0,05°, 7200×2400 (verificado en un TIF real)."""
    return -180.0, 60.0, 0.05
