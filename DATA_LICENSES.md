# Licencias y atribución de los datos

**Idioma / Language:** [Español](DATA_LICENSES.md) · [English](DATA_LICENSES.en.md)

Fecha de revisión: **2026-12-20**. Fuente de verdad: [pipelines/config/sources.yml](pipelines/config/sources.yml).

> **La licencia AGPL-3.0-or-later del código no cubre los datos.** Cada fuente conserva su licencia o condiciones de uso. Pronostica Ysyry PY redistribuye solo lo que la licencia de cada fuente permite, y los PDFs de los anuarios no se redistribuyen en este repositorio.

Los textos de licencia y atribución se copian literalmente de `sources.yml`. Donde no hay licencia verificada, se escribe **desconocida — pendiente de verificación**.

## Fuentes

### 1. DMH — Nivel del río, estaciones convencionales

| Campo | Valor |
|---|---|
| Organismo | Dirección de Meteorología e Hidrología (DMH), Paraguay |
| URL | https://www.meteorologia.gov.py/nivel-rio/indexconvencional.php |
| Uso en el proyecto | Lectura diaria de la tabla HTML pública de 31 estaciones convencionales (1 solicitud por estación, 2 s de pausa), acumulada día a día. Base de la serie de Asunción. |
| Licencia | desconocida — pendiente de verificación |
| Atribución | Dirección de Meteorología e Hidrología (DMH), Paraguay |
| Restricciones | Sin términos de uso ni licencia verificados. La página solo expone ~15 días; los parámetros históricos (`desde/hasta`) no funcionan. Scraping respetuoso: 1 solicitud por estación por corrida. |
| Correcciones | Ninguna sobre la lectura diaria. Regla `suspect` aplicada sin alterar valores. Anomalía conocida: Salto del Guairá, 2026-12-09 = 21,37 m publicado como `raw` (ver [docs/data-sources/quality.md](docs/data-sources/quality.md)). |

### 2. DMH — Anuarios Hidrológicos (2021–2025)

| Campo | Valor |
|---|---|
| Organismo | Dirección de Meteorología e Hidrología (DMH), Paraguay |
| URL | https://www.meteorologia.gov.py/publicaciones/ |
| Uso en el proyecto | Serie diaria de 16 estaciones 2021–2025 extraída de los PDF, con validación contra las filas de resumen del propio anuario. Solo se publica la estación-año que valida. |
| Licencia | desconocida — pendiente de verificación |
| Atribución | Dirección de Meteorología e Hidrología (DMH), Paraguay – Anuarios Hidrológicos |
| Restricciones | Los PDFs **no se redistribuyen** en el repositorio: se guardan URL, tamaño y SHA-256 de cada corrida; el contenido queda local en `data/raw/` (ignorado por git). La serie 1904–2020 existe en la base de la DMH pero no se publica. |
| Correcciones | **03-01-2023, Asunción**: el PDF trae `0,25`; se corrigió a **−0,25 m** con evidencia documentada (decisión del dueño del proyecto, 2026-12-20). Calidad `estimated`, `raw_value` = `0,25`. Documentada en `corrections/dmh-2000086218.json` y en [docs/data-sources/anuarios.md](docs/data-sources/anuarios.md). |

### 3. ANNP — Nivel del río Paraguay (comunicados)

| Campo | Valor |
|---|---|
| Organismo | Administración Nacional de Navegación y Puertos (ANNP), Paraguay |
| URL | https://annp.gov.py/ |
| Uso en el proyecto | Transcripción **manual** de la tabla de máximos y mínimos anuales 1980–2026 para Asunción, desde el gráfico publicado (`annp_22784_grafico`, evidencia guardada fuera del repo). |
| Licencia | desconocida — pendiente de verificación |
| Atribución | Administración Nacional de Navegación y Puertos (ANNP), Paraguay |
| Restricciones | La página responde con desafío/bloqueo a clientes automáticos; no se ingiere automáticamente. La transcripción no tiene segunda lectura (`verified_by_second_reader: false`). Las fechas de los extremos no constan en la fuente. 2026 es parcial. |
| Correcciones | Ninguna por ahora. El máximo de 1983 (9,01 m) coincide con la DMH. |

### 4. Copernicus DEM GLO-30 (AWS Open Data)

| Campo | Valor |
|---|---|
| Organismo | ESA / Unión Europea (Copernicus), distribuido en AWS Open Data |
| URL | https://registry.opendata.aws/copernicus-dem/ |
| Términos | https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM |
| Uso en el proyecto | Recorte por región del DSM (~30 m) publicado como `dem/cop-glo30-<region>.tif` y muestreado en el navegador (ficha del punto). |
| Licencia | GLO-30 Public — uso libre para el público general bajo la licencia Copernicus/ESA (ver terms_url); exige aviso de fuente |
| Atribución | Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. |
| Restricciones | Es un DSM: incluye edificios y vegetación; no es cota de piso. Datum vertical EGM2008, no el cero de escala de las estaciones. Solo bbox dentro de una tesela de 1°. |
| Correcciones | No aplica. |

### 5. OpenFreeMap (mapa base)

| Campo | Valor |
|---|---|
| Organismo | OpenFreeMap / contribuyentes de OpenStreetMap |
| URL | https://openfreemap.org/ |
| Términos | https://www.openstreetmap.org/copyright |
| Uso en el proyecto | Teselas vectoriales del mapa base, consumidas desde el navegador. Solo mapa base; no se derivan datos hidrológicos de él. |
| Licencia | ODbL 1.0 (datos © OpenStreetMap contributors) |
| Atribución | © OpenStreetMap contributors |
| Restricciones | ODbL: atribución visible en el mapa y, si se redistribuye una base de datos derivada, compartir bajo ODbL. |

### 6. Nominatim (geocodificación)

| Campo | Valor |
|---|---|
| Organismo | OpenStreetMap Foundation |
| URL | https://nominatim.openstreetmap.org/ |
| Términos | https://operations.osmfoundation.org/policies/nominatim/ |
| Uso en el proyecto | Búsqueda manual puntual de direcciones desde el navegador, cuando el usuario la pide. Máximo 1 solicitud/s, sin autocompletado, con caché. |
| Licencia | ODbL 1.0 (datos © OpenStreetMap contributors) |
| Atribución | © OpenStreetMap contributors |
| Restricciones | Servicio público sin garantías. Las coordenadas, DMS, URL de Google Maps y Plus Codes se resuelven sin red. |

### 7. SIAP — INE (Sistema de Indicadores Ambientales del Paraguay)

| Campo | Valor |
|---|---|
| Organismo | Instituto Nacional de Estadística (INE) – SIAP |
| URL | https://siaparaguay.ine.gov.py/indicadors/detalle/43 |
| Uso en el proyecto | **Planificada, no se usa en 0.1.** Se usó solo como contraste de máximos mensuales 2015–2023 para Asunción (ver anuarios.md). |
| Licencia | desconocida — pendiente de verificación |
| Atribución | Instituto Nacional de Estadística (INE), Paraguay |
| Restricciones | Mecanismo de descarga (generado por JavaScript) y licencia sin verificar. |

### 8. OpenStreetMap — hidrografía (Overpass)

| Campo | Valor |
|---|---|
| Organismo | OpenStreetMap contributors |
| URL | https://overpass-api.de/ |
| Términos | https://www.openstreetmap.org/copyright |
| Uso en el proyecto | Capas derivadas `osm-pilot` y `osm-py-rivers` (cursos de agua y espejos de agua, simplificados) en `data/published/v1/hydro/`, usadas para la distancia al curso de agua más cercano. |
| Licencia | ODbL 1.0 (datos © OpenStreetMap contributors) |
| Atribución | © OpenStreetMap contributors (ODbL) |
| Restricciones | ODbL: atribución visible y la base derivada se redistribuye bajo ODbL. Datos incompletos por naturaleza. |

### 9. SIAGUAPY — MADES (inventario nacional del agua)

| Campo | Valor |
|---|---|
| Organismo | Ministerio del Ambiente y Desarrollo Sostenible (MADES) |
| URL | https://siaguapy.mades.gov.py/inventario-nacional-del-agua |
| Uso en el proyecto | **Se usa y se redistribuye (S18)**: unidades hidrográficas, cuencas (2012) y red hídrica del área piloto, como capas de contexto (`siaguapy-*`). El archivo de Humedales **no** se usa. Detalle en `docs/data-sources/siaguapy.md`. |
| Licencia | **Sin licencia explícita.** La página dice «acceso libre y gratuito» y `robots.txt` dice que «su reutilizacion es bienvenida», pero no declara licencia, términos ni escala. Se usa como información pública (Ley 5282/2014) con atribución, por decisión del dueño del proyecto (2026-12-20). No es una licencia abierta. |
| Atribución | Fuente: MADES – SIAGUAPY (Inventario Nacional del Agua). Red hídrica: Servicio Geográfico Militar vía INE, 2022 (preliminar); cuencas: MADES, 2012; unidades: MADES, Res. 376/2012 y 521/2019 |
| Restricciones | Escala sin declarar. Humedales trae en su metadato «solo dará uso oficial a la misma y no entregará la información a terceros»: excluido. Si el MADES indica condiciones por escrito, prevalecen y la capa se retira o se ajusta. |

### Titulares de prensa (RSS y sitemaps de noticias, S30)

| Campo | Valor |
|---|---|
| Organismo | ABC Color, Última Hora, La Nación, El Nacional, Megacadena, ADN Digital |
| URL | Feeds listados en [docs/data-sources/noticias.md](docs/data-sources/noticias.md) |
| Uso en el proyecto | «Qué dice la prensa»: título, medio, fecha, enlace a la nota original y el resumen del propio feed (≤ 200 caracteres), en `news/latest.json`. Retención 90 días, máximo 200. |
| Licencia | Sin licencia abierta: los derechos son de cada medio. Se usa como cita y enlace; no se copia el texto de las notas ni imágenes. **No** está cubierto por la licencia del repositorio. |
| Atribución | Nombre del medio y enlace a la nota en cada titular |
| Restricciones | Titulares no verificados. A pedido de un medio se retiran sus titulares. |

## Correcciones y evidencia

- Toda corrección de un valor publicado queda en `corrections/{station_id}.json` con motivo, evidencia (título y URL), quién y cuándo la decidió. El valor corregido figura con `quality: "estimated"` y `raw_value` con el texto original de la fuente.
- Ninguna corrección se hace sin evidencia documentada.

## Cómo reportar un problema de licencia

Si detectás que una atribución o licencia de esta lista es incorrecta, abrí un issue (sin datos sensibles) o seguí [SECURITY.md](SECURITY.md) si el tema es sensible.

### 10. CHIRPS v3.0 — Precipitación diaria (Climate Hazards Center, UCSB)

| Campo | Valor |
|---|---|
| Organismo | Climate Hazards Center (CHC), UC Santa Barbara, con USGS |
| URL | https://data.chc.ucsb.edu/products/CHIRPS/v3.0/daily/ (`final/rnl` serie principal; `prelim/sat` preliminar) |
| Uso en el proyecto | Media areal diaria (mm/día) del bbox piloto, leyendo por ventana las franjas del GeoTIFF de cada día (`ingest chirps`, manual e incremental). Los días preliminares se publican aparte (`rain/*.prelim.json`) y rotulados como tales. |
| Licencia | Dominio público (CC0) y Creative Commons Attribution 4.0: la página oficial (https://www.chc.ucsb.edu/data/chirps3) dice «CHIRPS3 is in the public domain, as registered with Creative Commons, and is licensed under a Creative Commons Attribution 4.0 International License». Se cumple la más exigente: se atribuye. |
| Atribución | Funk, C., Peterson, P., Harrison, L., Saldivar, R., Landsfeld, M., Pedreros, D., Shukla, S., Fink, A. H., Davenport, F., Peterson, S., Turner, W., Sonnier, A., Budde, M., Tabor, K., Verdin, J., Hauzaree, N. D., Naim, M., Alaso, D., & Husak, G. (2026). The Climate Hazards Center Infrared Precipitation with Stations, Version 3. *Scientific Data*, 13, 718. https://doi.org/10.1038/s41597-026-07096-4. Datos: CHIRPS3 Data Repository, https://doi.org/10.15780/G2JQ0P (2025), accedidos 2026-12-20. |
| Restricciones | El diario no es independiente: reparte el total de cada pentada con ERA5 (`rnl`) o IMERG (`sat`). El preliminar usa estaciones sin el control de calidad final y se reemplaza. CHIRPS v2.0 (usado antes en este proyecto) se retira tras diciembre de 2026 y ya no se publica. |

### 11. Open-Meteo — Pronóstico meteorológico

| Campo | Valor |
|---|---|
| Organismo | Open-Meteo |
| URL | https://open-meteo.com/en/docs |
| Uso en el proyecto | El navegador consulta el pronóstico de lluvia de 7 días por punto; no se redistribuye ni se guarda en el repositorio. |
| Licencia | Datos bajo CC BY 4.0 (https://open-meteo.com/en/terms). |
| Atribución | Weather data by Open-Meteo.com (CC BY 4.0) — https://open-meteo.com/ |
| Restricciones | La API gratuita es solo para uso no comercial (menos de 10 000 llamadas/día, 5 000/hora y 600/minuto); sitios con publicidad o suscripciones requieren plan de pago. |

### 12. Sentinel-1 RTC (Microsoft Planetary Computer) y JRC Global Surface Water — agua observada por radar

| Campo | Valor |
|---|---|
| Organismo | ESA / Unión Europea (Copernicus, misión Sentinel-1); RTC procesado por Catalyst y distribuido por Microsoft Planetary Computer; JRC (Comisión Europea) para Global Surface Water |
| URL | https://planetarycomputer.microsoft.com/dataset/sentinel-1-rtc ; STAC https://planetarycomputer.microsoft.com/api/stac/v1 ; https://planetarycomputer.microsoft.com/dataset/jrc-gsw |
| Uso en el proyecto | Lectura por ventana del recorte del área piloto (`ingest sentinel1`), clasificación de agua por pasada y publicación de máscaras derivadas (`sar/masks/*.tif`), la serie de área (`sar/flooded-area.json`) y el cauce permanente derivado de JRC. No se redistribuyen las escenas ni el raster del JRC. |
| Licencia | Sentinel-1 RTC: `CC-BY-4.0` según el campo `license` de la colección STAC (leído 2026-12-20); datos Copernicus Sentinel de acceso libre y gratuito. Términos de Planetary Computer: https://planetarycomputer.microsoft.com/terms (página con JavaScript, no leída automáticamente: pendiente de revisión manual). JRC GSW: el STAC lo declara `proprietary`; el JRC lo ofrece de acceso libre con cita obligatoria (no se verificó su página de política de datos). |
| Atribución | «Contains modified Copernicus Sentinel data 2015–2026 processed by ESA»; Sentinel-1 RTC by Catalyst, distributed by Microsoft Planetary Computer. Pekel, J.-F., Cottam, A., Gorelick, N. & Belward, A. S. (2016), High-resolution mapping of global surface water and its long-term changes, *Nature* 540, 418–422, https://doi.org/10.1038/nature20584. |
| Restricciones | Producto derivado automático («observado por satélite (radar), estimación automática, puede fallar»): subestima el agua entre edificios y bajo vegetación y puede confundir superficies lisas con agua. Planetary Computer pide cuenta para algunos usos de tokens SAS; la firma anónima funcionó al 2026-12-20, sujeta a límites de tasa del servicio. |
### 13. GloFAS v4 vía Open-Meteo Flood API — Caudal modelado (S14)

| Campo | Valor |
|---|---|
| Organismo | Copernicus Emergency Management Service (GloFAS v4, JRC/ECMWF), servido por Open-Meteo |
| URL | https://open-meteo.com/en/docs/flood-api |
| Uso en el proyecto | Caudal diario modelado (m³/s) en 10 puntos del río Paraguay: reanálisis `consolidated_v4`, archivo operativo `forecast_v4` y cuantiles del ensamble de 50 miembros a 210 días (`glofas/*.json`, `ingest glofas`, diario). Siempre rotulado «modelado». |
| Licencia | Datos bajo CC BY 4.0 (https://open-meteo.com/en/terms). |
| Atribución | Datos GloFAS v4 (Copernicus Emergency Management Service, JRC/ECMWF) servidos por Open-Meteo.com (CC BY 4.0) — https://open-meteo.com/ — Uso no comercial. |
| Restricciones | API gratuita solo para uso no comercial (menos de 10 000 llamadas/día, 5 000/hora y 600/minuto). Caudal modelado en celdas de ~5 km, no observado. |

### 14. ANA Brasil — Niveles del río Paraguay (Ladário, Porto Murtinho)

| Campo | Valor |
|---|---|
| Organismo | Agência Nacional de Águas e Saneamento Básico (ANA), Brasil — SGB-CPRM |
| URL | https://telemetriaws1.ana.gov.br/ServiceANA.asmx (términos: https://www.gov.br/ana/pt-br/acesso-a-informacao/dados-abertos) |
| Uso en el proyecto | Niveles diarios (cm → m) de Ladário (desde 1900) y Porto Murtinho (desde 1939) (`upstream/ana-*.json`, `ingest ana`, diario). Lo reciente, sin consistir, se marca como tal. |
| Licencia | Sin licencia explícita para estos datos; el sitio de la ANA declara su contenido bajo CC BY-ND 3.0 y una política de datos abiertos — **pendiente de verificación** |
| Atribución | Agência Nacional de Águas e Saneamento Básico (ANA), Brasil — Rede Hidrometeorológica Nacional / Telemetria (SGB-CPRM) |
| Restricciones | Cero de escala local: no comparable con la DMH. Se publican los valores diarios de la ANA sin modificarlos (salvo la media diaria de la telemetría de 15 min); la cláusula «sin derivaciones» no se ha aclarado con la ANA. |

### 15. INA Argentina — Alturas del río Paraguay (Puerto Pilcomayo, Puerto Formosa) y del río Paraná (S29: Puerto Iguazú, Posadas, Ituzaingó, Itá Ibaté, Itatí, Paso de la Patria, Corrientes, con niveles de alerta y evacuación)

| Campo | Valor |
|---|---|
| Organismo | Instituto Nacional del Agua (INA), Argentina — Sistema de Alerta Hidrológico (escalas de la Prefectura Naval Argentina) |
| URL | https://alerta.ina.gob.ar/a5/secciones (API: https://alerta.ina.gob.ar/a5/obs/puntual/observaciones; documentación: https://www.argentina.gob.ar/ina/recursos/aplicacionweb-datos-hidrologicos) |
| Uso en el proyecto | Altura diaria (m) de Puerto Pilcomayo (desde 1910) y Puerto Formosa (desde 2006) (`upstream/ina-*.json`, `ingest ina`, diario). |
| Licencia | desconocida — pendiente de verificación (API pública documentada, sin licencia ni términos declarados) |
| Atribución | Instituto Nacional del Agua (INA), Argentina — Sistema de Alerta Hidrológico |
| Restricciones | Cero de escala local: no comparable con la DMH. Si el INA lo solicita, se retira. |

### 16. Registros periodísticos del nivel del río (2026)

| Campo | Valor |
|---|---|
| Organismo | Medios paraguayos (ABC Color, Hoy, La Nación, RDN, Revista Plus y otros) |
| Uso en el proyecto | Cifras de nivel citadas en notas de 2026, con oración citada, URL, medio y fecha de publicación (`press/*.json`, curado en `pipelines/curated/press_levels.yml`). Serie aparte, calidad `press`. |
| Licencia | Citas breves con fuente y enlace; el texto de las notas es de cada medio y no se redistribuye completo. |
| Restricciones | Segunda mano, muestreo irregular; nunca reemplaza observaciones DMH. Ver [docs/data-sources/press.md](docs/data-sources/press.md). |

### 17. OpenStreetMap — drenes, zanjas y alcantarillas (S20)

| Campo | Valor |
|---|---|
| Qué se usa | `waterway=drain|ditch` y `tunnel=culvert` del área piloto (Overpass), capa `hydro/osm-pilot-drainage` |
| Licencia | ODbL 1.0 — © colaboradores de OpenStreetMap |
| Restricciones | Solo contexto: no es la red pluvial oficial (no pública) y está muy incompleta; la capacidad de desagüe no se modela. |

Otros usos nuevos de S20 ya cubiertos arriba: Open-Meteo (§9, ahora también a 16 días por lugar) y CHIRPS v3.0 (§8, además el producto mensual para la lluvia areal de la cuenca alta).

### 18. DMH — Estaciones meteorológicas automáticas (EMAS) y lluvia observada (S23)

| Campo | Valor |
|---|---|
| Organismo | Dirección de Meteorología e Hidrología (DMH), Paraguay (incluye estaciones de Itaipú Binacional, colaboradores y cooperativas que la DMH publica en su feed) |
| URL | https://www.meteorologia.gov.py/emas/data.json (feed) y https://www.meteorologia.gov.py/precipitacion-automatica/data.php?fecha=AAAA-MM-DD (lluvia acumulada por día) |
| Uso en el proyecto | Cada hora: 1 pedido al feed + 1 por día local reconsultado (hoy y ayer). Se publica el catálogo con coordenadas de la fuente, la última lectura, los totales diarios por estación (con revisiones) y una ventana de 48 h. Web: capa «Lluvia observada (estaciones DMH)», «Lluvia medida cerca» y línea del aviso de Telegram. |
| Licencia | desconocida — pendiente de verificación. La página del feed dice «puede consumir directamente el archivo JSON generado por nuestro sistema»; no hay licencia ni términos de uso publicados. |
| Atribución | Dirección de Meteorología e Hidrología (DMH), Paraguay — estaciones meteorológicas automáticas |
| Restricciones | Sin control de calidad (valores extremos se publican tal cual); la semántica de `precipitacion` no está documentada y se infirió (ver [docs/data-sources/dmh-emas.md](docs/data-sources/dmh-emas.md)). `data.php` no está anunciado como feed (es el pedido de la propia página): uso moderado, se retira si la DMH lo pide. |
| Correcciones | Ninguna: valores fuera de rango físico se descartan (null), no se corrigen. |

### 19. FABDEM V1-2 — relieve sin edificios ni árboles (S24)

| Campo | Valor |
|---|---|
| Organismo | Univ. de Bristol (Hawker, Uhe, Paulo, Sosa, Savage, Sampson, Neal), derivado de Copernicus GLO-30 (ESA / Airbus) |
| URL | https://doi.org/10.5523/bris.s5hqmjcdj8yo2ibzi9b4ew3sn ; espejo COG usado: https://huggingface.co/datasets/links-ads/fabdem-v12 |
| Uso en el proyecto | Recorte del área piloto (`dem/fabdem-gran-asuncion-limpio.tif`, 3,4 MB) como terreno de la conectividad y de la profundidad; derivados: `scenarios/connect-level-*.tif`, `roads/pilot-roads.json`. |
| Licencia | **CC BY-NC-SA 4.0** (https://creativecommons.org/licenses/by-nc-sa/4.0/): uso no comercial, compartir igual, atribución. Verificada en el `readme.txt` oficial y en `license.txt` del espejo (2026-12-23). La ficha del espejo en Hugging Face dice «other / non-commercial-government-licence-v2»: se toma la del productor. |
| Atribución | FABDEM V1-2 (Hawker et al., 2022, Environ. Res. Lett. 17, 024016), produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. |
| Restricciones | **No comercial.** Quien reutilice el recorte o el nivel de conexión debe publicarlos bajo CC BY-NC-SA 4.0 y mantener la atribución. Uso comercial: consultar a Bristol/Fathom. |

### 20. Sentinel-2 L2A (Microsoft Planetary Computer) — agua óptica para calibrar (S24)

| Campo | Valor |
|---|---|
| Organismo | ESA / Unión Europea (Copernicus, Sentinel-2); distribuido por Microsoft Planetary Computer |
| URL | https://planetarycomputer.microsoft.com/dataset/sentinel-2-l2a (STAC https://planetarycomputer.microsoft.com/api/stac/v1, colección `sentinel-2-l2a`) |
| Uso en el proyecto | Máscaras de agua (MNDWI > 0, nubes y sombras descartadas con SCL) del 13 y 18 de diciembre de 2026 (`optical/masks/*.tif`, ~40–66 KB) solo para calibrar la simulación. |
| Licencia | Datos Copernicus Sentinel de acceso libre y gratuito (términos Copernicus); la colección STAC declara `proprietary` con acceso abierto. Se cita la fuente. |
| Atribución | «Contains modified Copernicus Sentinel data 2026 processed by ESA»; distributed by Microsoft Planetary Computer. |
| Restricciones | Producto derivado automático: no ve agua bajo nubes, copas ni edificios. |

### 21. OpenStreetMap — calles y rutas (S24)

| Campo | Valor |
|---|---|
| Organismo | OpenStreetMap contributors |
| URL | https://www.openstreetmap.org/copyright ; Overpass https://overpass-api.de |
| Uso en el proyecto | `roads/pilot-roads.json`: calles y rutas (`highway=motorway…living_street`) del piloto con su nombre y el nivel de conexión del terreno, para marcar calles probablemente anegadas. Comando manual `flood build`. |
| Licencia | ODbL 1.0 |
| Atribución | © OpenStreetMap contributors (ODbL) |
| Restricciones | Compartir igual para bases de datos derivadas; el archivo publicado conserva la atribución y la licencia. Datos colaborativos: pueden faltar calles o nombres. |

### 22. OpenStreetMap — lugares de referencia, defensas y cauces del corredor (S28)

| Campo | Valor |
|---|---|
| Organismo | OpenStreetMap contributors |
| URL | https://www.openstreetmap.org/copyright ; Overpass https://overpass-api.de |
| Uso en el proyecto | `poi/places.json` (comercios, estaciones, salud, escuelas, iglesias, etc.; `ingest poi`, semanal), `scenarios/defenses.geojson` (`flood zones`). Una consulta por corrida. |
| Licencia | ODbL 1.0 |
| Atribución | © OpenStreetMap contributors (ODbL), visible en el mapa |

Las cotas de defensas y `protection-*` derivan de FABDEM (CC BY-NC-SA 4.0), igual que la entrada de FABDEM.

### No usadas (S24)
SWOT (NASA/CNES, PO.DAAC), Hydroweb y DAHITI: no se usaron porque exigen una cuenta personal (Earthdata / registro); sin credenciales del dueño del proyecto no se obtuvieron alturas del agua independientes para los ceros de las escalas.

### 23. OpenStreetMap — índice de lugares de Paraguay (S27)

| Campo | Valor |
|---|---|
| Organismo | OpenStreetMap contributors |
| URL | https://overpass-api.de/ |
| Términos | https://www.openstreetmap.org/copyright |
| Uso en el proyecto | Índice de búsqueda `places/index.json` (nombre, tipo, departamento, centro y caja de departamentos y distritos). Detalle y motivo de no usar el INE en `docs/data-sources/admin-boundaries.md`. |
| Licencia | ODbL 1.0 (datos © OpenStreetMap contributors) |
| Atribución | © OpenStreetMap contributors (ODbL) |
| Restricciones | ODbL: atribución visible y la base derivada se redistribuye bajo ODbL. Cobertura desigual; no es un límite oficial. |

### Series largas de otras estaciones (S27)

Las perspectivas de Bahía Negra, Fuerte Olimpo, Vallemí, Concepción, Rosario, Villeta, Alberdi y Pilar reutilizan las series ya listadas (§ DMH, § 12 INA Argentina y la serie ANA Brasil de S14) como proxies por regresión; no
incorporan fuentes nuevas. Cada `outlook/{estación}.reconstructed.json` declara el proxy usado y los valores no observados llevan calidad `p`/`i` (nunca `d`).

### 24. Ceros de escala del Paraná y cota del embalse de Yacyretá (S31)

| Campo | Valor |
|---|---|
| Organismos | INA Argentina (fichas de estaciones, `cero_ign`); ICAA Corrientes (res. 095/2018, sobre informe de la Entidad Binacional Yacyretá); cota de operación 83 m según prensa (ABC Color) |
| URL | https://alerta.ina.gob.ar/a5/obs/puntual/estaciones/19 (y 16, 17); https://icaa.gov.ar/wp-content/uploads/2025/10/Res095_18_Lin_Rib_Ituz.pdf |
| Uso en el proyecto | Valores puntuales (metros) en `scenarios/corridor.json` para calcular la altura del agua del Paraná; cada uno con su enlace. No se redistribuyen documentos. |
| Licencia | desconocida — pendiente de verificación (datos públicos sin licencia declarada) |
| Atribución | Instituto Nacional del Agua (INA), Argentina; Instituto Correntino del Agua y del Ambiente (ICAA) |

El corredor (`scenarios/corridor*`, `dem/corridor-*`) deriva de FABDEM (**CC BY-NC-SA 4.0**, § 19), cauces de OpenStreetMap (ODbL,
consulta Overpass de `flood corridor`), series INA (§ 15) y Sentinel-2 / JRC GSW para calibrar (§ 12 y § 20).

### S35 — Fuentes externas

ANA Brasil (licencia del servicio pendiente de verificación), Copernicus GloFAS/CEMS, ERA5-Land y SEAS5 (atribución a Copernicus; CC BY 4.0 en el CDS), NASA GPM IMERG y SWOT (datos abiertos con cita) y Copernicus Sentinel-1 (uso libre con atribución). El detalle y la atribución exacta de cada una están en `pipelines/config/sources.yml` y en `docs/data-sources/`.
