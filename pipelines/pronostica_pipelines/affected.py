"""Familias evacuadas/afectadas (curadas a mano): `curated/affected.yml` → `affected/latest.json`.

Cada cifra es de un balance oficial citado por la prensa o por un organismo, con la oración textual, la URL y la
fecha. NO se extrapola, no se suma y no se completa: si falta un dato, falta. `--verify` re-descarga cada URL
(1 solicitud por URL, pausa de 2 s) y marca si la cita aparece textual.
"""

from __future__ import annotations

import re
import time
from collections.abc import Callable
from datetime import UTC, datetime

import yaml

from .io import read_json, write_validated
from .paths import CURATED_DIR, Paths
from .press import _norm, fetch

METHOD = (
    "Cifras de balances oficiales (Municipalidad de Asunción, Secretaría de Emergencia Nacional, Gobierno) tal como las "
    "citan medios y organismos. Cada registro lleva la oración textual, la URL, el medio y la fecha de publicación. "
    "`as_of` es el día al que corresponde la cifra (`as_of_inferred`: se dedujo del texto o de la publicación). "
    "`quote_verified` indica si la cita se encontró textual en el HTML descargado por este proyecto."
)
LIMITATIONS = [
    "No es un conteo propio: son cifras de segunda mano de balances oficiales; pueden cambiar o corregirse.",
    "Las definiciones difieren: «evacuadas/desplazadas» (salieron de su casa) no es lo mismo que «afectadas» (incluye familias rodeadas de agua que siguen en su casa).",
    "Municipalidad y Gobierno miden distinto y en días distintos: no se suman ni se restan entre sí.",
    "Muestreo irregular: solo hay cifras donde se encontró una nota; no se interpola ni se extrapola.",
    "Una cifra «más de» o «unas» es una cota o una aproximación, y se muestra con esa palabra.",
]


def _norm2(s: str) -> str:
    # El HTML parte el texto en enlaces: «familias </a>, equivalentes» → pegar la puntuación al texto anterior.
    s = _norm(s)
    s = re.sub(r"\s+([,.;:)])", r"\1", s)
    return re.sub(r"\(\s+", "(", s)


def check_quote(page_html: str, quote: str) -> bool:
    q = _norm2(quote).strip(" .…\"'")
    return bool(q) and q in _norm2(page_html)


def load_curated() -> dict:
    return yaml.safe_load((CURATED_DIR / "affected.yml").read_text("utf-8"))


def validate_curated(cur: dict) -> None:
    ids = {m["id"] for m in cur["metrics"]}
    for r in cur["records"]:
        if r["metric"] not in ids:
            raise ValueError(f"métrica desconocida: {r['metric']}")
        if not r["quote"].strip() or not r["url"].startswith("https://"):
            raise ValueError(f"registro sin cita o URL: {r}")
        if r["qualifier"] not in ("exact", "approx", "at_least"):
            raise ValueError(f"qualifier inválido: {r['qualifier']}")
        if r["as_of"] > r["published_date"]:
            raise ValueError(f"as_of posterior a la publicación: {r}")


def build_affected(
    paths: Paths,
    verify: bool = False,
    fetcher: Callable[[str], str] = fetch,
    sleep: Callable[[float], None] = time.sleep,
    now: datetime | None = None,
    curated: dict | None = None,
) -> dict:
    now = now or datetime.now(UTC)
    cur = curated or load_curated()
    validate_curated(cur)
    recs = cur["records"]
    verdicts: dict[int, bool | None] = {}
    if verify:
        pages: dict[str, str | None] = {}
        for r in recs:
            if r["url"] not in pages:
                if pages:
                    sleep(2.0)
                try:
                    pages[r["url"]] = fetcher(r["url"])
                except Exception:  # noqa: BLE001 - página caída: queda sin verificar, no se inventa
                    pages[r["url"]] = None
        for i, r in enumerate(recs):
            p = pages[r["url"]]
            verdicts[i] = None if p is None else check_quote(p, r["quote"])
    path = paths.published / "affected" / "latest.json"
    prev = read_json(path)
    old = {(x["metric"], x["as_of"], x["url"], x["quote"]): x["quote_verified"] for x in (prev or {}).get("records", [])}
    out = []
    for i, r in enumerate(recs):
        key = (r["metric"], r["as_of"], r["url"], r["quote"])
        out.append({
            "metric": r["metric"], "value": int(r["value"]), "qualifier": r["qualifier"], "as_of": r["as_of"],
            "as_of_inferred": bool(r["as_of_inferred"]), "quote": r["quote"], "url": r["url"],
            "published_date": r["published_date"], "outlet": r["outlet"], "notes": r.get("notes"),
            "quote_verified": verdicts[i] if verify else old.get(key),
        })  # fmt: skip
    out.sort(key=lambda x: (x["metric"], x["as_of"], x["url"]))
    verified_on = now.date().isoformat() if verify else (prev or {}).get("verified_on")
    doc = {
        "generated_at": (prev or {}).get("generated_at") if (prev and prev.get("records") == out) else now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "compiled_on": "2026-12-23", "verified_on": verified_on, "method": METHOD,
        "metrics": [dict(m) for m in cur["metrics"]], "records": out, "limitations": LIMITATIONS,
    }  # fmt: skip
    write_validated(path, "affected", doc)
    return doc
