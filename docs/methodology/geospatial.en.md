# Geospatial methodology

**Idioma / Language:** [Español](geospatial.md) · [English](geospatial.en.md)

What the point card computes, with which data, and what it does **not** mean. Informative estimate; it is not an
official alert and does not replace instructions from the authorities.

## 1. Elevation and slope (existing DEM)

- **Data**: Copernicus DEM GLO-30, clipped by region (`pipelines/config/regions.yml`) and published as GeoTIFF in
  `data/published/v1/dem/`. It is a **DSM** (surface: includes buildings and vegetation), ~30 m, vertical datum EGM2008.
- **Elevation**: value of the cell containing the point, rounded to 1 m, read in the browser (geotiff.js).
- **Slope**: Horn's method on the 3×3 window around the cell, with the cell size in metres according to latitude. It is
  not computed at the edge of the clip or if there are cells with no data.
- It is **not** the height of a dwelling or the floor elevation, and it is not comparable with the gauge zero of the stations.

## 2. Hydrography (OpenStreetMap, ODbL)

- **Source**: OpenStreetMap via the Overpass API, manual command `python -m pronostica_pipelines ingest hydro-osm`
  (one query per layer, no automatic retries, 300 s timeout). The exact query and the extraction date (and the OSM
  database timestamp reported by Overpass) are kept in each layer's manifest.
- **Pilot layer `osm-pilot`** (pilot region bbox): `waterway=river|stream|canal|drain|ditch` and `natural=water`
  (ways and multipolygon relations; rings are rebuilt by joining `outer` fragments and those that do not close are
  discarded). 5 m Douglas-Peucker simplification. 5 MB cap.
- **National layer `osm-py-rivers`**: only `waterway=river` within the area ISO3166-1 = PY. 150 m simplification.
  3 MB cap. Large rivers are centre lines, not channels with banks.
- Coordinates to 5 decimals (~1 m). Each entity keeps the OSM `id` (`way/…`), `kind` and `name` if present.
- **Licence**: ODbL 1.0, © OpenStreetMap contributors. Derived layers are redistributed under the same licence and the
  attribution is shown on the map and on the card.
- **SIAGUAPY/MADES**: see §2b.

## 2b. Basins, hydrographic units and MADES water network (SIAGUAPY)

- **Source**: shapefiles of the MADES National Water Inventory (<https://siaguapy.mades.gov.py/inventario-nacional-del-agua>),
  manual command `python -m pronostica_pipelines ingest hydro-siaguapy`: reading the shapefile (UTM 21S), reprojection to
  EPSG:4326, Douglas-Peucker simplification and, for the water network, clipping to the pilot bbox. Layers: `siaguapy-unidades`
  (20, 200 m), `siaguapy-cuencas` (781, 100 m; Eastern Region only, 2012) and `siaguapy-hidro-pilot` (365 lines, 10 m).
- **Conditions**: the source **declares no licence, terms or scale**. It is used as public information (Law 5282/2014)
  with the attribution "Fuente: MADES – SIAGUAPY" (Source: MADES – SIAGUAPY), by decision of the project owner (2026-12-20); it is not an open licence.
  The Wetlands file carries in its metadata a restriction of "official use, no delivery to third parties": it is not used.
  Details, comparison with OSM and citations in `docs/data-sources/siaguapy.md`.
- **On the card**: "Cuenca (MADES, 2012)" (Basin) and "Unidad hidrográfica (MADES)" (Hydrographic unit) by point in polygon (overlapping basins: the
  first one with a name that contains the point; a polygon without a name is not labelled) and "Curso de agua con nombre más
  cercano" (Nearest named watercourse), which takes the closest between OSM and MADES and indicates which one the name comes from.
- **What it adds over OSM** (pilot): complementary lines and names (50 % of the MADES network is more than 100 m from
  any OSM line; 12 names absent from OSM, several of them spelling variants) and, above all, membership in the official
  basin and hydrographic unit, which OSM does not have. It is not more accurate than OSM.
- **Limitations**: water network "preliminary" and without category; 2012 basins without the Chaco and many unnamed; units
  and basins are simplified management divisions, not the exact topographic basin; belonging to a basin does not imply
  that a point floods; names in title case without spelling correction (those already corrupted at source are discarded).

## 3. Distance to the nearest watercourse

- Computed **in the browser** (`apps/web/lib/geo/hydro.ts`, pure module with tests): minimum distance from the point to
  all segments of the layer, on a local equirectangular plane centred on the point (standard series for metres per
  degree). Negligible error at the distances of interest (< ~50 km); for longer distances it is an estimate.
- Water polygons are measured by their **edge**; a point inside a water body will show the distance to the shore.
- Inside the pilot bbox the pilot layer is used; outside it, the national one (rivers only) with a notice of lower detail.
- The type (river, stream, canal, drain, ditch, water body edge) is reported, and the name if OSM has it.

## 4. Preliminary topographic exposure indicators

The card presents three **independent** indicators: DSM elevation, slope and distance to the channel. They are not
combined into an index or a traffic light: there are no validated thresholds.

## 5. Limitations

- OSM is collaborative: it may **omit channels, canals and drains** (common in urban areas) or have errors in layout and
  name. A large distance does not guarantee the absence of nearby water.
- **Being close to a watercourse does not imply that the point floods**, nor does being far imply that it does not:
  flooding depends on river level, rain, drainage, works and the real ground elevation.
- The 30 m DSM does not resolve streets, dwellings or drainage works.
- Simplification shifts the lines by up to the stated tolerance (5 m pilot, 150 m national): do not use it to delimit
  channels, banks or public domain strips.
- The layers are a snapshot as of the extraction date; they are updated only by running the manual command.
- The SIAGUAPY layers are context: they are not mixed with OSM into a single water map or a risk index.
