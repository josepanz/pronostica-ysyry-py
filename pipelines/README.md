# pronostica-pipelines

**Idioma / Language:** [Español](README.md) · [English](README.en.md)

Pipelines que producen `data/published/v1/` (contrato en `../contracts/`). Python ≥ 3.12.

## Instalar y probar
```bash
python -m venv pipelines/.venv
pipelines/.venv/Scripts/pip install -e "pipelines[dev]"   # Linux/macOS: .venv/bin/pip
python -m pytest pipelines      # sin red
ruff check pipelines
```

## Correr (desde la raíz del repo)
```bash
python -m pronostica_pipelines ingest dmh       # nivel del río Asunción (1 solicitud), merge acumulativo
python -m pronostica_pipelines ingest dem       # recorte Copernicus GLO-30 (lee ventana del COG en S3)
python -m pronostica_pipelines ingest hydro-osm # manual: hidrografía OSM (Overpass, 2 consultas; --layer osm-pilot|osm-py-rivers)
python -m pronostica_pipelines ingest chirps    # manual, incremental: lluvia areal CHIRPS v3.0 final + preliminar (config/rain_areas.yml)
python -m pronostica_pipelines ingest catalog   # sources.json, stations.json, events/*.json
python -m pronostica_pipelines ingest all
python -m pronostica_pipelines ingest poi      # semanal: lugares de referencia OSM (1 consulta Overpass; falla suave)
python -m pronostica_pipelines flood zones     # manual: mapas del corredor y defensas (1 consulta Overpass, FABDEM); --offline
```
`python -m pronostica_pipelines evaluate baselines [--station ID]` escribe `evaluation/{estación}.json` (solo evaluación retrospectiva; ver `docs/methodology/forecasting.md`).

Una falla de la fuente (red, HTML distinto) se registra como `failed` en `ingestion/runs.json`, no borra
datos y termina con código 0. Un bug o un artefacto que incumple el contrato lanza excepción (código ≠ 0).

## Qué produce
`series/dmh-2000086218.{json,csv}` · `stations.json` · `sources.json` · `events/1983.json` ·
`hydro/<capa>.{geojson,manifest.json}` · `ingestion/runs.json` · `dem/cop-glo30-<region>.tif` + `dem/manifest.json`. Todo se valida con
`rain/<área>.{json,csv}` (+ `rain/<área>.prelim.{json,csv}`) · `ingestion/runs.json` · `dem/cop-glo30-<region>.tif` + `dem/manifest.json`. Todo se valida con
`jsonschema` antes de escribirse. Configuración en `config/` (regiones, estaciones, fuentes) y
`curated/` (eventos). El HTML crudo queda solo local en `data/raw/` (gitignoreado).

## Limitaciones
- La DMH expone ~15 días: el histórico es el que se acumula desde la primera corrida; sin 1983.
- Ubicación de la estación Asunción **aproximada** (la DMH no publica coordenadas); sin cota de cero de escala.
- DEM: DSM de ~30 m, EGM2008, no es cota de piso. Solo bbox dentro de una tesela de 1°.
- `stations.json` cambia en cada corrida (`last_attempt_at`); `sources.json` conserva `generated_at` si no hay cambios.
- Licencia de la DMH sin verificar (ver `config/sources.yml`).
