# Third-party notices

**Idioma / Language:** [Español](THIRD_PARTY_NOTICES.md) · [English](THIRD_PARTY_NOTICES.en.md)

Review date: **2026-12-20**. Licences read from `apps/web/node_modules/<pkg>/package.json` and from the metadata installed in `pipelines/.venv` (`*.dist-info/METADATA`). Transitive dependencies are not listed here.

The dependencies of `pipelines/` are declared in [pipelines/pyproject.toml](pipelines/pyproject.toml); those of `apps/web/` in [apps/web/package.json](apps/web/package.json).

## Pipelines (Python)

### Runtime dependencies

| Package | Licence |
|---|---|
| httpx | BSD-3-Clause |
| selectolax | MIT |
| rasterio | BSD-3-Clause |
| pyshp | MIT |
| pyproj | MIT |
| shapely | BSD-3-Clause |
| numpy | BSD-3-Clause AND 0BSD AND MIT AND Zlib AND CC0-1.0 (compound expression from its metadata) |
| PyYAML | MIT |
| jsonschema | MIT |
| rfc3339-validator | MIT |
| tzdata | Apache-2.0 |
| pypdf | BSD-3-Clause |
| pdfplumber | MIT |
| openpyxl | MIT |
| pystac-client | Apache-2.0 |
| planetary-computer | MIT |

### Development dependencies

| Package | Licence |
|---|---|
| pytest | MIT |
| ruff | MIT |

## Web (Node.js / Next.js)

### Runtime dependencies

| Package | Licence |
|---|---|
| next | MIT |
| react | MIT |
| react-dom | MIT |
| echarts (Apache ECharts) | Apache-2.0 |
| maplibre-gl (MapLibre GL JS) | BSD-3-Clause |
| geotiff | MIT |
| open-location-code | Apache-2.0 |
| zod | MIT |
| gifenc (GIF encoder, only in the browser when exporting the simulation) | MIT |

### Development dependencies

| Package | Licence |
|---|---|
| typescript | Apache-2.0 |
| vitest | MIT |
| eslint | MIT |
| eslint-config-next | MIT |
| @types/node | MIT |
| @types/react | MIT |
| @types/react-dom | MIT |

## Third-party datasets and services

They are not redistributed in the repository except for what their licence allows. Details are in [DATA_LICENSES.en.md](DATA_LICENSES.en.md).

| Resource | Licence |
|---|---|
| DMH (river level, yearbooks) | unknown — pending verification |
| ANNP (annual extremes) | unknown — pending verification |
| Copernicus DEM GLO-30 | GLO-30 Public (Copernicus/ESA licence; requires source notice) |
| Sentinel-1 RTC (Copernicus/ESA; Catalyst; Planetary Computer) | CC-BY-4.0 (`license` field of the STAC); notice "Contains modified Copernicus Sentinel data" |
| FABDEM V1-2 (Univ. of Bristol; derived from Copernicus GLO-30) | **CC BY-NC-SA 4.0** (non-commercial, share alike, attribution): the clip and the derived connection level are redistributed under the same licence |
| Sentinel-2 L2A (Copernicus/ESA; Planetary Computer) | freely accessible Copernicus Sentinel data (only derived water masks, for calibration); notice "Contains modified Copernicus Sentinel data" |
| JRC Global Surface Water | free access with citation (Pekel et al., 2016); the STAC declares it `proprietary` (only validation and derived mask) |
| OpenStreetMap (data) | ODbL 1.0 |
| OpenFreeMap (tiles, base map) | ODbL 1.0 (data © OpenStreetMap contributors) |
| Nominatim (geocoding) | ODbL 1.0 |
| MADES – SIAGUAPY (basins, hydrographic units, water network) | no explicit licence; public information (Law 5282/2014) with attribution, owner's decision 2026-12-20 (see DATA_LICENSES §9) |
| SIAP — INE | unknown — pending verification (not used in 0.1) |
| GloFAS v4 via Open-Meteo Flood API | CC BY 4.0 (non-commercial use of the free API) |
| ANA Brazil (Telemetry/HidroWeb) | no explicit licence for these data; site CC BY-ND 3.0 — pending verification |
| INA Argentina (Alert System) | unknown — pending verification |
| Press records (brief quotes) | rights of each outlet; quotes with source and URL |

## Base map

The base map uses OpenFreeMap tiles (configurable with `NEXT_PUBLIC_MAP_STYLE_URL`). Visible attribution: © OpenStreetMap contributors.

## S20 — added data and methods
- Open-Meteo (16-day rainfall forecast, queried from the browser and by the daily notice): CC BY 4.0, "Weather data by Open-Meteo.com".
- Monthly CHIRPS v3.0 (areal rainfall of the upper basin; `analyze outlook-rain` analysis): see DATA_LICENSES §8.
- OpenStreetMap (index of places in Paraguay `places/index.json`, S27): © OpenStreetMap contributors, ODbL 1.0.
- OpenStreetMap (drains, ditches and culverts, `osm-pilot-drainage` layer): © OpenStreetMap contributors, ODbL 1.0.
- Barnes, Lehman and Mulla (2014), *Priority-Flood*, Computers & Geosciences 62: algorithm implemented in-house (no third-party code).

## S18 — added data
- MADES – SIAGUAPY (layers `siaguapy-unidades`, `siaguapy-cuencas`, `siaguapy-hidro-pilot`): Ministry of Environment and Sustainable Development, Paraguay; water network from the Military Geographic Service via INE (2022, preliminary). No explicit licence: used as public information (Law 5282/2014) with attribution. See `DATA_LICENSES.md` §9 and `docs/data-sources/siaguapy.md`.

## S23 — added data
- DMH automatic weather stations (EMAS) (`emas/data.json` and the "Precipitación Acumulada" (accumulated precipitation) listing): unknown licence — pending verification; attribution to the DMH. See DATA_LICENSES §14.
- OpenStreetMap (reference places, riverfront roads/embankments/walls, S28): © OpenStreetMap contributors, ODbL 1.0.
- Sentinel-2 and JRC Global Surface Water (manual check of the zones, S28): data from Copernicus / EC JRC; not redistributed.
