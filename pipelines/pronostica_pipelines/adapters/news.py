"""Titulares de prensa sobre la crecida/bajante del río Paraguay y anegamientos: solo RSS y sitemaps de noticias públicos.

Se guarda ÚNICAMENTE título, medio, fecha, enlace y el resumen breve que traiga el propio feed (≤ 200 caracteres).
Nunca se lee `content:encoded` ni se descarga la página del artículo (derechos de autor). Se respeta robots.txt
(incluido `Crawl-delay`), 1 pedido por fuente y corrida, con pausas. No se usa Google News: su robots.txt
prohíbe `/rss/search`. Ver docs/data-sources/noticias.md.
"""

from __future__ import annotations

import html
import re
import unicodedata
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

USER_AGENT = "PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py)"
TIMEOUT_SECONDS = 30
MAX_BYTES = 5_000_000
SUMMARY_MAX = 200
TITLE_MAX = 300
PAUSE_SECONDS = 2.0


@dataclass(frozen=True)
class Source:
    id: str
    outlet: str
    url: str


SOURCES = (
    Source("abc-nacionales", "ABC Color", "https://www.abc.com.py/arc/outboundfeeds/rss/nacionales/?outputType=xml"),
    Source("abc-del-dia", "ABC Color", "https://www.abc.com.py/arc/outboundfeeds/rss/noticias-del-dia/?outputType=xml"),
    Source("ultimahora", "Última Hora", "https://www.ultimahora.com/news-sitemap-content.xml"),
    Source("lanacion", "La Nación", "https://www.lanacion.com.py/arc/outboundfeeds/rss/?outputType=xml"),
    Source("elnacional", "El Nacional", "https://elnacional.com.py/feed/"),
    Source("megacadena", "Megacadena", "https://megacadena.com.py/feed/"),
    Source("adndigital", "ADN Digital", "https://www.adndigital.com.py/feed/"),
)


@dataclass(frozen=True)
class Entry:
    title: str
    outlet: str
    published: datetime  # UTC
    url: str
    summary: str | None


def clean_text(s: str | None) -> str:
    """Quita etiquetas y entidades HTML y colapsa espacios."""
    if not s:
        return ""
    s = re.sub(r"<[^>]*>", " ", html.unescape(s))
    return " ".join(html.unescape(s).split())


def truncate(s: str, limit: int = SUMMARY_MAX) -> str:
    if len(s) <= limit:
        return s
    cut = s[: limit - 1]
    if " " in cut:
        cut = cut.rsplit(" ", 1)[0]
    return cut.rstrip(" ,;:.") + "…"


def clean_url(url: str) -> str | None:
    """https, sin fragmento ni parámetros de seguimiento. None si no es un enlace web."""
    p = urlsplit(url.strip())
    if p.scheme not in ("http", "https") or not p.netloc:
        return None
    query = [(k, v) for k, v in parse_qsl(p.query) if not (k.startswith("utm_") or k in ("fbclid", "gclid", "outputType"))]
    return urlunsplit(("https", p.netloc.lower(), p.path or "/", urlencode(query), ""))


def _date(text: str | None) -> datetime | None:
    if not text:
        return None
    text = text.strip()
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        try:
            dt = parsedate_to_datetime(text)
        except (ValueError, TypeError):
            return None
    return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt.astimezone(UTC)


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _child(node: ET.Element, *names: str) -> ET.Element | None:
    for name in names:
        for c in node:
            if _local(c.tag) == name:
                return c
    return None


def _text(node: ET.Element, *names: str) -> str:
    c = _child(node, *names)
    return "" if c is None else (c.text or "").strip()


def parse_feed(body: bytes, outlet: str) -> list[Entry]:
    """RSS 2.0, Atom o sitemap de noticias. Lanza ValueError si no es un feed. Entradas sin título/enlace/fecha se omiten."""
    if len(body) > MAX_BYTES:
        raise ValueError("feed demasiado grande")
    if b"<!ENTITY" in body:
        raise ValueError("feed con entidades DTD: se rechaza")
    # Algunos WordPress agregan HTML después del cierre del feed: se corta en la última etiqueta de cierre.
    end = max((body.rfind(tag) + len(tag) for tag in (b"</rss>", b"</feed>", b"</urlset>") if tag in body), default=0)
    try:
        root = ET.fromstring(body[: end or None].lstrip())
    except ET.ParseError as e:
        raise ValueError(f"no es XML válido: {e}") from e
    kind = _local(root.tag)
    if kind == "rss":
        nodes = [n for n in root.iter() if _local(n.tag) == "item"]
    elif kind == "feed":
        nodes = [n for n in root if _local(n.tag) == "entry"]
    elif kind == "urlset":
        nodes = [n for n in root if _local(n.tag) == "url"]
    else:
        raise ValueError(f"formato no reconocido: <{kind}>")
    out: list[Entry] = []
    for n in nodes:
        summary = ""
        if kind == "urlset":
            news = _child(n, "news")
            if news is None:
                continue
            title, link, date = _text(news, "title"), _text(n, "loc"), _text(news, "publication_date")
        elif kind == "feed":
            title = _text(n, "title")
            ln = _child(n, "link")
            link = "" if ln is None else ln.get("href", "")
            date, summary = _text(n, "published", "updated"), _text(n, "summary")
        else:
            title, link, date = _text(n, "title"), _text(n, "link"), _text(n, "pubDate", "date")
            summary = _text(n, "description")  # nunca content:encoded (texto completo)
        title, url, when = clean_text(title), clean_url(link), _date(date)
        if not title or not url or when is None:
            continue
        summary = clean_text(summary)
        # Pie que agrega WordPress a la descripción ("La entrada X se publicó primero en Y" / "[…]").
        summary = re.split(r"\s*(?:La entrada .* se publicó primero|The post .* appeared first)", summary)[0]
        summary = re.sub(r"\s*\[(?:…|\.\.\.)\]\s*$", "…", summary).strip()
        out.append(Entry(truncate(title, TITLE_MAX), outlet, when, url, truncate(summary) if summary else None))
    return out


# ---- filtro de relevancia ----


def fold(s: str) -> str:
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()


_RIVER_PY = re.compile(r"\brio paraguay\b")
_FLOOD = re.compile(
    r"\b(crecidas?|bajante|inundacion(es)?|inunda(n|do|da|dos|das|r)?|anegamientos?|anegad[oa]s?|anega(n|r)?|"
    r"riberen[oa]s?|raudal(es)?|desborde[sn]?|desbordad[oa]s?|nivel(es)? del rio|rio[^.]{0,40}\bmetros)\b"
)
# Solo cuentan si además el texto habla de agua.
_AFFECTED = re.compile(r"\b(damnificad[oa]s?|evacua(n|r|do|da|dos|das|cion|ciones)?|albergues?|refugios?|dmh|annp)\b")
_WATER = re.compile(r"\b(rios?|arroyos?|agua|lluvias?|temporal|crecidas?|raudal(es)?|inunda\w*|aneg\w*|hidrolog\w*)\b")
# Lugares de Paraguay: si aparecen en el título, una mención extranjera no descarta la nota.
_LOCAL = re.compile(
    r"\b(paraguay[oa]?s?|asuncion|alberdi|pilar|concepcion|limpio|banados?|costanera|neembucu|chaco|falcon|villeta|"
    r"lambare|nanawa|luque|villa hayes|mariano roque alonso|san antonio|humaita|rosario|antequera|olimpo|bahia negra|"
    r"central|cordillera|itapua|misiones|amambay|canindeyu|boqueron|alto paraguay|san pedro|tebicuary|ypacarai)\b"
)
_FOREIGN = re.compile(
    r"\b(bolivia\w*|peru\w*|brasil\w*|argentin[oa]s?|chile\w*|uruguay\w*|colombia\w*|venezuela|ecuador|cuba\w*|mexic\w+|"
    r"espana|valencia|europa|eeuu|ee\.uu|estados unidos|texas|china|india|indonesia|tailandia|vietnam|japon|africa|"
    r"filipinas|italia|francia|alemania|rusia|ucrania|buenos aires|rio de janeiro|sao paulo|corrientes|formosa)\b"
)
_NOISE = re.compile(
    r"inundan? (las )?redes|lluvia de (memes|criticas|goles|millones)|inundad[oa]s? de (memes|mensajes|criticas)"
)
_SKIP_SECTIONS = re.compile(r"/(mundo|internacionales?|deportes?|futbol|espectaculos|horoscopo)/")


def is_relevant(title: str, summary: str | None = None, url: str = "") -> bool:
    """Título sobre río Paraguay, crecida/bajante o anegamiento en Paraguay. Ver docs/data-sources/noticias.md."""
    t = fold(title)
    everything = f"{t} {fold(summary or '')}"
    if _NOISE.search(t):
        return False
    if _RIVER_PY.search(t):
        return True
    hit = bool(_FLOOD.search(t)) or bool(_AFFECTED.search(t) and _WATER.search(everything))
    if not hit:
        return False
    if _LOCAL.search(t):
        return True
    return not (_FOREIGN.search(t) or _SKIP_SECTIONS.search(url))
