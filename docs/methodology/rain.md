# Metodología — lluvia (0.5)

**Idioma / Language:** [Español](rain.md) · [English](rain.en.md)

## Lluvia histórica: CHIRPS v3.0 (publicada)
- **Producto**: CHIRPS v3.0 *final*, variante **`rnl`** (reparto diario con ERA5), diario, 0,05° (~5 km), en
  `data.chc.ucsb.edu/products/CHIRPS/v3.0/daily/final/rnl/{año}/chirps-v3.0.rnl.{año}.{mm}.{dd}.tif`.
  Reemplaza a v2.0 (la fuente la retira tras dic-2026; migración S8, 2026-12-20).
- **Formato verificado** (2026-12-20): GeoTIFF global 7200×2400 (60°N–60°S), float32, LZW, **por franjas de una
  fila, sin tiles ni overviews: NO es COG**. Como cada fila es una franja independiente, leer las 7 filas del
  bbox por HTTP range (`/vsicurl`) baja solo esas franjas (~100 KB/día, ~2 s) en vez de ~12 MB/día (≈ 26 GB para
  2021–hoy). Origen (−180, 60), celda 0,05°.
- **Por qué `rnl` y no `sat`**: ambas parten del *mismo* total de pentada de CHIRPS y solo difieren en cómo lo
  reparten entre los 5 días (ERA5 vs IMERG Late V07); el CHC no recomienda una (README diario). Se eligió `rnl`
  porque usa la misma fuente de reparto en todo el período (1981→hoy; `sat` empieza en 1998 y depende de IMERG)
  y da una serie temporalmente consistente; `sat` conserva más variabilidad fina pero no es independiente de
  `rnl`. Sensibilidad medida en el área piloto: ver «Sensibilidad rnl vs sat» más abajo.
- **Latencia**: el final de un mes llega ~2 semanas después (final 2026 llega hasta el 2026-11-30 a 2026-12-20).
  El **preliminar** (`daily/prelim/sat`, siempre IMERG) llega ~2 días después de cada pentada.
- **Preliminar**: se publica **aparte**, en `rain/{area}.prelim.json/.csv` (mismo contrato `rain-series`,
  `dataset_version` = «CHIRPS v3.0 PRELIMINAR (sat, IMERG)… será reemplazado por el final»), solo con los días
  posteriores al último día final, y cada vez que el final los alcanza se descartan. Nunca se mezcla con la
  serie final (otro método de reparto y sin el control de calidad final). La web grafica solo la serie final.
  En la base se carga con su propio `dataset_version`.
- **Agregación**: media simple de las celdas cuyo centro cae en el bbox del área (`regions.yml`, vía
  `rain_areas.yml`); `cells_used` = celdas con dato. Piloto `gran-asuncion-limpio`: 8×7 = 56 celdas.
- **Fecha**: día UTC de la fuente, sin desplazar a hora de Paraguay (ERA5/IMERG usan el día calendario UTC; las
  estaciones que alimentan la pentada pueden tener otras ventanas de observación).
- **Huecos**: lo que la fuente no publica se declara en `gaps`, nunca se interpola. La serie v3 2021-01-01 →
  2026-11-30 tiene **2160 días, sin huecos** (v2.0 tenía 1946 días y un hueco abr–may 2026). Preliminar: 15 días
  (2026-12-01 → 2026-12-15).
- **Qué NO es**: no es lluvia puntual ni medición de pluviómetro. CHIRPS es esencialmente un producto de
  pentada/mes; el diario no es independiente (reparte la pentada con ERA5) y, si ERA5 da cero en la pentada,
  el total se reparte parejo entre sus días (rachas húmedas artificiales). Extremos diarios, inicio de lluvias
  y rachas secas pueden diferir mucho entre `rnl` y `sat`. Correlación con el nivel del río no implica causalidad.
- **Licencia/cita**: la página oficial (chc.ucsb.edu/data/chirps3) dice dominio público (CC0) y CC BY 4.0; se
  atribuye. Funk et al. (2026), Sci. Data 13, 718, doi:10.1038/s41597-026-07096-4; datos doi:10.15780/G2JQ0P.
- **Comando**: `python -m pronostica_pipelines ingest chirps` (manual, incremental: serie final y luego
  preliminar; reintenta solo días faltantes). Máx. 3 solicitudes simultáneas con pausa de 0,5 s (la fuente
  responde 429 si se abusa); User-Agent identificable. Una serie ya publicada con otro `dataset_version`
  (p. ej. v2.0) no se reutiliza: se reconstruye entera. La carga completa 2021→2026 tardó ~35 min.

### Comparación v2.0 vs v3.0 (días comunes, 1946: 2021-01-01 → 2026-06-30, área `gran-asuncion-limpio`)

La serie v2.0 se tomó de la que estaba publicada antes de la migración (mismas celdas y mismo método de media).

| Año | Días comunes | Total v2.0 (mm) | Total v3.0 (mm) | v3/v2 | Días ≥ 1 mm v2 | Días ≥ 1 mm v3 |
|---|---|---|---|---|---|---|
| 2021 | 365 | 1153,8 | 1122,7 | 0,973 | 81 | 106 |
| 2022 | 365 | 1404,7 | 1188,6 | 0,846 | 85 | 106 |
| 2023 | 365 | 1494,5 | 1344,6 | 0,900 | 101 | 129 |
| 2024 | 366 | 1198,7 | 1096,2 | 0,914 | 94 | 100 |
| 2025 | 365 | 1193,4 | 1314,2 | 1,101 | 102 | 124 |
| 2026 (a 30-jun) | 120 | 433,4 | 449,9 | 1,038 | 36 | 38 |
| **Total** | 1946 | 6878,4 | 6516,0 | 0,947 | 499 | 603 |

- Correlación diaria (Pearson) **0,74**; Spearman 0,65. Sobre totales de 5 días: 0,89; de 30 días: 0,94. Error
  absoluto medio diario 2,6 mm; diferencia media v3 − v2 = −0,19 mm/día. Máximo diario: 77,9 (v2) vs 77,0 mm (v3).
- Lectura: coinciden bastante a escala de pentada/mes y **discrepan a escala diaria**, como se espera de dos
  repartos distintos (CFSv2 vs ERA5) del total de pentada, y de estaciones/correcciones distintas. v3 tiene
  ~21 % más días con ≥ 1 mm. En esta área el total 2021–2026 de v3 es ~5 % menor que el de v2.0 (varía de −15 %
  a +10 % según el año); no se generaliza a otras áreas. No se publica v2.0: v3 es la serie vigente y las dos
  no se mezclan.

### Sensibilidad rnl vs sat

Calculada el 2026-12-20 sobre `gran-asuncion-limpio` con `python -m pronostica_pipelines analyze chirps-sensitivity
--out docs/methodology/rain-sensitivity.json` (código: `pipelines/pronostica_pipelines/sensitivity.py`; tests con series
sintéticas en `pipelines/tests/test_sensitivity.py`). Compara la serie `final/rnl` publicada con la `final/sat` leída de
la fuente con el mismo lector y la misma media areal (56 celdas), sobre los **2160 días comunes** 2021-01-01 → 2026-11-30
(`sat` final existe para todos esos días). Resultado completo: `docs/methodology/rain-sensitivity.json`. Es un solo
área piloto; no se generaliza.

| Medida (rnl vs sat, 2160 días) | Valor |
|---|---|
| Total acumulado rnl / sat | 7401,4 mm / 7401,4 mm (cociente 1,000; por año difieren ≤ 0,1 mm) |
| Total de cada pentada (426 completas) | idéntico: diferencia máxima 0,0 mm; correlación 1,000 |
| Total mensual (71 meses completos) | correlación 1,000 |
| Correlación diaria Pearson / Spearman | 0,806 / 0,715 |
| Error absoluto medio / RMSE diario | 2,10 / 5,46 mm |
| Días ≥ 1 mm: rnl / sat | 683 / 600 (el 86,6 % de los días coincide en seco vs húmedo) |
| Días ≥ 20 mm: rnl / sat / en ambas | 105 / 110 / 68 (147 días ≥ 20 mm en alguna de las dos) |
| Máximo diario rnl / sat | 81,9 / 101,0 mm |

Por año (días ≥ 1 mm rnl / sat): 2021 106/94, 2022 106/91, 2023 129/110, 2024 100/90, 2025 124/115, 2026 (a 30-nov) 118/100.

Lectura:
- Confirma lo esperado por construcción: ambas variantes comparten el total de pentada, así que **totales de 5 días,
  mensuales y anuales son equivalentes**; la elección entre `rnl` y `sat` solo importa a escala diaria.
- A escala diaria **no son intercambiables**: ~13 % de los días cambia de seco a húmedo (o al revés); `sat` tiene
  ~12 % menos días ≥ 1 mm (600 vs 683) y 5 más días ≥ 20 mm, pero solo 68 de los 147 días ≥ 20 mm coinciden en ambas. El máximo
  diario del período es 81,9 mm con `rnl` y 101,0 mm con `sat`. Cualquier umbral diario (extremos, rachas húmedas/secas)
  depende de la variante; por eso no se mezclan en una misma serie y se publica el preliminar aparte.
- No se midió cuál reproduce mejor la lluvia real (no hay pluviómetros de referencia en el repo): solo cuánto difieren.

**Preliminar (`prelim/sat`) vs final**, días donde el preliminar sigue publicado en la fuente (690 días,
2025-01-01 → 2026-11-30; de 699 posibles, 9 no se pudieron leer y se omiten):

| Comparación (690 días) | Corr. diaria Pearson | Total de pentada: corr. / dif. media abs. / dif. máx. | Totales (mm) |
|---|---|---|---|
| `prelim/sat` vs `final/sat` | 0,932 (Spearman 0,995) | 0,914 / 4,65 mm / 52,9 mm | final 2560,3; prelim 2539,7 (cociente 0,992) |
| `prelim/sat` vs `final/rnl` | 0,749 | igual que arriba (mismo total de pentada que `final/sat`) | igual |

Por año, el total del preliminar frente al final: 2025 1297,7 vs 1225,1 mm (+5,9 %); 2026 1242,0 vs 1335,3 mm
(−7,0 %). Es decir, el preliminar puede apartarse varios por ciento del final en el total, y hasta ~53 mm en una pentada;
sus días ≥ 1 mm coinciden con los del final-sat en el 98,1 % de los días. Cuando el final reemplaza al preliminar, los
valores recientes pueden cambiar de forma apreciable; la web ya los rotula como preliminares.

## Pronóstico de lluvia: Open-Meteo (no publicado)
- Lo consulta el **navegador** por punto (`/v1/forecast`, `precipitation_sum`,
  `precipitation_probability_max`, 7 días, `America/Asuncion`), caché en memoria; sin pipeline ni copia en
  el repo. URL configurable con `NEXT_PUBLIC_OPEN_METEO_URL`.
- Se rotula siempre «Pronóstico de lluvia (Open-Meteo) — no es un pronóstico del nivel del río».
- Términos verificados 2026-12-20 (open-meteo.com/en/terms): datos CC BY 4.0 con atribución; API gratuita
  solo para uso no comercial (<10 000 llamadas/día, 5 000/hora, 600/min). Si el proyecto muestra
  publicidad o cobra suscripciones, hay que pasar a plan de pago o autoalojar.
- Si falla, la web lo dice; no hay valores de reemplazo.

## S20 — lluvia pronosticada por lugar y lluvia de la cuenca alta
- **Por lugar** (web, en el navegador): Open-Meteo a 16 días (diaria + horaria) en `/me-llega-el-agua`, en lenguaje simple («jueves: 70 % de probabilidad, ~45 mm»),
  con umbrales de lluvia fuerte generales y no oficiales. Detalle y fuentes en `docs/methodology/pluvial.md`.
- **Resumen en el aviso de Telegram**: una consulta diaria a Open-Meteo para el centro de Gran Asunción; avisa solo con ≥ 20 mm/día o ≥ 7,6 mm/h y ≥ 50 % de probabilidad.
- **Cuenca alta (CHIRPS v3 mensual)**: ver `docs/methodology/seasonal-outlook.md` (análisis `analyze outlook-rain`).

## S21 — lluvia en las pantallas técnicas
- Mismo servicio, umbrales y frases que la vista ciudadana (`lib/citizen/rain.ts` es la única definición; `lib/rain/summary.ts` resume totales y días de lluvia fuerte; `lib/rain/useRainForecast.ts` hace la consulta, con una sola
  petición por lugar y sesión).
- **Ficha del punto de `/mapa`**: 16 días (mm diarios, probabilidad, días de lluvia fuerte marcados) y estado de hondonada. **Estaciones** (`/estaciones/[id]`): 7 días en la ubicación de la estación cuando la fuente publicó
  coordenadas; sin ubicación se muestra una nota y nada más. **`/pronostico`**: contexto de lluvia de Gran Asunción (mismo punto que el aviso de Telegram, −25,28 / −57,63), 16 días.
- En `/pronostico` se aclara que la lluvia local **no es una variable** del pronóstico del nivel (ni de la perspectiva) y se resume sin recalcular el análisis de la cuenca alta (CHIRPS v3 mensual, evaluado y **no integrado**:
  cifras en `docs/methodology/outlook-rain-backtest.json`, explicación en `seasonal-outlook.md`).
- Si Open-Meteo falla (sin red, HTTP ≠ 200, formato inesperado) el bloque lo dice y no muestra valores de reemplazo; la atribución CC BY 4.0 se muestra siempre.

## S23 — lluvia observada por las estaciones automáticas de la DMH
- **Qué es**: lluvia medida (no pronosticada ni estimada por satélite) por las estaciones meteorológicas automáticas (EMAS) de la DMH, acumulada por **día local de Paraguay** (listado «Precipitación Acumulada» de la DMH) y reconsultada cada hora (`emas.yml`). Semántica, evidencia y términos: [docs/data-sources/dmh-emas.md](../data-sources/dmh-emas.md).
- **Qué NO es**: no es lluvia areal (como CHIRPS) ni se compara con ella; una estación mide un punto; no tiene control de calidad; ausente del listado = «sin lluvia registrada» o «sin transmisión». No entra en el pronóstico del nivel del río ni en la perspectiva.
- **Dónde se ve**: `/mapa` (capa «Lluvia observada (estaciones DMH)»: número = lluvia de hoy hasta ahora; gris = no transmite al día), ficha del punto de `/mapa` y `/me-llega-el-agua` («Lluvia medida cerca»), `/pronostico` (medido hoy frente al pronóstico de hoy para Gran Asunción) y el aviso de Telegram (ayer y hoy, estación más cercana al centro de Gran Asunción).
- **Regla de «cerca»**: la estación más cercana a **25 km o menos** (criterio propio) cuya última lectura tenga **menos de 3 horas** (clase `actualizado` del feed de la DMH). Si la más cercana no transmite al día se avisa y no se usa; si no hay ninguna, se dice y no se muestra lluvia medida.
- **Hoy y ayer, no «últimas 24 h»**: la DMH publica totales por día local; no hay lecturas intermedias para armar una ventana móvil exacta. Hoy = 00:00 hasta la última lectura.
- Valores ≥ 150 mm en un día se rotulan «muy alto, sin control de calidad» (criterio propio; el 2026-12-20 una estación figura con 236,2 mm y no se validó).
