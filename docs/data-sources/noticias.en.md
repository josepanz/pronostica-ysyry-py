# Press headlines («Qué dice la prensa», "What the press says", S30)

**Idioma / Language:** [Español](noticias.md) · [English](noticias.en.md)

Automatic collector of headlines about the rise or fall of the Paraguay River and about waterlogging. No accounts or
keys. Command: `python -m pronostica_pipelines ingest news`; it runs by itself in `.github/workflows/news.yml`
(4 times a day). Output: `data/published/v1/news/latest.json` (contract `contracts/news.schema.json`).

## What is stored and what is not

What is stored is **title, outlet, publication date, link to the original article** and, if the feed itself provides it, its
short summary truncated to 200 characters. The text of the articles is **not** copied (`content:encoded` is not read and the
page is not downloaded), nor are images or authors. Headlines are not verified or used as level data, and they do not
enter any model.

## Sources (verified on 2026-12-23)

| Outlet | Feed |
|---|---|
| ABC Color | «Nacionales» and «Noticias del día» RSS (`/arc/outboundfeeds/rss/…?outputType=xml`, announced in its robots.txt) |
| Última Hora | news sitemap `news-sitemap-content.xml` (robots.txt asks for `Crawl-delay: 10`) |
| La Nación | RSS `/arc/outboundfeeds/rss/?outputType=xml` |
| El Nacional | RSS `/feed/` |
| Megacadena | RSS `/feed/` |
| ADN Digital | RSS `/feed/` |

Discarded in that verification:

- **Google News RSS**: responds, but its `robots.txt` disallows `/rss/search`.
- **Hoy**: `/feed` responds with articles from 2023 (abandoned); it publishes no news sitemap.
- **Agencia IP**: `/ip/feed/` responds, but with no entries since August 2026.
- **Ñandutí, RDN, NPY, Paraguay.com**: no feed was found (404 or HTML).

## Courtesy and failures

One request per feed and one for `robots.txt` per site on each run, with pauses of 2 s or the `Crawl-delay` the site
asks for; identifiable `User-Agent`; 30 s timeouts. If one source fails, the others continue and what was published is
kept (`sources[].ok = false`); if all of them fail, the file is not touched.

## Filtering, duplicates and retention

- Keyword filter on the **title** (`adapters/news.py::is_relevant`): «río Paraguay» (Paraguay River), crecida (river rise), bajante (low water),
  inundación (flood), anegamiento (waterlogging), raudal (street torrent), ribereños (riverside residents), nivel del río (river level); damnificados (victims), evacuados (evacuees), albergues (shelters), DMH or ANNP only if the
  text also talks about water or rain. Items about other countries and the world/sports/entertainment sections are discarded,
  unless the title names a place in Paraguay. It is a simple filter: it may let through or miss articles.
- Duplicates: same canonical URL, or a nearly identical title with the same figures and no more than 3 days apart.
- 90 days are retained, and at most 200 headlines.

If an outlet asks for its headlines to be removed, its entry in `SOURCES` and its records in the JSON are deleted.
