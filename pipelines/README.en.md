# pronostica-pipelines

**Idioma / Language:** [Español](README.md) · [English](README.en.md)

Pipelines that produce `data/published/v1/` (contract in `../contracts/`). Python ≥ 3.12.

## Install and test
```bash
python -m venv pipelines/.venv
pipelines/.venv/Scripts/pip install -e "pipelines[dev]"   # Linux/macOS: .venv/bin/pip
python -m pytest pipelines      # without network
ruff check pipelines
```

## Run (from the repo root)
```bash
python -m pronostica_pipelines ingest dmh       # Asunción river level (1 request), cumulative merge
python -m pronostica_pipelines ingest dem       # Copernicus GLO-30 crop (reads a window of the COG on S3)
python -m pronostica_pipelines ingest hydro-osm # manual: OSM hydrography (Overpass, 2 queries; --layer osm-pilot|osm-py-rivers)
python -m pronostica_pipelines ingest chirps    # manual, incremental: CHIRPS v3.0 areal rain final + preliminary (config/rain_areas.yml)
python -m pronostica_pipelines ingest catalog   # sources.json, stations.json, events/*.json
python -m pronostica_pipelines ingest all
python -m pronostica_pipelines ingest poi      # weekly: OSM reference places (1 Overpass query; soft failure)
python -m pronostica_pipelines flood zones     # manual: corridor and defense maps (1 Overpass query, FABDEM); --offline
```
`python -m pronostica_pipelines evaluate baselines [--station ID]` writes `evaluation/{estación}.json` (retrospective evaluation only; see `docs/methodology/forecasting.md`).

A source failure (network, different HTML) is recorded as `failed` in `ingestion/runs.json`, does not delete
data and exits with code 0. A bug or an artifact that breaks the contract raises an exception (code ≠ 0).

## What it produces
`series/dmh-2000086218.{json,csv}` · `stations.json` · `sources.json` · `events/1983.json` ·
`hydro/<capa>.{geojson,manifest.json}` · `ingestion/runs.json` · `dem/cop-glo30-<region>.tif` + `dem/manifest.json`. Everything is validated with
`rain/<área>.{json,csv}` (+ `rain/<área>.prelim.{json,csv}`) · `ingestion/runs.json` · `dem/cop-glo30-<region>.tif` + `dem/manifest.json`. Everything is validated with
`jsonschema` before being written. Configuration in `config/` (regions, stations, sources) and
`curated/` (events). The raw HTML stays only locally in `data/raw/` (gitignored).

## Limitations
- DMH exposes ~15 days: the history is whatever has accumulated since the first run; without 1983.
- Location of the Asunción station is **approximate** (DMH does not publish coordinates); no gauge zero elevation.
- DEM: DSM of ~30 m, EGM2008, it is not floor elevation. Only bbox within a 1° tile.
- `stations.json` changes on every run (`last_attempt_at`); `sources.json` keeps `generated_at` if there are no changes.
- DMH license unverified (see `config/sources.yml`).
