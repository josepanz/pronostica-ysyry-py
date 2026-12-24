# Titulares de prensa («Qué dice la prensa», S30)

Recolector automático de titulares sobre la crecida o bajante del río Paraguay y los anegamientos. Sin cuentas ni
claves. Comando: `python -m pronostica_pipelines ingest news`; corre solo en `.github/workflows/news.yml`
(4 veces al día). Salida: `data/published/v1/news/latest.json` (contrato `contracts/news.schema.json`).

## Qué se guarda y qué no

Se guarda **título, medio, fecha de publicación, enlace al artículo original** y, si el propio feed lo trae, su
resumen breve truncado a 200 caracteres. **No** se copia el texto de los artículos (no se lee `content:encoded` ni se
descarga la página), ni imágenes, ni autores. Los titulares no se verifican ni se usan como dato de nivel, y no
entran en ningún modelo.

## Fuentes (verificadas el 2026-12-23)

| Medio | Feed |
|---|---|
| ABC Color | RSS «Nacionales» y «Noticias del día» (`/arc/outboundfeeds/rss/…?outputType=xml`, anunciados en su robots.txt) |
| Última Hora | sitemap de noticias `news-sitemap-content.xml` (robots.txt pide `Crawl-delay: 10`) |
| La Nación | RSS `/arc/outboundfeeds/rss/?outputType=xml` |
| El Nacional | RSS `/feed/` |
| Megacadena | RSS `/feed/` |
| ADN Digital | RSS `/feed/` |

Descartadas en esa verificación:

- **Google News RSS**: responde, pero su `robots.txt` prohíbe `/rss/search`.
- **Hoy**: `/feed` responde con notas de 2023 (abandonado); no publica sitemap de noticias.
- **Agencia IP**: `/ip/feed/` responde, pero sin entradas desde agosto de 2026.
- **Ñandutí, RDN, NPY, Paraguay.com**: no se encontró un feed (404 o HTML).

## Cortesía y fallos

Un pedido por feed y uno de `robots.txt` por sitio en cada corrida, con pausas de 2 s o el `Crawl-delay` que pida el
sitio; `User-Agent` identificable; tiempos de espera de 30 s. Si una fuente falla, las demás siguen y lo publicado se
conserva (`sources[].ok = false`); si fallan todas, el archivo no se toca.

## Filtro, duplicados y retención

- Filtro por palabras sobre el **título** (`adapters/news.py::is_relevant`): «río Paraguay», crecida, bajante,
  inundación, anegamiento, raudal, ribereños, nivel del río; damnificados, evacuados, albergues, DMH o ANNP solo si el
  texto además habla de agua o lluvia. Se descarta lo de otros países y las secciones de mundo/deportes/espectáculos,
  salvo que el título nombre un lugar de Paraguay. Es un filtro simple: puede colar o perder notas.
- Duplicados: misma URL canónica, o título casi igual con las mismas cifras y a no más de 3 días.
- Se retienen 90 días y como máximo 200 titulares.

Si un medio pide que se retiren sus titulares, se quita su entrada de `SOURCES` y sus registros del JSON.
