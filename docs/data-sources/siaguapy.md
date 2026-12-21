# SIAGUAPY / MADES — Inventario Nacional del Agua (S18)

Evaluación y uso de la hidrografía del Sistema Nacional para la Gestión Sostenible del Agua (SIAGUAPY) del Ministerio
del Ambiente y Desarrollo Sostenible (MADES). Acceso: 2026-12-20 y 2026-12-21. Decisión del dueño (2026-12-20): se puede
usar **si aporta lo que el proyecto necesita**, con atribución y con las condiciones que tenga documentadas.

## 1. Qué hay y qué se descargó

Página: <https://siaguapy.mades.gov.py/inventario-nacional-del-agua> (descarga directa, sin login; shapefile en ZIP
bajo `/storage/inventory/…`). Se descargó **una vez** cada archivo usado, con un User-Agent identificable
(`PronosticaYsyryPY/0.1 (+repo; observatorio ciudadano no oficial)`), sin reintentos ni saltos de bloqueo alguno.

| Capa (página) | Archivo / tamaño | Geometría y CRS | Fecha / fuente declarada | Cobertura | Atributos |
|---|---|---|---|---|---|
| Hidrología (red hídrica) | `HIDROGRAFIA_PY_2022_PRELIMINAR_INE`, ZIP 23,8 MB | 42 770 líneas, WGS 84 / UTM 21S (EPSG:32721) | «Dirección del Servicio Geográfico Militar / INE, 2022»; el nombre del archivo dice **PRELIMINAR** | Paraguay | solo `NOMBRE` (mayúsculas; sin categoría río/arroyo) |
| Cuencas hidrográficas | `Lim_Cuencas2013`, ZIP 5,4 MB | 781 polígonos, UTM 21S | «MADES, 2012» (página); campo `VERSION` = 2011-11-20; archivo «2013» | **Solo Región Oriental** (lat. ≈ −27,6 a −22,2) | `Nombre` (muchos vacíos), `NUMOTTO1..7` (código otto por nivel), `Area`, `VERTIENTE` |
| Unidades hidrográficas | `UH_2019_Res_521_Modificado`, ZIP 2,0 MB | 20 polígonos, UTM 21S | «MADES, Resoluciones N° 376/2012 y 521/2019» (las unidades individuales: Res. 403/2024) | Paraguay | `Unid_Hidro`, `Vertiente`, `Region`, `Area_km2`, `Numero` |
| Humedales | `Manchas_Humedales_Py` (19 946 polígonos), ZIP 26,8 MB | UTM 21S | «CIC PLATA/MADES, 2016»; metadato embebido: SAG-PY/DGPCRH-SEAM–BGR, 2007/2014 | Paraguay | tipo de sedimento/geología; **no es extensión de inundación** |

Otras capas de la página que **no** se evaluaron a fondo ni se descargaron: Balance hídrico, Hidrogeología (acuíferos),
Sitios Ramsar y 20 archivos por unidad hidrográfica (Res. 403/2024). No hay capa de áreas inundables ni de escala
declarada en ninguna.

No hay metadatos (`.xml`) en Hidrología, Cuencas ni Unidades: **la escala de la cartografía no está declarada** y no se
inventa. Solo Humedales trae `.shp.xml` (FGDC, ArcCatalog 9.3).

## 2. Base legal y condiciones encontradas (no se afirma una licencia que no existe)

- **Página del inventario** (WebFetch 2026-12-20/21): «datos son de acceso libre para instituciones públicas, privadas y
  organizaciones de la sociedad civil». No hay página de términos, aviso legal ni licencia; el pie solo dice
  «© 2026 Ministerio del Ambiente y Desarrollo Sostenible».
- **`robots.txt` de SIAGUAPY** (<https://siaguapy.mades.gov.py/robots.txt>, 2026-12-21): «Los datos hidrologicos son de
  acceso publico y su reutilizacion es bienvenida, incluida la indexacion por buscadores con inteligencia artificial».
  `/storage/` no está en `Disallow`. Es una declaración de intención, **no una licencia**.
- **Marco general**: Ley 5282/2014 «De libre acceso ciudadano a la información pública y transparencia gubernamental»
  (reglamenta el art. 28 de la Constitución; acceso gratuito y sin necesidad de justificar) y Decreto reglamentario
  4064/2015. No se pudo leer el texto primario del decreto (PDF escaneado) ni verificar una licencia por defecto de
  datos abiertos; **no se afirma ninguna**.
- **Resultado**: *sin licencia explícita; uso como información pública (Ley 5282) con atribución, decisión del dueño
  2026-12-20.* Los términos de reutilización siguen sin estar escritos: conviene consultar al MADES si se quiere
  certeza jurídica (la capa nunca se presenta como «datos abiertos con licencia»).
- **Excepción que sí tiene condiciones escritas — Humedales**: el metadato embebido (`Manchas_Humedales_Py.shp.xml`,
  `useconst`) dice: «El receptor de la información garantizará que solo dará uso oficial a la misma y que no entregará
  la información a terceros. Asimismo se compromete a respetar los derechos de autor.» Eso contradice la
  redistribución, así que **Humedales no se usa ni se publica** (además, sus polígonos describen sedimentos, no zonas
  inundables, y pesan 27 MB).

## 3. ¿Aporta lo que falta? (piloto Gran Asunción–Limpio, bbox −57,75 −25,40 −57,35 −25,05)

Comparado con la capa OSM `osm-pilot` ya publicada (líneas `waterway`, 1 168 km):

| Medida | SIAGUAPY | OSM |
|---|---|---|
| Red hídrica en el bbox | 365 entidades, 1 133 km (825 km con nombre, 23 nombres distintos) | 1 168 km de líneas (636 km con nombre, 78 nombres distintos) |
| Trazos a más de 100 m de cualquier línea OSM | **568 km (50 %)**, de los cuales 391 km con nombre | — |
| Nombres que no aparecen en OSM del piloto | 12 (Lago Ypacaraí, Arroyos Mbocayaty, Cacique Lambaré, Carumbé Cuá, Mboi'y, Nemby, Tayuazape, Yuquery, Yuquyry-Mi, Ríos Verde y Riacho Verde…), **varios son solo variantes de ortografía** de nombres OSM (Yuquery/Yukyry, Tayuazape/Tayazuape) | — |
| Cuencas con nombre que cubren el bbox | 29 polígonos que se intersectan, 65 nombres en total en el país; p. ej. Arroyos Itay, Lambaré, Mburicao, Ferreira, Ñemby, San Lorenzo, Capiatá, Ypacaraí | no existe |
| Unidades hidrográficas | 3 intersectan el piloto: Ypacaraí y Patiño (52 % del bbox), Piribebuy, Río Pilcomayo | no existe |
| Áreas inundables / humedales | no hay (Humedales = sedimentos y excluida por condiciones) | espejos de agua (`natural=water`) |

Lectura honesta: la **red hídrica de SIAGUAPY es una fuente de nombres y trazos complementaria, no mejor que OSM**
(escala y exactitud desconocidas, preliminar, sin categoría); lo que **OSM no tiene y es útil** es la pertenencia a
**cuenca y unidad hidrográfica oficiales** («tu punto está en la cuenca del arroyo X») y los nombres que faltan.
Por eso se publican las tres capas como contexto, no como reemplazo.

Ejemplos: Limpio (−25,17 / −57,48) → *Cuenca Arroyo Itay*, unidad *Ypacaraí y Patiño*. Asunción centro
(−25,282 / −57,636) → unidad *Ypacaraí y Patiño*; el polígono de cuenca que lo contiene **no tiene nombre** en la fuente
(se muestra «sin cuenca con nombre», no se inventa).

## 4. Qué se publica

`python -m pronostica_pipelines ingest hydro-siaguapy [--refresh]` (manual, fuera de `all`): descarga una vez los 3 ZIP a
`data/raw/siaguapy/` (git-ignorado, se reutilizan), lee los shapefile con `pyshp`, comprueba que el `.prj` sea UTM 21S,
reproyecta a EPSG:4326 con `pyproj`, simplifica (Douglas-Peucker) y escribe GeoJSON + manifest `hydro-layer` (el contrato
no cambió) con la URL, el sha256 del ZIP y el procesamiento en `query`.

| Capa (`data/published/v1/hydro/`) | Contenido | Simplificación | Tamaño |
|---|---|---|---|
| `siaguapy-unidades` | 20 unidades hidrográficas, todo el país (`kind=unidad-hidrografica`) | 200 m | 187 KB |
| `siaguapy-cuencas` | 781 cuencas, Región Oriental (`kind=cuenca`; 65 nombres distintos; nombre vacío = no se publica nombre) | 100 m | 1,31 MB |
| `siaguapy-hidro-pilot` | 365 líneas de la red hídrica recortadas al piloto (`kind=watercourse`, sin categoría) | 10 m | 261 KB |

Total ≈ 1,76 MB. La red hídrica nacional completa (24 MB) **no** se publica: para ríos en todo el país ya está `osm-py-rivers`.
Los nombres vienen en mayúsculas y se pasan a formato título sin corregir ortografía ni acentos; un nombre ya corrupto en
la fuente (`CA�ADA`, byte inválido en origen) se descarta en vez de adivinarlo.

`db sync` carga las capas en `water_feature` sin cambios; la migración `0004` excluye `cuenca` y `unidad-hidrografica` de
`nearest_water` (un punto dentro de una cuenca estaría a distancia 0 de «agua»). **No se probó la migración contra un
Postgres real** (sin base disponible); solo hay un test estático del SQL.

## 5. En la web

- `/mapa`: panel «Unidades hidrográficas (MADES)», «Cuencas (MADES, 2012)» y «Red hídrica del área piloto (MADES)»,
  apagadas por defecto, con leyenda, atribución «Fuente: MADES – SIAGUAPY», fecha de descarga y el estado legal.
- Ficha del punto: «Curso de agua con nombre más cercano» (combina OSM y MADES e indica la fuente del nombre),
  «Cuenca (MADES, 2012)» y «Unidad hidrográfica (MADES)».

## 6. Limitaciones

- Sin licencia, términos ni escala declarados; red hídrica preliminar; cuencas de 2012 sin el Chaco; cuencas solapadas
  con el mismo ID (se usa la primera con nombre que contiene el punto).
- Unidades y cuencas son divisiones de gestión simplificadas, no la cuenca topográfica exacta; no sirven para delimitar
  nada. Pertenecer a una cuenca no implica que un punto se inunde.
- El `.prj` se asume UTM 21S/WGS 84 (se verifica el texto del `.prj`; algunas coordenadas de Hidrología exceden la
  zona, lo que es normal para el país completo).
