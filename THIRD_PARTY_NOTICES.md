# Avisos de terceros

**Idioma / Language:** [Español](THIRD_PARTY_NOTICES.md) · [English](THIRD_PARTY_NOTICES.en.md)

Fecha de revisión: **2026-12-20**. Licencias leídas de `apps/web/node_modules/<pkg>/package.json` y de los metadatos instalados en `pipelines/.venv` (`*.dist-info/METADATA`). Las dependencias transitivas no se listan acá.

Las dependencias de `pipelines/` se declaran en [pipelines/pyproject.toml](pipelines/pyproject.toml); las de `apps/web/` en [apps/web/package.json](apps/web/package.json).

## Pipelines (Python)

### Dependencias de ejecución

| Paquete | Licencia |
|---|---|
| httpx | BSD-3-Clause |
| selectolax | MIT |
| rasterio | BSD-3-Clause |
| pyshp | MIT |
| pyproj | MIT |
| shapely | BSD-3-Clause |
| numpy | BSD-3-Clause AND 0BSD AND MIT AND Zlib AND CC0-1.0 (expresión compuesta de sus metadatos) |
| PyYAML | MIT |
| jsonschema | MIT |
| rfc3339-validator | MIT |
| tzdata | Apache-2.0 |
| pypdf | BSD-3-Clause |
| pdfplumber | MIT |
| openpyxl | MIT |
| pystac-client | Apache-2.0 |
| planetary-computer | MIT |

### Dependencias de desarrollo

| Paquete | Licencia |
|---|---|
| pytest | MIT |
| ruff | MIT |

## Web (Node.js / Next.js)

### Dependencias de ejecución

| Paquete | Licencia |
|---|---|
| next | MIT |
| react | MIT |
| react-dom | MIT |
| echarts (Apache ECharts) | Apache-2.0 |
| maplibre-gl (MapLibre GL JS) | BSD-3-Clause |
| geotiff | MIT |
| open-location-code | Apache-2.0 |
| zod | MIT |
| gifenc (codificador GIF, solo en el navegador al exportar la simulación) | MIT |

### Dependencias de desarrollo

| Paquete | Licencia |
|---|---|
| typescript | Apache-2.0 |
| vitest | MIT |
| eslint | MIT |
| eslint-config-next | MIT |
| @types/node | MIT |
| @types/react | MIT |
| @types/react-dom | MIT |

## Datasets y servicios de terceros

No se redistribuyen en el repositorio salvo lo que su licencia permite. El detalle está en [DATA_LICENSES.md](DATA_LICENSES.md).

| Recurso | Licencia |
|---|---|
| DMH (nivel del río, anuarios) | desconocida — pendiente de verificación |
| ANNP (extremos anuales) | desconocida — pendiente de verificación |
| Copernicus DEM GLO-30 | GLO-30 Public (licencia Copernicus/ESA; exige aviso de fuente) |
| Sentinel-1 RTC (Copernicus/ESA; Catalyst; Planetary Computer) | CC-BY-4.0 (campo `license` del STAC); aviso «Contains modified Copernicus Sentinel data» |
| FABDEM V1-2 (Univ. de Bristol; derivado de Copernicus GLO-30) | **CC BY-NC-SA 4.0** (no comercial, compartir igual, atribución): el recorte y el nivel de conexión derivado se redistribuyen bajo la misma licencia |
| Sentinel-2 L2A (Copernicus/ESA; Planetary Computer) | datos Copernicus Sentinel de acceso libre (solo máscaras de agua derivadas para calibrar); aviso «Contains modified Copernicus Sentinel data» |
| JRC Global Surface Water | acceso libre con cita (Pekel et al., 2016); el STAC lo declara `proprietary` (solo validación y máscara derivada) |
| OpenStreetMap (datos) | ODbL 1.0 |
| OpenFreeMap (teselas, mapa base) | ODbL 1.0 (datos © OpenStreetMap contributors) |
| Nominatim (geocodificación) | ODbL 1.0 |
| MADES – SIAGUAPY (cuencas, unidades hidrográficas, red hídrica) | sin licencia explícita; información pública (Ley 5282/2014) con atribución, decisión del dueño 2026-12-20 (ver DATA_LICENSES §9) |
| SIAP — INE | desconocida — pendiente de verificación (no se usa en 0.1) |
| GloFAS v4 vía Open-Meteo Flood API | CC BY 4.0 (uso no comercial de la API gratuita) |
| ANA Brasil (Telemetría/HidroWeb) | sin licencia explícita para estos datos; sitio CC BY-ND 3.0 — pendiente de verificación |
| INA Argentina (Sistema de Alerta) | desconocida — pendiente de verificación |
| Registros de prensa (citas breves) | derechos de cada medio; citas con fuente y URL |

## Mapa base

El mapa base usa teselas de OpenFreeMap (configurable con `NEXT_PUBLIC_MAP_STYLE_URL`). Atribución visible: © OpenStreetMap contributors.

## S20 — datos y métodos añadidos
- Open-Meteo (pronóstico de lluvia a 16 días, consultado desde el navegador y por el aviso diario): CC BY 4.0, «Weather data by Open-Meteo.com».
- CHIRPS v3.0 mensual (lluvia areal de la cuenca alta; análisis `analyze outlook-rain`): ver DATA_LICENSES §8.
- OpenStreetMap (índice de lugares de Paraguay `places/index.json`, S27): © colaboradores de OpenStreetMap, ODbL 1.0.
- OpenStreetMap (drenes, zanjas y alcantarillas, capa `osm-pilot-drainage`): © colaboradores de OpenStreetMap, ODbL 1.0.
- Barnes, Lehman y Mulla (2014), *Priority-Flood*, Computers & Geosciences 62: algoritmo implementado de forma propia (sin código de terceros).

## S18 — datos añadidos
- MADES – SIAGUAPY (capas `siaguapy-unidades`, `siaguapy-cuencas`, `siaguapy-hidro-pilot`): Ministerio del Ambiente y Desarrollo Sostenible, Paraguay; red hídrica del Servicio Geográfico Militar vía INE (2022, preliminar). Sin licencia explícita: se usa como información pública (Ley 5282/2014) con atribución. Ver `DATA_LICENSES.md` §9 y `docs/data-sources/siaguapy.md`.

## S23 — datos añadidos
- Estaciones meteorológicas automáticas (EMAS) de la DMH (`emas/data.json` y listado «Precipitación Acumulada»): licencia desconocida — pendiente de verificación; atribución a la DMH. Ver DATA_LICENSES §14.
- OpenStreetMap (lugares de referencia, costaneras/terraplenes/muros, S28): © colaboradores de OpenStreetMap, ODbL 1.0.
- Sentinel-2 y JRC Global Surface Water (contraste manual de las zonas, S28): datos de Copernicus / CE JRC; no se redistribuyen.
