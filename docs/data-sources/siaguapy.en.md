# SIAGUAPY / MADES — National Water Inventory (S18)

**Idioma / Language:** [Español](siaguapy.md) · [English](siaguapy.en.md)

Evaluation and use of the hydrography of the National System for Sustainable Water Management (SIAGUAPY) of the Ministry
of Environment and Sustainable Development (MADES). Accessed: 2026-12-20 and 2026-12-21. Owner's decision (2026-12-20): it may
be used **if it provides what the project needs**, with attribution and with whatever conditions it has documented.

## 1. What there is and what was downloaded

Page: <https://siaguapy.mades.gov.py/inventario-nacional-del-agua> (direct download, no login; shapefile in ZIP
under `/storage/inventory/…`). Each file used was downloaded **once**, with an identifiable User-Agent
(`PronosticaYsyryPY/0.1 (+repo; observatorio ciudadano no oficial)`), with no retries and no circumvention of any block.

| Layer (page) | File / size | Geometry and CRS | Declared date / source | Coverage | Attributes |
|---|---|---|---|---|---|
| Hydrology (water network) | `HIDROGRAFIA_PY_2022_PRELIMINAR_INE`, ZIP 23.8 MB | 42,770 lines, WGS 84 / UTM 21S (EPSG:32721) | «Dirección del Servicio Geográfico Militar / INE, 2022» (Military Geographic Service Directorate / INE); the file name says **PRELIMINAR** (preliminary) | Paraguay | only `NOMBRE` (uppercase; no river/stream category) |
| River basins | `Lim_Cuencas2013`, ZIP 5.4 MB | 781 polygons, UTM 21S | «MADES, 2012» (page); field `VERSION` = 2011-11-20; file «2013» | **Eastern Region only** (lat. ≈ −27.6 to −22.2) | `Nombre` (many empty), `NUMOTTO1..7` (Otto code per level), `Area`, `VERTIENTE` |
| Hydrographic units | `UH_2019_Res_521_Modificado`, ZIP 2.0 MB | 20 polygons, UTM 21S | «MADES, Resoluciones N° 376/2012 y 521/2019» (MADES Resolutions; the individual units: Res. 403/2024) | Paraguay | `Unid_Hidro`, `Vertiente`, `Region`, `Area_km2`, `Numero` |
| Wetlands | `Manchas_Humedales_Py` (19,946 polygons), ZIP 26.8 MB | UTM 21S | «CIC PLATA/MADES, 2016»; embedded metadata: SAG-PY/DGPCRH-SEAM–BGR, 2007/2014 | Paraguay | sediment/geology type; **it is not flood extent** |

Other layers on the page that were **not** evaluated in depth or downloaded: Water balance, Hydrogeology (aquifers),
Ramsar Sites and 20 files by hydrographic unit (Res. 403/2024). None of them has a layer of floodable areas or a declared
scale.

There is no metadata (`.xml`) in Hydrology, Basins or Units: **the map scale is not declared** and is not
made up. Only Wetlands includes a `.shp.xml` (FGDC, ArcCatalog 9.3).

## 2. Legal basis and conditions found (no license that does not exist is asserted)

- **Inventory page** (WebFetch 2026-12-20/21): «datos son de acceso libre para instituciones públicas, privadas y
  organizaciones de la sociedad civil» ("data is freely accessible to public and private institutions and
  civil society organizations"). There is no terms page, legal notice or license; the footer only says
  «© 2026 Ministerio del Ambiente y Desarrollo Sostenible».
- **SIAGUAPY's `robots.txt`** (<https://siaguapy.mades.gov.py/robots.txt>, 2026-12-21): «Los datos hidrologicos son de
  acceso publico y su reutilizacion es bienvenida, incluida la indexacion por buscadores con inteligencia artificial»
  ("Hydrological data is publicly accessible and its reuse is welcome, including indexing by artificial intelligence search engines").
  `/storage/` is not in `Disallow`. It is a statement of intent, **not a license**.
- **General framework**: Law 5282/2014 «De libre acceso ciudadano a la información pública y transparencia gubernamental»
  (on free citizen access to public information and government transparency; it regulates art. 28 of the Constitution; free access with no need to give a reason) and Regulatory Decree
  4064/2015. The primary text of the decree could not be read (scanned PDF), nor could a default open data license be
  verified; **none is asserted**.
- **Result**: *no explicit license; use as public information (Law 5282) with attribution, owner's decision
  2026-12-20.* The reuse terms are still not written down: it is advisable to consult MADES if legal certainty
  is wanted (the layer is never presented as "licensed open data").
- **Exception that does have written conditions — Wetlands**: the embedded metadata (`Manchas_Humedales_Py.shp.xml`,
  `useconst`) says: «El receptor de la información garantizará que solo dará uso oficial a la misma y que no entregará
  la información a terceros. Asimismo se compromete a respetar los derechos de autor.» ("The recipient of the information shall guarantee that it will only be put to official use and will not hand over
  the information to third parties. They also undertake to respect copyright.") That contradicts
  redistribution, so **Wetlands is neither used nor published** (besides, its polygons describe sediments, not floodable
  areas, and they weigh 27 MB).

## 3. Does it provide what is missing? (pilot Gran Asunción–Limpio, bbox −57.75 −25.40 −57.35 −25.05)

Compared with the already published OSM layer `osm-pilot` (`waterway` lines, 1,168 km):

| Measure | SIAGUAPY | OSM |
|---|---|---|
| Water network in the bbox | 365 features, 1,133 km (825 km named, 23 distinct names) | 1,168 km of lines (636 km named, 78 distinct names) |
| Traces more than 100 m from any OSM line | **568 km (50 %)**, of which 391 km named | — |
| Names that do not appear in the pilot's OSM | 12 (Lago Ypacaraí, Arroyos Mbocayaty, Cacique Lambaré, Carumbé Cuá, Mboi'y, Nemby, Tayuazape, Yuquery, Yuquyry-Mi, Ríos Verde y Riacho Verde…), **several are just spelling variants** of OSM names (Yuquery/Yukyry, Tayuazape/Tayazuape) | — |
| Named basins covering the bbox | 29 intersecting polygons, 65 names in total in the country; e.g. Arroyos Itay, Lambaré, Mburicao, Ferreira, Ñemby, San Lorenzo, Capiatá, Ypacaraí | does not exist |
| Hydrographic units | 3 intersect the pilot: Ypacaraí y Patiño (52 % of the bbox), Piribebuy, Río Pilcomayo | does not exist |
| Floodable areas / wetlands | none (Wetlands = sediments, and excluded because of its conditions) | water bodies (`natural=water`) |

Honest reading: **SIAGUAPY's water network is a complementary source of names and traces, not better than OSM**
(unknown scale and accuracy, preliminary, no category); what **OSM does not have and is useful** is membership in an
**official basin and hydrographic unit** ("your point is in the X stream basin") and the missing names.
That is why the three layers are published as context, not as a replacement.

Examples: Limpio (−25.17 / −57.48) → *Cuenca Arroyo Itay*, unit *Ypacaraí y Patiño*. Downtown Asunción
(−25.282 / −57.636) → unit *Ypacaraí y Patiño*; the basin polygon that contains it **has no name** in the source
(«sin cuenca con nombre», "no named basin", is shown; none is made up).

## 4. What is published

`python -m pronostica_pipelines ingest hydro-siaguapy [--refresh]` (manual, outside `all`): downloads the 3 ZIPs once into
`data/raw/siaguapy/` (git-ignored, reused), reads the shapefiles with `pyshp`, checks that the `.prj` is UTM 21S,
reprojects to EPSG:4326 with `pyproj`, simplifies (Douglas-Peucker) and writes GeoJSON + `hydro-layer` manifest (the contract
did not change) with the URL, the ZIP's sha256 and the processing in `query`.

| Layer (`data/published/v1/hydro/`) | Contents | Simplification | Size |
|---|---|---|---|
| `siaguapy-unidades` | 20 hydrographic units, whole country (`kind=unidad-hidrografica`) | 200 m | 187 KB |
| `siaguapy-cuencas` | 781 basins, Eastern Region (`kind=cuenca`; 65 distinct names; empty name = no name is published) | 100 m | 1.31 MB |
| `siaguapy-hidro-pilot` | 365 water network lines clipped to the pilot (`kind=watercourse`, no category) | 10 m | 261 KB |

Total ≈ 1.76 MB. The complete national water network (24 MB) is **not** published: for rivers across the whole country there is already `osm-py-rivers`.
Names come in uppercase and are converted to title case without correcting spelling or accents; a name already corrupted in
the source (`CA�ADA`, invalid byte at origin) is discarded instead of guessed.

`db sync` loads the layers into `water_feature` without changes; migration `0004` excludes `cuenca` and `unidad-hidrografica` from
`nearest_water` (a point inside a basin would be at distance 0 from "water"). **The migration was not tested against a
real Postgres** (no database available); there is only a static test of the SQL.

## 5. On the web

- `/mapa`: panels «Unidades hidrográficas (MADES)» ("Hydrographic units"), «Cuencas (MADES, 2012)» ("Basins") and «Red hídrica del área piloto (MADES)» ("Water network of the pilot area"),
  off by default, with legend, attribution «Fuente: MADES – SIAGUAPY» ("Source: MADES – SIAGUAPY"), download date and legal status.
- Point card: «Curso de agua con nombre más cercano» ("Nearest named watercourse", combines OSM and MADES and states the source of the name),
  «Cuenca (MADES, 2012)» ("Basin") and «Unidad hidrográfica (MADES)» ("Hydrographic unit").

## 6. Limitations

- No declared license, terms or scale; preliminary water network; 2012 basins without the Chaco; overlapping basins
  with the same ID (the first named one containing the point is used).
- Units and basins are simplified management divisions, not the exact topographic basin; they are not suitable for delimiting
  anything. Belonging to a basin does not imply that a point floods.
- The `.prj` is assumed to be UTM 21S/WGS 84 (the text of the `.prj` is verified; some Hydrology coordinates exceed the
  zone, which is normal for the whole country).
