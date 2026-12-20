# Metodología — lluvia (0.5)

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
  `rnl`. Pendiente (no hecho): medir la sensibilidad `rnl` vs `sat` en el área piloto.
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

## Pronóstico de lluvia: Open-Meteo (no publicado)
- Lo consulta el **navegador** por punto (`/v1/forecast`, `precipitation_sum`,
  `precipitation_probability_max`, 7 días, `America/Asuncion`), caché en memoria; sin pipeline ni copia en
  el repo. URL configurable con `NEXT_PUBLIC_OPEN_METEO_URL`.
- Se rotula siempre «Pronóstico de lluvia (Open-Meteo) — no es un pronóstico del nivel del río».
- Términos verificados 2026-12-20 (open-meteo.com/en/terms): datos CC BY 4.0 con atribución; API gratuita
  solo para uso no comercial (<10 000 llamadas/día, 5 000/hora, 600/min). Si el proyecto muestra
  publicidad o cobra suscripciones, hay que pasar a plan de pago o autoalojar.
- Si falla, la web lo dice; no hay valores de reemplazo.
