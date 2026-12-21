# Changelog

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/). Versionado según [SemVer](https://semver.org/lang/es/).

## [Unreleased]

Versión 0.1 en curso.

### Added

- S22 retrospectiva: el rango «desde / hasta» de `/me-llega-el-agua` y `/escenarios` puede ir hacia atrás hasta la primera fecha con nivel (Asunción: 1910-01-02, serie reconstruida DMH + Puerto Pilcomayo) y cruzar pasado→futuro; atajos «Hace 1 semana / 1 mes», «Inicio de la crecida (1 oct)» y «Pico 1983/1992/2014/2019»; nivel de fechas pasadas con un solo ayudante (medido DMH → reconstruido ±σ → interpolado → sin dato), respuesta en pasado, fuente `Histórico` en `/escenarios`, ▶ semanal/mensual/trimestral con la fuente de cada cuadro, y agua vista por el satélite ese día (±3 días con máscara publicada) superpuesta al agua simulada. Cabecera de la simulación (rango, fecha mostrada, nivel y fuente, barra de avance) en ambas pantallas y fuente «Combinada» por defecto en `/escenarios`, idéntica a la regla de `/me-llega-el-agua`.
- S18 MADES – SIAGUAPY: comando manual `ingest hydro-siaguapy` (shapefile UTM 21S → GeoJSON WGS84, sha256 de cada ZIP en el manifest) y capas `siaguapy-unidades` (20 unidades hidrográficas), `siaguapy-cuencas` (781 cuencas 2012, Región Oriental) y `siaguapy-hidro-pilot` (365 líneas de la red hídrica del piloto), 1,76 MB en total; panel de capas opcionales en `/mapa` con leyenda, atribución y estado legal; la ficha del punto muestra cuenca, unidad hidrográfica y el curso con nombre más cercano (OSM o MADES, con la fuente del nombre); migración `0004` (`nearest_water` excluye polígonos de cuencas). La fuente no declara licencia ni escala: se usa como información pública (Ley 5282/2014) con atribución por decisión del dueño; Humedales se excluye por la restricción de su metadato. Ver `docs/data-sources/siaguapy.md`.
- S21 cierre de S20: lluvia a 16 días y estado de hondonada en la ficha del punto de `/mapa`, lluvia de 7 días en las estaciones con ubicación y contexto de lluvia de Gran Asunción en `/pronostico` (con la aclaración de que la lluvia local y la de la cuenca alta no entran al pronóstico del nivel); capa opcional «Zonas donde se junta el agua de lluvia» (hondonadas somera/profunda del raster publicado) en `/mapa`, `/me-llega-el-agua` y `/escenarios`, con los drenes de OSM en el mismo panel; módulos `lib/rain/` y `lib/pluvial/`
- S20 lluvia y anegamiento: el mapa de `/me-llega-el-agua` y `/escenarios` dibuja en azul el agua del nivel más probable de la fecha (antes la banda baja casi desaparecía), con el rayado ámbar «podría llegar» (peor caso razonable) visible por defecto y una línea «hoy»; cada lugar responde sí/no para lo más probable y aparte el peor caso; nueva regla 🟢🟡🔴; rango «desde / hasta» con atajos y ▶ que recorre el rango elegido (el enlace lo reproduce); `LocationPicker` único (coordenadas decimales/DMS, enlaces de Google Maps/OSM/Apple Maps, Plus Codes, «usar mi ubicación», marcador arrastrable); lluvia por lugar a 16 días (Open-Meteo); aviso de anegamiento por lluvia con hondonadas del DSM (`pluvial build`, contrato `pluvial-manifest`) y drenes OSM como contexto; aviso de Telegram con lluvia fuerte y perspectiva; análisis `analyze outlook-rain` (la lluvia de la cuenca alta NO entra al modelo: ver `docs/methodology/seasonal-outlook.md`). Ver `docs/methodology/pluvial.md`.
- S16 perspectiva estacional EXPERIMENTAL del nivel de Asunción: serie reconstruida 1910–hoy (DMH + proxy Puerto Pilcomayo con offset por época, prensa como control), siete modelos con backtest rolling-origin 1945–2026, bandas p10/p50/p90 calibradas, selección por horizonte contra persistencia y climatología, `forecast outlook` diario (falla suave) con historial verificado; contratos `reconstructed-series`, `outlook`, `outlook-evaluation`, `outlook-history`; sección en `/pronostico`, fechas hasta el final de la perspectiva en `/me-llega-el-agua` (clasificación conservadora) y fuente «Perspectiva» en `/escenarios`. Ver `docs/methodology/seasonal-outlook.md`.
- S14 fuentes hidrológicas complementarias: caudal modelado GloFAS v4 (Open-Meteo Flood API, 10 puntos, reanálisis + archivo operativo + ensamble a ~200 días, `ingest glofas` diario), niveles ANA Brasil (Ladário, Porto Murtinho) e INA Argentina (Puerto Pilcomayo, Puerto Formosa) (`ingest ana`/`ingest ina`), 61 registros periodísticos curados y verificados (`ingest press`), evaluación caudal↔nivel (`evaluate glofas-fit`, ajuste pobre), contratos nuevos, migración `0003` y sección en la ficha de estación.
- Vista ciudadana `/me-llega-el-agua`: proyección prudente por tramos (observado → DMH → DMH sostenido → tendencia amortiguada) con «peor caso» opcional; `trend-error` incorpora el bloque opcional `damped` (φ = 0,9 por backtest).
- Lluvia: migración de CHIRPS v2.0 a v3.0 (`final/rnl`, 2021-01-01 → 2026-11-30, 2160 días sin huecos) y serie preliminar aparte (`rain/*.prelim.json`); comparación v2/v3 en `docs/methodology/rain.md`.
- Base: migración `0002` (lluvia, capas hidrográficas, evaluación de modelos) y RPC `nearest_water`; `db sync` carga los artefactos nuevos.
- Base del repositorio: plan de implementación, decisiones de arquitectura (ADR-009 a ADR-014), contratos de datos v1 (JSON Schema 2020-12) y licencia AGPL-3.0 (`e5250a8`).
- Pipeline de ingesta DMH para Asunción con merge acumulativo, recorte del DEM Copernicus GLO-30 y catálogo de fuentes (`55fdc09`).
- Sitio estático Pronostica Ysyry PY: mapa, entrada de ubicación, ficha del punto con elevación DSM, estación Asunción con gráfico y CSV, fuentes, evento 1983 y extremos anuales ANNP 1980–2026 (`5af2825`).
- Investigación de fuentes históricas: catálogo de fuentes y estaciones DMH (`52584ad`).
- Serie diaria de Asunción 2021–2025 desde los Anuarios Hidrológicos DMH (`d7b17c2`).
- 31 estaciones convencionales DMH con ingesta diaria, anuarios por estación (16 con tabla diaria) y páginas `/estaciones` (`3e09740`).

- Hidrografía OSM (ODbL): capas `osm-pilot` y `osm-py-rivers`, comando manual `ingest hydro-osm`, contrato `hydro-layer`, capa activable en el mapa y distancia al curso de agua más cercano en la ficha del punto; SIAGUAPY/MADES evaluado y registrado como `planned`.

- Escenarios hipotéticos de screening topográfico (S11): `connect_level` por priority-flood sobre el DSM (COG de 3,65 MB), comando manual `scenarios build`, contratos `scenario-manifest` y `trend-error`, cero de la escala de Asunción (54,04 m s.n.m., CEMIT-UNA 2024) con incertidumbre explícita, proyección estimativa del nivel (DMH, tendencia con banda por backtest, manual), página `/escenarios` con capa WebGL2 animada y ficha del punto. Corrige el worker de MapLibre bajo Turbopack (`setWorkerUrl`).

### Changed

- Documentada la corrección del 03-01-2023 de Asunción (`0,25` → −0,25 m, calidad `estimated`, `raw_value` conservado) y publicado el año 2023 validado con esa corrección (`3e09740`).
- Regla de calidad `suspect` para valores fuera de los extremos históricos publicados por la DMH; los valores se publican sin alterar (`3e09740`).
- Actualización del plan y de los slices cerrados (S0, S1a, S1b, R, S3 y S4) (`481d23a`).
- Ingesta de datos del 20-12-2026 (`10ab24d`).

### Documentation

- Investigación de fuentes históricas y catálogo de estaciones DMH (`52584ad`).
- Plan de implementación actualizado con slices cerrados (`481d23a`).
