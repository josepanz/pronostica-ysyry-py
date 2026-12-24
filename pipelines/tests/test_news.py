"""Recolector de titulares (S30). Feeds sintéticos, sin red."""

from datetime import UTC, datetime
from pathlib import Path

import pytest

from pronostica_pipelines.adapters.news import Source, clean_url, parse_feed, truncate
from pronostica_pipelines.adapters.news import is_relevant as relevant
from pronostica_pipelines.io import read_json, validate
from pronostica_pipelines.news import build_news
from pronostica_pipelines.paths import Paths

pytestmark = pytest.mark.synthetic_fixture

FIX = Path(__file__).parent / "fixtures"
RSS = (FIX / "news_rss_synthetic.xml").read_bytes()
SITEMAP = (FIX / "news_sitemap_synthetic.xml").read_bytes()
NOW = datetime(2026, 12, 23, 18, tzinfo=UTC)
SOURCES = (Source("a", "Medio A", "https://www.medio.example/rss"), Source("b", "Medio B", "https://otro.example/s.xml"))
NO_SLEEP = lambda _s: None  # noqa: E731


def fetcher(pages: dict):
    def fetch(url):
        if url.endswith("/robots.txt"):
            return pages.get(url, (404, b""))
        value = pages[url]
        if isinstance(value, Exception):
            raise value
        return value

    return fetch


def run(tmp_path, pages, now=NOW):
    return build_news(Paths(tmp_path), fetcher(pages), NO_SLEEP, now, SOURCES, log=lambda _m: None)


def both(a=(200, RSS), b=(200, SITEMAP)):
    return {SOURCES[0].url: a, SOURCES[1].url: b}


def latest(tmp_path):
    return read_json(tmp_path / "data/published/v1/news/latest.json")


def test_parse_solo_resumen_del_feed_truncado():
    entries = parse_feed(RSS, "Medio A")
    assert len(entries) == 2  # la nota sin fecha se omite
    first = entries[0]
    assert first.url == "https://www.medio.example/nacionales/rio-882"
    assert len(first.summary) <= 200 and first.summary.endswith("…") and "<" not in first.summary
    assert "TEXTO COMPLETO" not in repr(entries)
    assert entries[1].summary is None


def test_parse_sitemap_de_noticias_y_formato_invalido():
    entries = parse_feed(SITEMAP, "Medio B")
    assert entries[0].published == datetime(2026, 12, 22, 23, tzinfo=UTC) and entries[0].summary is None
    with pytest.raises(ValueError):
        parse_feed(b"<html><body>404</body></html>", "x")
    with pytest.raises(ValueError):
        parse_feed(b"no es xml", "x")
    with pytest.raises(ValueError):
        parse_feed(b'<?xml version="1.0"?><!DOCTYPE a [<!ENTITY b "c">]><rss/>', "x")


def test_tolera_basura_despues_del_cierre():
    assert len(parse_feed(RSS + b"\n<script>x</script>", "x")) == 2


def test_truncado_y_url():
    assert truncate("corto") == "corto"
    cut = truncate("palabra " * 60)
    assert len(cut) <= 200 and cut.endswith("palabra…")
    assert clean_url("HTTP://Sitio.example/a?utm_x=1&id=2#f") == "https://sitio.example/a?id=2"
    assert clean_url("javascript:alert(1)") is None


@pytest.mark.parametrize(
    "title",
    [
        "Río Paraguay ya inundó el Club de Caza y Pesca",
        "Inundaciones obligan a suspender la fiesta de Pilar",
        "Crecida complica la circulación en Asunción",
        "Anegamientos en barrios de Limpio tras la lluvia",
        "Evacúan familias ribereñas",
        "Ñeembucú: el río llega a 9,1 metros",
        "Damnificados por el temporal piden ayuda",
    ],
)
def test_filtro_incluye(title):
    assert relevant(title)


@pytest.mark.parametrize(
    "title",
    [
        "Inundaciones en Bolivia dejan miles de afectados",
        "Río de Janeiro sanciona la tasa turística",
        "La bolsa cierra en baja",
        "ESSAP alerta sobre posible baja presión de agua",
        "Evacúan un edificio por amenaza de bomba",
        "La foto de Messi inunda las redes",
        "Resultados del fútbol de la fecha",
    ],
)
def test_filtro_excluye(title):
    assert not relevant(title)


def test_publica_dedupe_y_contrato(tmp_path):
    result = run(tmp_path, both())
    doc = latest(tmp_path)
    validate("news", doc)
    assert result == {"ok": 2, "failed": 0, "changed": True, "items": 2}
    assert sum("8,82" in i["title"] for i in doc["items"]) == 1  # título casi igual en dos medios
    assert doc["items"] == sorted(doc["items"], key=lambda i: i["published_at"], reverse=True)


def test_sin_cambios_no_reescribe(tmp_path):
    run(tmp_path, both())
    assert run(tmp_path, both(), now=datetime(2026, 12, 23, 20, tzinfo=UTC))["changed"] is False
    assert latest(tmp_path)["updated_at"] == "2026-12-23T18:00:00Z"


def test_fuente_caida_conserva_lo_publicado(tmp_path):
    run(tmp_path, both())
    result = run(tmp_path, both(b=(500, b"")))
    doc = latest(tmp_path)
    assert result["failed"] == 1 and len(doc["items"]) == 2
    assert [s["ok"] for s in doc["sources"]] == [True, False]


def test_todas_caidas_no_toca_el_archivo(tmp_path):
    run(tmp_path, both())
    before = latest(tmp_path)
    result = run(tmp_path, both(a=OSError("timeout"), b=(200, b"<html/>")))
    assert result["ok"] == 0 and result["items"] == 2 and latest(tmp_path) == before


def test_retencion_90_dias(tmp_path):
    run(tmp_path, both())
    run(tmp_path, both(), now=datetime(2027, 6, 1, tzinfo=UTC))
    assert latest(tmp_path)["items"] == []


def test_robots_txt_se_respeta(tmp_path):
    pages = both()
    pages["https://otro.example/robots.txt"] = (200, b"User-agent: *\nDisallow: /\n")
    del pages[SOURCES[1].url]  # si se pidiera igual, el test fallaría
    assert run(tmp_path, pages)["failed"] == 1
