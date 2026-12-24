# Metodología geoespacial

**Idioma / Language:** [Español](geospatial.md) · [English](geospatial.en.md)

Qué calcula la ficha del punto, con qué datos y qué **no** significa. Estimación informativa, no constituye una
alerta oficial ni sustituye indicaciones de las autoridades.

## 1. Elevación y pendiente (DEM existente)

- **Dato**: Copernicus DEM GLO-30, recorte por región (`pipelines/config/regions.yml`) publicado como GeoTIFF en
  `data/published/v1/dem/`. Es un **DSM** (superficie: incluye edificios y vegetación), ~30 m, datum vertical EGM2008.
- **Elevación**: valor de la celda que contiene el punto, redondeado a 1 m, leído en el navegador (geotiff.js).
- **Pendiente**: método de Horn sobre la ventana 3×3 alrededor de la celda, con el tamaño de celda en metros según la
  latitud. No se calcula en el borde del recorte ni si hay celdas sin dato.
- **No es** la altura de una vivienda ni la cota del piso, y no es comparable con el cero de escala de las estaciones.

## 2. Hidrografía (OpenStreetMap, ODbL)

- **Fuente**: OpenStreetMap vía Overpass API, comando manual `python -m pronostica_pipelines ingest hydro-osm`
  (una consulta por capa, sin reintentos automáticos, timeout de 300 s). La consulta exacta y la fecha de extracción
  (y el timestamp de la base OSM que informa Overpass) quedan en el manifest de cada capa.
- **Capa piloto `osm-pilot`** (bbox de la región piloto): `waterway=river|stream|canal|drain|ditch` y `natural=water`
  (ways y relaciones multipolígono; los anillos se reconstruyen uniendo fragmentos `outer` y se descartan los que no
  cierran). Simplificación Douglas-Peucker de 5 m. Tope 5 MB.
- **Capa nacional `osm-py-rivers`**: solo `waterway=river` dentro del área ISO3166-1 = PY. Simplificación de 150 m.
  Tope 3 MB. Los grandes ríos son ejes de línea, no cauces con orillas.
- Coordenadas a 5 decimales (~1 m). Cada entidad guarda `id` OSM (`way/…`), `kind` y `name` si existe.
- **Licencia**: ODbL 1.0, © OpenStreetMap contributors. Las capas derivadas se redistribuyen con la misma licencia y
  la atribución se muestra en el mapa y en la ficha.
- **SIAGUAPY/MADES**: ver §2b.

## 2b. Cuencas, unidades hidrográficas y red hídrica del MADES (SIAGUAPY)

- **Fuente**: shapefiles del Inventario Nacional del Agua del MADES (<https://siaguapy.mades.gov.py/inventario-nacional-del-agua>),
  comando manual `python -m pronostica_pipelines ingest hydro-siaguapy`: lectura del shapefile (UTM 21S), reproyección a
  EPSG:4326, simplificación Douglas-Peucker y, para la red hídrica, recorte al bbox piloto. Capas: `siaguapy-unidades`
  (20, 200 m), `siaguapy-cuencas` (781, 100 m; solo Región Oriental, 2012) y `siaguapy-hidro-pilot` (365 líneas, 10 m).
- **Condiciones**: la fuente **no declara licencia, términos ni escala**. Se usa como información pública (Ley 5282/2014)
  con atribución «Fuente: MADES – SIAGUAPY», por decisión del dueño del proyecto (2026-12-20); no es una licencia abierta.
  El archivo de Humedales trae en su metadato una restricción de «uso oficial, sin entrega a terceros»: no se usa.
  Detalle, comparación con OSM y citas en `docs/data-sources/siaguapy.md`.
- **En la ficha**: «Cuenca (MADES, 2012)» y «Unidad hidrográfica (MADES)» por punto en polígono (cuencas solapadas: la
  primera con nombre que contiene el punto; un polígono sin nombre no se rotula) y «Curso de agua con nombre más
  cercano», que toma el más próximo entre OSM y MADES e indica de cuál viene el nombre.
- **Qué aporta frente a OSM** (piloto): trazos y nombres complementarios (50 % de la red MADES está a más de 100 m de
  cualquier línea OSM; 12 nombres ausentes en OSM, varios son variantes de ortografía) y, sobre todo, la pertenencia a
  cuenca y unidad hidrográfica oficiales, que OSM no tiene. No es más exacta que OSM.
- **Limitaciones**: red hídrica «preliminar» y sin categoría; cuencas de 2012 sin el Chaco y muchas sin nombre; unidades
  y cuencas son divisiones de gestión simplificadas, no la cuenca topográfica exacta; pertenecer a una cuenca no implica
  que un punto se inunde; nombres en formato título sin corregir ortografía (los ya corruptos en origen se descartan).

## 3. Distancia al curso de agua más cercano

- Calculada **en el navegador** (`apps/web/lib/geo/hydro.ts`, módulo puro con tests): distancia mínima del punto a
  todos los segmentos de la capa, en un plano local equirrectangular centrado en el punto (series estándar de
  metros por grado). Error despreciable a las distancias de interés (< ~50 km); para distancias mayores es una estimación.
- Los polígonos de agua se miden por su **borde**; un punto dentro de un espejo de agua mostrará la distancia a la orilla.
- Dentro del bbox piloto se usa la capa piloto; fuera, la nacional (solo ríos) con aviso de menor detalle.
- Se informa tipo (río, arroyo, canal, drenaje, zanja, borde de espejo de agua) y nombre si OSM lo tiene.

## 4. Indicadores preliminares de exposición topográfica

La ficha presenta tres indicadores **independientes**: elevación DSM, pendiente y distancia al cauce. No se combinan
en un índice ni en un semáforo: no hay umbrales validados.

## 5. Limitaciones

- OSM es colaborativo: puede **omitir cauces, canales y drenajes** (en zonas urbanas es frecuente) o tener errores de
  trazado y nombre. Una distancia grande no garantiza ausencia de agua cercana.
- **La cercanía a un curso de agua no implica que el punto se inunde**, ni la lejanía que no se inunde: la inundación
  depende del nivel del río, la lluvia, el drenaje, obras y la cota real del terreno.
- El DSM de 30 m no resuelve calles, viviendas ni obras de drenaje.
- La simplificación desplaza los trazados hasta la tolerancia indicada (5 m piloto, 150 m nacional): no usar para
  delimitar cauces, riberas ni franjas de dominio público.
- Las capas son una foto de la fecha de extracción; se actualizan solo al correr el comando manual.
- Las capas SIAGUAPY son contexto: no se mezclan con OSM en un único mapa de agua ni en un índice de riesgo.
