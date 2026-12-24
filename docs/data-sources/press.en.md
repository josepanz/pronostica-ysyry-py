# Press records of the river level (S14)

**Idioma / Language:** [Español](press.md) · [English](press.en.md)

> Quality **`press`**: lower than DMH. These are second-hand figures that help see what happened in the 2026 official data gap (January to 2026-12-05); they do not replace or correct any DMH observation and are published in a separate file.

## Method

1. Manual search in Paraguayan outlets (ABC Color, Hoy, La Nación, RDN, Revista Plus, Prensa Mercosur) for 2026 articles with the level of the Paraguay River at Asunción and other stations.
2. Each record is saved in [`pipelines/curated/press_levels.yml`](../../pipelines/curated/press_levels.yml) with: reading date, station, level (m), **quoted sentence**, URL, publication date, outlet, `date_inferred` (if the text said «hoy» ("today") or «este lunes» ("this Monday") and the date was deduced from the publication date) and notes.
3. `python -m pronostica_pipelines ingest press` validates and publishes `data/published/v1/press/{station_id}.json` (contract [`press-levels`](../../contracts/press-levels.schema.json)); with `--verify` it downloads each URL (1 request per URL, 2 s pause, project User-Agent) and sets `quote_verified: true` if the quote appears verbatim in the HTML (comparison ignoring accents, capitalization and tags), `false` if not, `null` if the page could not be downloaded.
4. The web (page of each station with a GloFAS point) shows them as violet circles (hollow if the quote could not be verified) with the table of quotes.

## Limits (read before using)

- The pages were read with a tool that summarizes them (an intermediate model), not with the raw HTML. That is why several quotes are fragments of the sentence or reconstructions. **`quote_verified` is the safeguard**: of 61 records, 43 were found verbatim and 18 were not (these are usually reformatted lists, fragments or pages with text assembled by JavaScript); they are published all the same, flagged.
- **Check against DMH**: 25 of the 61 records fall on dates where DMH already has a published datum (since 2026-12-05); all 25 match the DMH series exactly (including those among the 18 unverified ones), which supports the transcription but says nothing about the dates without DMH.
- Irregular sampling: months without records do not mean there was no datum, only that no article was found. **January and March have none** (there were 2 searches per month, with and without a domain filter). Última Hora returned articles from other years and La Nación gave HTTP 403; no articles were found from IP Agencia, NPY or Unicanal.
- The outlets cite DMH, ANNP or other sources; some speak of the «puerto» ("port") or «bahía» ("bay") of Asunción, with a possible difference in gauge zero with respect to the DMH gauge.
- Hand-curated records: they may contain transcription errors.
- Rights: they are brief quotes with source and link; the text of the articles belongs to each outlet and is not redistributed in full.

## Coverage (records per month of the reading, 61 in total)

| Month (2026) | Records (all stations) | With verified quote | Distinct days at Asunción |
|---|---|---|---|
| January | 0 | 0 | 0 |
| February | 7 | 4 | 2 |
| March | 0 | 0 | 0 |
| April | 4 | 3 | 4 |
| May | 2 | 1 | 2 |
| June | 1 | 1 | 1 |
| July | 4 | 2 | 3 |
| August | 2 | 2 | 2 |
| September | 4 | 1 | 2 |
| October | 4 | 3 | 4 |
| November | 7 | 6 | 4 |
| December | 26 | 20 | 8 |

By station: Asunción 32, Concepción 7, Fuerte Olimpo 5, Alberdi 4, Bahía Negra 3, Pilar 3, Rosario 3, Villeta 3, Humaitá 1.

Inferred dates (`date_inferred: true`): they were resolved with the publication date, and the day of the week was verified against the 2026 calendar. Readings with an ambiguous date were discarded.

## How to add records

Edit `press_levels.yml` (only figures read on a page, with the exact sentence) and run `ingest press --verify`.
