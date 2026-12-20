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
| `dem/manifest.json` (+ `dem/*.tif`) | `dem-manifest.schema.json` |

Convenciones: fechas `YYYY-MM-DD` (día local de la fuente, `America/Asuncion`), instantes ISO-8601
UTC con `Z`; unidades explícitas; `null` cuando un dato no se conoce (nunca un valor inventado).
CSV de series: UTF-8, separador `,`, columnas `date,value,unit,quality,source_dataset`.
Cambios incompatibles ⇒ `v2/`, nunca editar `v1` en sitio.

`annual-extremes/{station_id}.json`: máximos y mínimos anuales (m) transcritos a mano desde un gráfico
publicado (ver `transcription`, `source_image_url`, `evidence_sha256` y `notes`). No trae fechas de los
extremos; `partial_until` marca el año incompleto. Agregar una ruta nueva es un cambio compatible de v1.
