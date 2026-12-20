# Metodología — lluvia (0.5)

## Lluvia histórica: CHIRPS v2.0 (publicada)
- **Producto**: CHIRPS v2.0 *final*, diario, 0,05° (~5 km), COG en
  `data.chc.ucsb.edu/products/CHIRPS/v2.0/global_daily/cogs/p05/`. Elegido porque permite leer **solo las
  celdas del área** por HTTP range (~50 KB/día) en vez de bajar 6,5 MB/día (TIF global ≈ 3,5 MB/día;
  NetCDF anual ≈ 1 GB).
- **Agregación**: media simple de las celdas cuyo centro cae en el bbox del área (`regions.yml`, vía
  `rain_areas.yml`); `cells_used` = celdas con dato (nodata −9999 excluido). Piloto `gran-asuncion-limpio`:
  8×7 = 56 celdas.
- **Fecha**: día UTC de la fuente, sin desplazar a hora de Paraguay.
- **Huecos**: el directorio de la fuente no tiene todos los días (la versión final llega ~3 semanas
  después de cada mes); lo que falta se declara en `gaps`, nunca se interpola.
- **Qué NO es**: no es lluvia puntual ni medición de pluviómetro. CHIRPS es un producto quincenal/mensual
  (satélite + estaciones); el diario reparte el total de la pentada con CFSv2, por lo que extremos diarios
  y rachas de días húmedos pueden ser artefactos. Correlación con el nivel del río no implica causalidad.
- **Vigencia**: la fuente anuncia el retiro de v2.0 tras diciembre de 2026; CHIRPS v3 (`rnl` ERA5 /
  `sat` IMERG) es el reemplazo y requiere migrar el adaptador y revisar la serie.
- **Licencia/cita**: dominio público; citar Funk et al. 2015, doi:10.1038/sdata.2015.66.
- **Comando**: `python -m pronostica_pipelines ingest chirps` (manual, incremental; reintenta solo días
  faltantes). Máx. 4 solicitudes simultáneas con pausa de 0,5 s; User-Agent identificable.

## Pronóstico de lluvia: Open-Meteo (no publicado)
- Lo consulta el **navegador** por punto (`/v1/forecast`, `precipitation_sum`,
  `precipitation_probability_max`, 7 días, `America/Asuncion`), caché en memoria; sin pipeline ni copia en
  el repo. URL configurable con `NEXT_PUBLIC_OPEN_METEO_URL`.
- Se rotula siempre «Pronóstico de lluvia (Open-Meteo) — no es un pronóstico del nivel del río».
- Términos verificados 2026-12-20 (open-meteo.com/en/terms): datos CC BY 4.0 con atribución; API gratuita
  solo para uso no comercial (<10 000 llamadas/día, 5 000/hora, 600/min). Si el proyecto muestra
  publicidad o cobra suscripciones, hay que pasar a plan de pago o autoalojar.
- Si falla, la web lo dice; no hay valores de reemplazo.
