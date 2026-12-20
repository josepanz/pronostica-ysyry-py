"""Adaptador Anuarios Hidrológicos DMH: tabla de valores diarios de Asunción (PDF con texto).

`pypdf` ubica la página; `pdfplumber` da las columnas (pypdf las desalinea en filas con
celdas vacías). Verificado con los 5 anuarios 2021–2025; ver docs/data-sources/anuarios.md.
"""

from __future__ import annotations

import calendar
import hashlib
import re
import statistics
import textwrap
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

import httpx

from .dmh import TIMEOUT_SECONDS, USER_AGENT, Reading

DATASET_TEMPLATE = "dmh-anuario-hidrologico-{year}"
STATION_TITLE_RE = re.compile(
    r"^\s*(?:Tabla|Cuadro)\s+[\d.]+\s*:\s*(?:Valores|Niveles)\s+diarios\b.*Asunci[oó]n", re.I | re.M
)
MONTHS = 12
TOL_MAXMIN = 0.01  # máximo/mínimo: se publican con 2 decimales, deben coincidir exacto (±0,01)
TOL_MEAN = 0.02  # promedio: la DMH redondea sobre más decimales / el cálculo propio sobre 2 decimales
_NUM_RE = re.compile(r"^-?\d+(?:[.,]\d+)?$")
_MISSING = {"-", "–", "—", ""}


class AnuarioError(Exception):
    """El PDF no contiene la tabla esperada o no se puede parsear."""


@dataclass
class YearTable:
    year: int
    # (mes 1-12, día) -> (valor | None, texto crudo)
    cells: dict[tuple[int, int], tuple[float | None, str]] = field(default_factory=dict)
    mean: list[float | None] = field(default_factory=list)
    maximum: list[float | None] = field(default_factory=list)
    minimum: list[float | None] = field(default_factory=list)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def download(url: str, dest: Path) -> tuple[int, str]:
    """1 request por PDF. Devuelve (tamaño, sha256)."""
    resp = httpx.get(
        url, headers={"User-Agent": USER_AGENT}, timeout=TIMEOUT_SECONDS * 4, follow_redirects=True
    )
    resp.raise_for_status()
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(resp.content)
    return len(resp.content), sha256_bytes(resp.content)


def render_page(page) -> str:
    """Texto de una página `pdfplumber` con cada palabra en su posición horizontal real
    (1 carácter = 1 pt, centrada en su x). Así las celdas en blanco conservan su columna."""
    rows: dict[int, list[dict]] = {}
    for w in page.extract_words(keep_blank_chars=False, use_text_flow=False):
        key = next((k for k in rows if abs(k - w["top"]) <= 3), round(w["top"]))
        rows.setdefault(key, []).append(w)
    lines = []
    for key in sorted(rows):
        line = ""
        for w in sorted(rows[key], key=lambda w: w["x0"]):
            start = max(
                int(round((w["x0"] + w["x1"]) / 2 - len(w["text"]) / 2)), len(line) + (1 if line else 0)
            )
            line = line.ljust(start) + w["text"]
        lines.append(line)
    return textwrap.dedent("\n".join(lines))


def find_table_text(pdf_path: Path) -> str:
    """Texto posicional de la página 'valores diarios … Asunción' (no depende del nº de página).

    Con `pypdf` (texto plano o `layout`) las columnas de las filas con celdas vacías (días 29–31)
    se desalinean: en 2022 y 2023 los días inexistentes están en blanco y en 2021/2025 las columnas
    se corren. Por eso se usa `pdfplumber`, que da la coordenada x de cada palabra.
    """
    import pdfplumber
    from pypdf import PdfReader

    # Localización barata con pypdf; el render posicional solo se hace en la página candidata.
    candidates = [
        i
        for i, pg in enumerate(PdfReader(str(pdf_path)).pages)
        if STATION_TITLE_RE.search(pg.extract_text() or "")
        and re.search(r"^Promedio\b", pg.extract_text() or "", re.M)
    ]
    if len(candidates) != 1:
        raise AnuarioError(f"se esperaba 1 página con la tabla de Asunción, hay {len(candidates)}")
    with pdfplumber.open(str(pdf_path)) as pdf:
        return render_page(pdf.pages[candidates[0]])


def _num(tok: str) -> float | None:
    if tok in _MISSING:
        return None
    if not _NUM_RE.match(tok):
        raise AnuarioError(f"celda no numérica: {tok!r}")
    return float(tok.replace(",", "."))


def _day_label(tok: str) -> int | None:
    """'7' -> 7; '31.0' -> 31 (2022 lo imprime así); otro texto -> None."""
    m = re.fullmatch(r"(\d{1,2})(?:\.0)?", tok)
    return int(m.group(1)) if m and 1 <= int(m.group(1)) <= 31 else None


def _tokens(line: str) -> list[tuple[float, str]]:
    """(posición del centro, texto) de cada token de la línea."""
    return [((m.start() + m.end()) / 2, m.group()) for m in re.finditer(r"\S+", line)]


def parse_table(text: str, year: int) -> YearTable:
    """Parsea día × 12 meses y las filas Promedio/Máximo/Mínimo.

    Coma o punto decimal; `-` o celda en blanco = sin dato. Cada valor se asigna a la columna cuyo
    centro (calculado con las filas completas) está más cerca, así las celdas vacías no
    corren las columnas. Un valor que cae en una columna ocupada es error.
    """
    table = YearTable(year=year)
    rows: list[tuple[str, int | None, list[tuple[float, str]]]] = []  # (clave, día, celdas)
    for line in text.splitlines():
        toks = _tokens(line)
        if not toks:
            continue
        head = toks[0][1]
        key = head.lower().replace("á", "a").replace("í", "i")
        day = _day_label(head)
        if day is not None:
            rows.append(("day", day, toks[1:]))
        elif key in ("promedio", "maximo", "minimo"):
            rows.append((key, None, toks[1:]))
    full = [r[2] for r in rows if r[0] == "day" and len(r[2]) == MONTHS]
    if not full:
        raise AnuarioError("no hay filas completas para calibrar las columnas")
    ends = [statistics.median(row[c][0] for row in full) for c in range(MONTHS)]
    summaries: dict[str, list[float | None]] = {}
    seen_days: set[int] = set()
    for key, day, cells in rows:
        slots: list[str | None] = [None] * MONTHS
        for end, tok in cells:
            c = min(range(MONTHS), key=lambda i: abs(ends[i] - end))
            if slots[c] is not None:
                raise AnuarioError(f"dos valores en la misma columna ({key} {day}): {slots[c]!r}, {tok!r}")
            slots[c] = tok
        values = [(_num(t) if t is not None else None, t if t is not None else "") for t in slots]
        if key == "day":
            if day in seen_days:
                raise AnuarioError(f"fila de día {day} repetida")
            seen_days.add(day)
            for m, (v, raw) in enumerate(values, start=1):
                table.cells[(m, day)] = (v, raw)
        else:
            summaries[key] = [v for v, _ in values]
    missing_days = sorted(set(range(1, 32)) - seen_days)
    if missing_days:
        raise AnuarioError(f"faltan filas de días: {missing_days}")
    for key in ("promedio", "maximo", "minimo"):
        if key not in summaries:
            raise AnuarioError(f"falta la fila {key}")
    table.mean, table.maximum, table.minimum = summaries["promedio"], summaries["maximo"], summaries["minimo"]
    return table


def validate_table(table: YearTable) -> list[str]:
    """Devuelve la lista de problemas (vacía = año válido). Nunca lanza."""
    problems: list[str] = []
    for m in range(1, MONTHS + 1):
        dim = calendar.monthrange(table.year, m)[1]
        for d in range(1, 32):
            v, raw = table.cells[(m, d)]
            if d > dim and v is not None:
                problems.append(f"{table.year}-{m:02d}-{d:02d}: valor {raw!r} en un día inexistente")
        vals = [table.cells[(m, d)][0] for d in range(1, dim + 1)]
        vals = [v for v in vals if v is not None]
        if not vals:
            problems.append(f"mes {m}: sin ningún dato")
            continue
        for name, expected, got, tol in (
            ("promedio", table.mean[m - 1], sum(vals) / len(vals), TOL_MEAN),
            ("máximo", table.maximum[m - 1], max(vals), TOL_MAXMIN),
            ("mínimo", table.minimum[m - 1], min(vals), TOL_MAXMIN),
        ):
            if expected is None:
                problems.append(f"mes {m}: {name} del PDF vacío")
            elif abs(expected - got) > tol + 1e-9:
                problems.append(f"mes {m}: {name} PDF={expected} calculado={got:.3f} (tol {tol})")
    return problems


def readings(table: YearTable) -> list[Reading]:
    out = []
    for m in range(1, MONTHS + 1):
        for d in range(1, calendar.monthrange(table.year, m)[1] + 1):
            v, raw = table.cells[(m, d)]
            if v is not None:
                out.append(Reading(date(table.year, m, d), v, raw))
    return out


def station_coordinates_found(pdf_path: Path, omm: str = "86218") -> str | None:
    """Línea de las tablas 2.1/2.2 con las coordenadas de Asunción (None si el anuario no las trae)."""
    from pypdf import PdfReader

    for page in PdfReader(str(pdf_path)).pages[:15]:
        for line in (page.extract_text() or "").splitlines():
            if "Asunci" in line and omm in line and "°" in line.replace("◦", "°"):
                return line.replace("◦", "°")
    return None


# ---- contraste con SIAP (opcional) ----

_ES_MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "setiembre",
              "octubre", "noviembre", "diciembre"]  # fmt: skip


def read_siap_monthly_max(xlsx_path: Path) -> dict[int, list[float | None]]:
    """año -> máximos mensuales (12) de la hoja de datos del indicador 43 de SIAP."""
    import openpyxl

    wb = openpyxl.load_workbook(xlsx_path, data_only=True, read_only=True)
    ws = next(s for s in wb.worksheets if s.title.lower().startswith("datos"))
    years: list[int] = []
    out: dict[int, list[float | None]] = {}
    for row in ws.iter_rows(values_only=True):
        cells = list(row)
        label = str(cells[1]).strip().lower() if len(cells) > 1 and cells[1] is not None else ""
        if (
            not label
            and all(isinstance(c, float) and c > 1900 for c in cells[2:] if c is not None)
            and any(c is not None for c in cells[2:])
        ):
            years = [int(c) for c in cells[2:] if c is not None]
            out = {y: [None] * MONTHS for y in years}
        elif label in _ES_MONTHS and years:
            mi = _ES_MONTHS.index(label)
            for y, c in zip(years, cells[2:], strict=False):
                out[y][mi] = float(c) if isinstance(c, (int, float)) else None
    return out


def compare_siap(table: YearTable, siap: dict[int, list[float | None]]) -> dict:
    """Coincidencias/discrepancias de máximos mensuales (tolerancia 0,01 m). No bloquea."""
    row = siap.get(table.year)
    if row is None:
        return {
            "year": table.year,
            "compared": 0,
            "matches": 0,
            "mismatches": [],
            "note": "año fuera del XLSX",
        }
    matches, mism, compared = 0, [], 0
    for m in range(MONTHS):
        a, s = table.maximum[m], row[m]
        if a is None or s is None:
            continue
        compared += 1
        if abs(a - s) <= TOL_MAXMIN + 1e-9:
            matches += 1
        else:
            mism.append({"month": m + 1, "anuario": a, "siap": s})
    return {"year": table.year, "compared": compared, "matches": matches, "mismatches": mism}
