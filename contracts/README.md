# Contrato de datos publicados (v1)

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
| `rain/{area_id}.json` (+ `rain/{area_id}.csv`) | `rain-series.schema.json` |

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

`rain/{area_id}.json` (S5, 0.5): precipitación diaria **areal** (media en mm/día de las celdas CHIRPS cuyo
centro cae en `bbox`; `cells_used` = celdas con dato ese día). `dataset_version` nombra producto y versión
exactos; `gaps` lista rangos que la fuente no publica (no se interpolan); `limitations` es obligatoria.
El día es el **día UTC** de la fuente (no se desplaza a hora local). CSV: `date,value,unit,cells_used,source_dataset`.
Agregar la ruta es un cambio compatible de v1. El pronóstico Open-Meteo no se publica: lo consulta el
navegador directamente y no tiene contrato propio.
