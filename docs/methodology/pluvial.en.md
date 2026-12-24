# Methodology — waterlogging from rain (S20)

**Idioma / Language:** [Español](pluvial.md) · [English](pluvial.en.md)

> **Experimental, unofficial** indicator, separate from river risk. It is neither a waterlogging map nor a forecast.

## What it is
A place has «riesgo de anegamiento por lluvia» ("risk of waterlogging from rain") when (a) it falls in a **depression** of the relief (or within ≤ 2 cells ≈ 60 m)
**and** (b) **heavy rain** is forecast for the chosen dates. It can happen even if the river does not reach it.

## Depressions (pipeline `python -m pronostica_pipelines pluvial build`)
- Input: Copernicus GLO-30 DSM of the pilot (Gran Asunción–Limpio, 1440×1260, ~30 m) and the same river seeds as the scenarios.
- **Priority-Flood with pointers** (Barnes et al. 2014): water leaves through the grid edges and through the Paraguay River channel.
  `fill_depth = fill_level − elevation` (`profundidad_de_relleno = nivel_de_relleno − elevación`; how much water fits before overflowing). Each cell points to the neighbour from which
  it was reached; walking that tree backwards gives the **contributing area** (flow accumulation, in cells).
- **Classes** (uint8, band 1): 0 no depression · 1 shallow (depth ≥ 0.5 m) · 2 deep (≥ 1 m); patches of < 4 connected cells
  (≈ 0.36 ha) are discarded as single-pixel noise. Band 2: contributing area in classes (<4, 4–15, 16–63, 64–255, ≥256 cells).
  The 0.5 m / 1 m / 4 cell thresholds are **our own design criterion**, not values from a source (they are recorded in the manifest).
- Result in the pilot: 48,498 shallow cells and 43,710 deep ≈ 79 km² (out of ~1,600 km²). Artefact: `pluvial/ponding-gran-asuncion-limpio.tif`
  (COG, 2 bands, 0.63 MB) + `pluvial/manifest.json` (contract `pluvial-manifest`).

## Limits (important)
- The DSM includes **buildings, trees, bridges and embankments**: a «depression» may in reality be an obstacle with a culvert, or a
  model error. The vertical error is in metres: the class indicates **susceptibility, not water depth**.
- **The official storm drain network (municipalities, ESSAP, MOPC) is not public**: drainage capacity **is not modelled**. The drains, ditches and
  culverts from OpenStreetMap (`waterway=drain|ditch`, `tunnel=culvert`; layer `hydro/osm-pilot-drainage`, ODbL) are shown in `/mapa` only
  as context, with that warning; they are very incomplete.
- Streams and canals are not outlets in the calculation (only edges and the Paraguay River): their low areas show up as depressions.
- There is no validation with real waterlogging events: no accuracy is claimed. It only exists for the pilot.

## Heavy rain: thresholds (NOT official)
The DMH does not publish a single numeric threshold (its recent warnings speak of accumulations of 40–150 mm). General references are used, labelled as such:

| Threshold | Value | Origin |
|---|---|---|
| Heavy rain day | ≥ 20 mm/day | R20mm index (ETCCDI/WMO), <https://etccdi.pacificclimate.org/list_27_indices.shtml> |
| Rain by intensity | ≥ 7.6 mm/h | AMS classification (heavy rain), as cited by Wikipedia «Rain»; the AMS glossary returned 403 when queried |
| Very heavy rain day | ≥ 50 mm/day | order of magnitude of the accumulations in recent DMH warnings; **our own criterion** |
| Minimum probability | ≥ 50 % | "more likely than not"; **our own criterion** |

Warning: `warning` if the place is in a depression **and** (very heavy rain, or a deep depression with heavy rain); `watch` if it is in or next to a
depression and there is heavy rain; without heavy rain there is no warning. Code: `apps/web/lib/citizen/{rain,pluvial}.ts` (tests `placeRain`, `pluvial`).

## Rain forecast per place
It is queried from the browser (`api.open-meteo.com/v1/forecast`, `forecast_days=16`, `daily=precipitation_sum,precipitation_probability_max`,
`hourly=precipitation`, zone `America/Asuncion`); attribution «Weather data by Open-Meteo.com (CC BY 4.0)». Amount and probability come from a model and
fail more the further out. Beyond 16 days no rain is shown (no free, evaluable seasonal rainfall forecast is incorporated).

## Where it is shown (S21)
- **Map layer** «Zonas donde se junta el agua de lluvia» ("Areas where rainwater collects") (optional, off by default) in `/mapa`, `/me-llega-el-agua` and `/escenarios`: the published raster
  (`pluvial/ponding-gran-asuncion-limpio.tif`, band 1) is decoded in the browser with geotiff.js and drawn as a MapLibre `image` source with the bounds from the manifest
  (same approach as the SAR masks). Two classes: **shallow** (fill ≥ 0.5 m) and **deep** (≥ 1.0 m), with the thresholds read from the manifest; the colours come from the tokens
  `--color-ponding-shallow` / `--color-ponding-deep` (light and dark). The footer repeats the limits: DSM with buildings and trees, pilot area only, not validated with real events, and
  drainage not modelled because the official storm drain network is not public. The OSM drains and culverts (context only, dotted violet line, from zoom 10) are enabled from the same panel.
- **Point card in `/mapa`**: «Anegamiento por lluvia» ("Waterlogging from rain"): inside a shallow/deep depression, less than 60 m from one, or none; «fuera del área piloto» ("outside the pilot area") outside the manifest crop.
  Plus the warning (depression + heavy rain in the 16 days) with the same rule as above.
- Code: `lib/pluvial/{raster,overlay}.ts` (query by coordinates and drawing; tests `pluvialRaster`, which also checks the published raster against the manifest `stats`), `components/PondingLayerPanel.tsx`.
