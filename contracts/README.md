# Contrato de datos publicados (v1)

**Idioma / Language:** [Español](README.md) · [English](README.en.md)

Los pipelines escriben en `data/published/v1/`; la web los sirve en `<basePath>/data/v1/`; la API
(slice 2) expondrá el mismo contenido en `/api/v1`. Validar con JSON Schema 2020-12.

| Archivo publicado | Schema |
|---|---|
| `sources.json` | `sources.schema.json` |
| `stations.json` | `stations.schema.json` |
| `series/{station_id}.json` (+ `series/{station_id}.csv`) | `series.schema.json` |
| `ingestion/runs.json` | `runs.schema.json` |
| `events/{code}.json` | `event.schema.json` |
| `annual-extremes/{station_id}.json` | `annual-extremes.schema.json` |
| `corrections/{station_id}.json` | `corrections.schema.json` |
| `dem/manifest.json` (+ `dem/*.tif`) | `dem-manifest.schema.json` |
| `hydro/{layer_id}.manifest.json` (+ `hydro/{layer_id}.geojson`) | `hydro-layer.schema.json` |
| `sar/manifest.json` (+ `sar/masks/*.tif`, `sar/permanent-water-*.tif`) | `sar-manifest.schema.json` |
| `sar/flooded-area.json` | `sar-flooded-area.schema.json` |
| `scenarios/manifest.json` (+ `scenarios/connect-level-*.tif`) | `scenario-manifest.schema.json` |
| `scenarios/trend-error-{station_id}.json` | `trend-error.schema.json` |
| `scenarios/water-profile.json` | `water-profile.schema.json` |
| `scenarios/flood-calibration.json` | `flood-calibration.schema.json` |
| `roads/pilot-roads.json` | `pilot-roads.schema.json` |
| `scenarios/zones.json` (+ `connect-level-<zona>.tif`, `protection-*.tif`, `defenses.geojson`) | `flood-zones.schema.json` |
| `scenarios/corridor.json` (+ `corridor-<tramo>.tif`, `dem/corridor-<tramo>.tif`) | `flood-corridor.schema.json` |
| `poi/places.json` | `poi.schema.json` |
| `pluvial/manifest.json` (+ `pluvial/ponding-*.tif`) | `pluvial-manifest.schema.json` |
| `rain/{area_id}.json` (+ `rain/{area_id}.csv`) | `rain-series.schema.json` |
| `rain/{area_id}.prelim.json` (+ `.prelim.csv`) | `rain-series.schema.json` (mismo contrato; `dataset_version` dice «PRELIMINAR») |
| `glofas/{point_id}.json` | `glofas-series.schema.json` |
| `glofas/{point_id}.forecast.json` | `glofas-forecast.schema.json` |
| `outlook/{station_id}.json` | `outlook.schema.json` |
| `outlook/{station_id}.evaluation.json` | `outlook-evaluation.schema.json` |
| `evaluation-exog/{station_id}.json` | `exog-evaluation.schema.json` |
| `outlook/{station_id}.history.json` | `outlook-history.schema.json` |
| `outlook/{station_id}.reconstructed.json` | `reconstructed-series.schema.json` |
| `places/index.json` | `places-index.schema.json` |
| `return-periods/{station_id}.json` | `return-periods.schema.json` |
| `affected/latest.json` | `affected.schema.json` |
| `glofas-fit/{station_id}.json` | `glofas-fit.schema.json` |
| `upstream/{id}.json` | `upstream-series.schema.json` |
| `upstream/index.json` | `upstream-index.schema.json` |
| `press/{station_id}.json` | `press-levels.schema.json` |
| `news/latest.json` | `news.schema.json` |
| `emas/stations.json` | `emas-stations.schema.json` |
| `emas/latest.json` | `emas-latest.schema.json` |
| `automaticas/stations.json` | `auto-stations.schema.json` |
| `emas/daily/{año}.json` | `emas-daily.schema.json` |
| `emas/recent.json` | `emas-recent.schema.json` |

Convenciones: fechas `YYYY-MM-DD` (día local de la fuente, `America/Asuncion`), instantes ISO-8601
UTC con `Z`; unidades explícitas; `null` cuando un dato no se conoce (nunca un valor inventado).
CSV de series: UTF-8, separador `,`, columnas `date,value,unit,quality,source_dataset`.
Cambios incompatibles ⇒ `v2/`, nunca editar `v1` en sitio.

`annual-extremes/{station_id}.json`: máximos y mínimos anuales (m) transcritos a mano desde un gráfico
publicado (ver `transcription`, `source_image_url`, `evidence_sha256` y `notes`). No trae fechas de los
extremos; `partial_until` marca el año incompleto. Agregar una ruta nueva es un cambio compatible de v1.

`corrections/{station_id}.json`: correcciones manuales documentadas que están aplicadas en la serie
publicada (motivo, evidencia con título y URL, quién y cuándo la decidió). La observación corregida
figura en `series/` con `quality: "estimated"` y `raw_value` = texto original de la fuente; el
archivo existe solo si la estación tiene al menos una corrección aplicada. Agregar la ruta es un
cambio compatible de v1.

S4 (todas las estaciones convencionales DMH) no cambia contratos: `series.source_dataset` de las
observaciones diarias DMH sigue siendo `dmh-nivel-rio-convencional`; `runs.dataset` distingue la
estación (`dmh-convencional-<código>`); `stations[].location` es `null` si la fuente oficial no
publica coordenadas; `quality: "suspect"` sigue la regla de `docs/data-sources/quality.md`.
`runs.json` conserva como máximo 5 corridas por `dataset` (tope del contrato: 200).

`hydro/{layer_id}.manifest.json`: manifest de una capa hidrográfica con la consulta exacta, fecha de
extracción, licencia/atribución, conteo, bbox, tolerancia de simplificación (m) y archivos con `sha256` y
`bytes`. El GeoJSON (`FeatureCollection`, WGS84, coordenadas a 5 decimales) trae por entidad
`properties: {id, kind, name?}` con `kind` ∈ `river|stream|canal|drain|ditch|water`. Capas actuales:
`osm-pilot` (detalle, bbox piloto, ≤5 MB) y `osm-py-rivers` (solo ríos de Paraguay, ≤3 MB). Agregar las
rutas es un cambio compatible de v1 (no altera ningún schema existente).

`evaluation/{station_id}.json` (`evaluation.schema.json`, slice 0.5): evaluación **retrospectiva** de
baselines de nivel (persistencia, persistencia con tendencia, media móvil, Ridge con rezagos, AR, HistGradientBoosting)
a 1–7 días. **No es un pronóstico operativo** y no se publica ninguno. Rolling-origin con reentrenamiento mensual y
train expandible; hiperparámetros y escaladores solo dentro del train de cada fold; `test_period` (2025 completo) se
reporta aparte (`metrics[].period = "test"`). `metrics`: MAE/RMSE/bias en metros (`bias = pred − observado`), `mase` =
MAE del modelo ÷ MAE de la persistencia en las mismas filas, `n` = pares origen–horizonte, `coverage_p10_p90` = fracción
de observaciones dentro del intervalo empírico de residuos (nominal 0,80). `subset`: `crecida` = nivel en el origen ≥
P90 del train del fold; `normal` = el resto. `skipped_origins` cuenta lo omitido por huecos (nunca se interpola).
`conclusion_text` lo genera el código con reglas fijas desde los números. Agregar la ruta es un cambio compatible de v1.

`rain/{area_id}.json` (S5, 0.5): precipitación diaria **areal** (media en mm/día de las celdas CHIRPS cuyo
centro cae en `bbox`; `cells_used` = celdas con dato ese día). `dataset_version` nombra producto y versión
exactos; `gaps` lista rangos que la fuente no publica (no se interpolan); `limitations` es obligatoria.
El día es el **día UTC** de la fuente (no se desplaza a hora local). CSV: `date,value,unit,cells_used,source_dataset`.
Agregar la ruta es un cambio compatible de v1. El pronóstico Open-Meteo no se publica: lo consulta el
navegador directamente y no tiene contrato propio.

`sar/` (S15, agua observada por radar Sentinel-1): `flooded-area.json` trae un registro por pasada sobre el área piloto
(`status` = `ok` si cubre ≥ 95 % del área, `partial` si es una franja, `low_coverage` si no sirve) con umbral dB (Otsu
crudo y aplicado, `threshold_clamped`), `flooded_km2` (agua fuera del cauce permanente), `channel_water_km2`,
concordancia con JRC (`jrc_precision`, `jrc_recall`), `level_m` (nivel DMH Asunción del mismo día local, `null` si no
hay) y `mask` (ruta o `null`). `manifest.json` indexa las máscaras publicadas (`reason` = `evento` | `pico-nivel` |
`pico-area-sar`, con `sha256`/`bytes`), la fuente/licencia/atribución, el método, la validación calculada y las
limitaciones. Máscaras COG `uint8` en la grilla del DEM (EPSG:4326, 1440×1260): 0 sin agua · 1 agua fuera del cauce ·
2 agua en el cauce permanente · 255 sin dato. Rotular siempre «observado por satélite (radar), estimación automática,
puede fallar». Agregar la ruta es un cambio compatible de v1.
S14 (fuentes hidrológicas complementarias; todas son rutas nuevas ⇒ cambio compatible de v1):

- `glofas/{point_id}.json`: caudal diario **modelado** (m³/s) de GloFAS v4 vía Open-Meteo, `kind: "modelado"` siempre. `reanalysis` (`consolidated_v4`) y `operational` (`forecast_v4` archivado) son arreglos de filas `[fecha, caudal]` (los días sin dato se omiten); `grid` es la celda realmente usada (la API ajusta a su grilla de ~5 km) y `selection_note` explica la elección. `glofas/{point_id}.forecast.json`: cuantiles del ensamble de 50 miembros, `columns` fija el orden `[date, control, mean, p10, p25, p50, p75, p90, min, max]`; se reemplaza en cada corrida diaria.
- `glofas-fit/{station_id}.json`: **evaluación** (no pronóstico) de la relación caudal GloFAS ↔ nivel DMH en el solapamiento: correlaciones, mejor rezago, ajuste isotónico (nudos `discharge_m3s` → `level_m`), error en metros con corte temporal 50/50, desglose por tramo y `verdict` generado por el código con reglas fijas.
- `upstream/{id}.json`: nivel **observado** de estaciones aguas arriba/vecinas (ANA Brasil, INA Argentina) como filas `[fecha, nivel_m, calidad]`; `qualities` explica cada código (`c` consistido ANA, `b` bruto ANA, `t` media diaria de telemetría ANA, `o` lectura INA). `datum_note`: el cero de escala es local y **no** es comparable con la DMH. `upstream/index.json` lista las estaciones publicadas.
- `press/{station_id}.json`: niveles citados por la prensa en 2026 (`quality: "press"`, menor que la DMH), cada uno con oración citada, URL, medio, fecha de publicación y `quote_verified` (la cita se encontró textual en la página). Es una serie **aparte**: nunca se mezcla con `series/`.

S35 (fuentes externas, experimental; todo en `external/`): `summary.json` (`external-summary`, lo que lee la web), `glofas-seasonal.json` (`external-seasonal-discharge`), `era5land.json` y `seas5.json` (`external-basin-monthly`), `imerg.json` (`external-rain-daily`), `swot.json` (`external-swot`), `water.json` (`external-water-extent`), `evaluation.json` (`external-evaluation`) y `ana/{id}.json` (`upstream-series`). Cada archivo aparece solo si su fuente respondió. `sources.json` suma los campos opcionales `kind`, `frequency` y `requires_account`.
