# Registros periodísticos del nivel del río (S14)

> Calidad **`press`**: menor que la DMH. Son cifras de segunda mano que sirven para ver qué pasó en el hueco de datos oficiales de 2026 (enero a 2026-12-05); no reemplazan ni corrigen ninguna observación DMH y se publican en un archivo aparte.

## Método

1. Búsqueda manual en medios paraguayos (ABC Color, Hoy, La Nación, RDN, Revista Plus, Prensa Mercosur) de notas de 2026 con el nivel del río Paraguay en Asunción y otras estaciones.
2. Cada registro se guarda en [`pipelines/curated/press_levels.yml`](../../pipelines/curated/press_levels.yml) con: fecha de la lectura, estación, nivel (m), **oración citada**, URL, fecha de publicación, medio, `date_inferred` (si el texto decía «hoy» o «este lunes» y la fecha se dedujo de la de publicación) y notas.
3. `python -m pronostica_pipelines ingest press` valida y publica `data/published/v1/press/{station_id}.json` (contrato [`press-levels`](../../contracts/press-levels.schema.json)); con `--verify` descarga cada URL (1 solicitud por URL, 2 s de pausa, User-Agent del proyecto) y marca `quote_verified: true` si la cita aparece textual en el HTML (comparación sin tildes, mayúsculas ni etiquetas), `false` si no, `null` si la página no se pudo bajar.
4. La web (página de cada estación con punto GloFAS) los muestra como círculos violetas (vacíos si la cita no se pudo verificar) con la tabla de citas.

## Límites (leer antes de usar)

- Las páginas se leyeron con una herramienta que las resume (un modelo intermedio), no con el HTML crudo. Por eso varias citas son fragmentos de la oración o reconstrucciones. **`quote_verified` es la salvaguarda**: de 61 registros, 43 se encontraron textuales y 18 no (suelen ser listados reformateados, fragmentos o páginas con el texto armado por JavaScript); se publican igual, marcados.
- **Chequeo contra la DMH**: 25 de los 61 registros caen en fechas donde la DMH ya tiene dato publicado (desde 2026-12-05); los 25 coinciden exactamente con la serie DMH (los de los 18 no verificados incluidos), lo que respalda la transcripción, pero no dice nada sobre las fechas sin DMH.
- Muestreo irregular: los meses sin registros no significan que no hubo dato sino que no se encontró nota. **Enero y marzo no tienen ninguno** (hubo 2 búsquedas por mes con y sin filtro de dominio). Última Hora devolvió notas de otros años y La Nación dio HTTP 403; no se encontraron notas de IP Agencia, NPY ni Unicanal.
- Los medios citan a la DMH, la ANNP u otras fuentes; algunos hablan de «puerto» o «bahía» de Asunción, con posible diferencia de cero de escala respecto de la regla DMH.
- Registros curados a mano: pueden tener errores de transcripción.
- Derechos: son citas breves con fuente y enlace; el texto de las notas es de cada medio y no se redistribuye completo.

## Cobertura (registros por mes de la lectura, 61 en total)

| Mes (2026) | Registros (todas las estaciones) | Con cita verificada | Días distintos en Asunción |
|---|---|---|---|
| Enero | 0 | 0 | 0 |
| Febrero | 7 | 4 | 2 |
| Marzo | 0 | 0 | 0 |
| Abril | 4 | 3 | 4 |
| Mayo | 2 | 1 | 2 |
| Junio | 1 | 1 | 1 |
| Julio | 4 | 2 | 3 |
| Agosto | 2 | 2 | 2 |
| Septiembre | 4 | 1 | 2 |
| Octubre | 4 | 3 | 4 |
| Noviembre | 7 | 6 | 4 |
| Diciembre | 26 | 20 | 8 |

Por estación: Asunción 32, Concepción 7, Fuerte Olimpo 5, Alberdi 4, Bahía Negra 3, Pilar 3, Rosario 3, Villeta 3, Humaitá 1.

Fechas inferidas (`date_inferred: true`): se resolvieron con la fecha de publicación y se verificó el día de la semana contra el calendario 2026. Se descartaron las lecturas con fecha ambigua.

## Cómo agregar registros

Editar `press_levels.yml` (solo cifras leídas en una página, con la oración exacta) y correr `ingest press --verify`.
