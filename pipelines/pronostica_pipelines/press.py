"""Registros periodísticos de nivel del río (curados a mano): `curated/press_levels.yml` → `press/{station_id}.json`.

Calidad `press`, menor que la de la DMH: se publican en un archivo APARTE y nunca se mezclan con la serie DMH.
`--verify` re-descarga cada URL (1 solicitud por URL, pausa de 2 s) y marca si la cita aparece textual.
"""

from __future__ import annotations

import html
import re
import time
import unicodedata
from collections.abc import Callable
from datetime import UTC, datetime

import httpx
import yaml

from .io import read_json, write_validated
from .paths import CURATED_DIR, Paths

USER_AGENT = "PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py)"
STATIONS = {  # nombre en la nota → id publicado en stations.json
    "Asunción": "dmh-2000086218", "Concepción": "dmh-2000086134", "Fuerte Olimpo": "dmh-2000086010",
    "Alberdi": "dmh-2000086254", "Bahía Negra": "dmh-2000086033", "Pilar": "dmh-2000086255",
    "Rosario": "dmh-2000086183", "Villeta": "dmh-2000086211", "Humaitá": "dmh-2000086252",
}  # fmt: skip
METHOD = (
    "Búsqueda manual en medios paraguayos (ABC Color, Hoy, La Nación, RDN, Revista Plus y otros). Cada registro es una cifra "
    "leída en una página web con su fecha de publicación, la oración citada y la URL. Las páginas se leyeron a través de una "
    "herramienta que las resume (modelo intermedio): por eso `quote_verified` indica si la cita se encontró textual en el "
    "HTML descargado por este proyecto. `date_inferred` = el texto dice «hoy», «este lunes», etc. y la fecha de la lectura "
    "se dedujo de la fecha de publicación."
)
LIMITATIONS = [
    "Calidad `press`: cifras de segunda mano (los medios citan a la DMH, la ANNP u otras fuentes) sin control de calidad; no reemplazan ni corrigen la serie DMH.",  # noqa: E501
    "Muestreo irregular (no diario): meses sin registros no implican que no hubo datos, sino que no se encontró nota.",
    "La estación puede ser el «puerto» o la «bahía» y no la regla de la DMH: posible diferencia de cero de escala.",
    "Registros curados a mano: pueden contener errores de transcripción; `quote_verified` ayuda a detectarlos.",
]


def load_records() -> list[dict]:
    return yaml.safe_load((CURATED_DIR / "press_levels.yml").read_text("utf-8"))["records"]


def _norm(s: str) -> str:
    s = html.unescape(re.sub(r"<[^>]+>", " ", s))
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"\s+", " ", s)


def check_quote(page_html: str, quote: str) -> bool:
    page = _norm(page_html)
    q = _norm(quote).strip(" .…\"'")
    return bool(q) and q in page


def fetch(url: str) -> str:
    r = httpx.get(url, headers={"User-Agent": USER_AGENT}, timeout=30, follow_redirects=True)
    r.raise_for_status()
    return r.text


def build_press(
    paths: Paths,
    records: list[dict] | None = None,
    verify: bool = False,
    fetcher: Callable[[str], str] = fetch,
    sleep: Callable[[float], None] = time.sleep,
    today: str | None = None,
) -> dict[str, int]:
    recs = load_records() if records is None else records
    today = today or datetime.now(UTC).date().isoformat()
    verdicts: dict[str, bool | None] = {}
    if verify:
        pages: dict[str, str | None] = {}
        for r in recs:
            if r["url"] not in pages:
                if pages:
                    sleep(2.0)
                try:
                    pages[r["url"]] = fetcher(r["url"])
                except Exception:  # noqa: BLE001 - página caída/bloqueada: queda sin verificar, no inventa
                    pages[r["url"]] = None
        for i, r in enumerate(recs):
            p = pages[r["url"]]
            verdicts[i] = None if p is None else check_quote(p, r["quote"])
    out: dict[str, list[dict]] = {}
    for i, r in enumerate(recs):
        sid = STATIONS[r["station"]]
        prev = None
        out.setdefault(sid, []).append({
            "reading_date": r["reading_date"], "level_m": float(r["level_m"]), "quote": r["quote"], "url": r["url"],
            "published_date": r["published_date"], "outlet": r["outlet"], "date_inferred": bool(r.get("date_inferred", False)),
            "notes": r.get("notes"), "quote_verified": verdicts.get(i, prev),
        })  # fmt: skip
    counts = {}
    for sid, items in out.items():
        name = next(k for k, v in STATIONS.items() if v == sid)
        path = paths.published / "press" / f"{sid}.json"
        prev_doc = read_json(path)
        if not verify and prev_doc:  # conserva verificaciones previas de registros idénticos
            old = {(x["reading_date"], x["url"], x["quote"]): x["quote_verified"] for x in prev_doc["records"]}
            for x in items:
                x["quote_verified"] = old.get((x["reading_date"], x["url"], x["quote"]))
        items.sort(key=lambda x: (x["reading_date"], x["url"]))
        verified_on = today if verify else (prev_doc or {}).get("verified_on")
        write_validated(path, "press-levels", {
            "station_id": sid, "station_name": name, "quality": "press", "unit": "m", "compiled_on": "2026-12-20",
            "method": METHOD, "records": items, "limitations": LIMITATIONS, "verified_on": verified_on,
        })  # fmt: skip
        counts[sid] = len(items)
    return counts
