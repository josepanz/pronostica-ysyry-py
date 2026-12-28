# Published data contract (v1)

**Idioma / Language:** [Español](README.md) · [English](README.en.md)

The pipelines write to `data/published/v1/`; the web serves them at `<basePath>/data/v1/`; the API
(slice 2) will expose the same content at `/api/v1`. Validate with JSON Schema 2020-12.

| Published file | Schema |
|---|---|
| `sources.json` | `sources.schema.json` |
| `stations.json` | `stations.schema.json` |
| `series/{station_id}.json` (+ `series/{station_id}.csv`) | `series.schema.json` |
| `ingestion/runs.json` | `runs.schema.json` |
| `events/{code}.json` | `event.schema.json` |
| `annual-extremes/{station_id}.json` | `annual-extremes.schema.json` |
| `corrections/{station_id}.json` | `corrections.schema.json` |
| `dem/manifest.json` (+ `dem/*.tif`) | `dem-manifest.schema.json` |
| `hydro/{layer_id}.manifest.json` (+ `hydro/{layer_id}.geojson`) | `hydro-layer.schema.json` |
| `sar/manifest.json` (+ `sar/masks/*.tif`, `sar/permanent-water-*.tif`) | `sar-manifest.schema.json` |
| `sar/flooded-area.json` | `sar-flooded-area.schema.json` |
| `scenarios/manifest.json` (+ `scenarios/connect-level-*.tif`) | `scenario-manifest.schema.json` |
| `scenarios/trend-error-{station_id}.json` | `trend-error.schema.json` |
| `scenarios/water-profile.json` | `water-profile.schema.json` |
| `scenarios/flood-calibration.json` | `flood-calibration.schema.json` |
| `roads/pilot-roads.json` | `pilot-roads.schema.json` |
| `scenarios/zones.json` (+ `connect-level-<zona>.tif`, `protection-*.tif`, `defenses.geojson`) | `flood-zones.schema.json` |
| `scenarios/corridor.json` (+ `corridor-<tramo>.tif`, `dem/corridor-<tramo>.tif`) | `flood-corridor.schema.json` |
| `poi/places.json` | `poi.schema.json` |
| `pluvial/manifest.json` (+ `pluvial/ponding-*.tif`) | `pluvial-manifest.schema.json` |
| `rain/{area_id}.json` (+ `rain/{area_id}.csv`) | `rain-series.schema.json` |
| `rain/{area_id}.prelim.json` (+ `.prelim.csv`) | `rain-series.schema.json` (same contract; `dataset_version` says "PRELIMINAR" (preliminary)) |
| `glofas/{point_id}.json` | `glofas-series.schema.json` |
| `glofas/{point_id}.forecast.json` | `glofas-forecast.schema.json` |
| `outlook/{station_id}.json` | `outlook.schema.json` |
| `outlook/{station_id}.evaluation.json` | `outlook-evaluation.schema.json` |
| `evaluation-exog/{station_id}.json` | `exog-evaluation.schema.json` |
| `outlook/{station_id}.history.json` | `outlook-history.schema.json` |
| `outlook/{station_id}.reconstructed.json` | `reconstructed-series.schema.json` |
| `places/index.json` | `places-index.schema.json` |
| `return-periods/{station_id}.json` | `return-periods.schema.json` |
| `affected/latest.json` | `affected.schema.json` |
| `glofas-fit/{station_id}.json` | `glofas-fit.schema.json` |
| `upstream/{id}.json` | `upstream-series.schema.json` |
| `upstream/index.json` | `upstream-index.schema.json` |
| `press/{station_id}.json` | `press-levels.schema.json` |
| `news/latest.json` | `news.schema.json` |
| `emas/stations.json` | `emas-stations.schema.json` |
| `emas/latest.json` | `emas-latest.schema.json` |
| `automaticas/stations.json` | `auto-stations.schema.json` |
| `emas/daily/{año}.json` | `emas-daily.schema.json` |
| `emas/recent.json` | `emas-recent.schema.json` |

Conventions: dates `YYYY-MM-DD` (the source's local day, `America/Asuncion`), ISO-8601 UTC instants
with `Z`; explicit units; `null` when a value is not known (never an invented value).
Series CSV: UTF-8, separator `,`, columns `date,value,unit,quality,source_dataset`.
Incompatible changes ⇒ `v2/`, never edit `v1` in place.

`annual-extremes/{station_id}.json`: annual maxima and minima (m) transcribed by hand from a published
chart (see `transcription`, `source_image_url`, `evidence_sha256` and `notes`). It carries no dates for the
extremes; `partial_until` marks the incomplete year. Adding a new path is a compatible v1 change.

`corrections/{station_id}.json`: documented manual corrections that are applied in the published
series (reason, evidence with title and URL, who decided it and when). The corrected observation
appears in `series/` with `quality: "estimated"` and `raw_value` = the source's original text; the
file exists only if the station has at least one applied correction. Adding the path is a
compatible v1 change.

S4 (all DMH conventional stations) does not change contracts: the `series.source_dataset` of DMH daily
observations remains `dmh-nivel-rio-convencional`; `runs.dataset` distinguishes the
station (`dmh-convencional-<código>`); `stations[].location` is `null` if the official source does not
publish coordinates; `quality: "suspect"` follows the rule in `docs/data-sources/quality.md`.
`runs.json` keeps at most 5 runs per `dataset` (contract cap: 200).

`hydro/{layer_id}.manifest.json`: manifest of a hydrographic layer with the exact query, extraction
date, licence/attribution, count, bbox, simplification tolerance (m) and files with `sha256` and
`bytes`. The GeoJSON (`FeatureCollection`, WGS84, coordinates to 5 decimals) carries per entity
`properties: {id, kind, name?}` with `kind` ∈ `river|stream|canal|drain|ditch|water`. Current layers:
`osm-pilot` (detail, pilot bbox, ≤5 MB) and `osm-py-rivers` (Paraguay rivers only, ≤3 MB). Adding the
paths is a compatible v1 change (it does not alter any existing schema).

`evaluation/{station_id}.json` (`evaluation.schema.json`, slice 0.5): **retrospective** evaluation of
level baselines (persistence, persistence with trend, moving average, Ridge with lags, AR, HistGradientBoosting)
at 1–7 days. **It is not an operational forecast** and none is published. Rolling-origin with monthly retraining and
expanding train set; hyperparameters and scalers only inside each fold's train set; `test_period` (all of 2025) is
reported separately (`metrics[].period = "test"`). `metrics`: MAE/RMSE/bias in metres (`bias = pred − observado`), `mase` =
model MAE ÷ persistence MAE on the same rows, `n` = origin–horizon pairs, `coverage_p10_p90` = fraction
of observations inside the empirical residual interval (nominal 0.80). `subset`: `crecida` (flood) = level at the origin ≥
P90 of the fold's train set; `normal` = the rest. `skipped_origins` counts what was omitted because of gaps (nothing is ever interpolated).
`conclusion_text` is generated by the code with fixed rules from the numbers. Adding the path is a compatible v1 change.

`rain/{area_id}.json` (S5, 0.5): daily **areal** precipitation (mean in mm/day of the CHIRPS cells whose
centre falls in `bbox`; `cells_used` = cells with data that day). `dataset_version` names the exact product and
version; `gaps` lists ranges that the source does not publish (they are not interpolated); `limitations` is mandatory.
The day is the source's **UTC day** (not shifted to local time). CSV: `date,value,unit,cells_used,source_dataset`.
Adding the path is a compatible v1 change. The Open-Meteo forecast is not published: the browser
queries it directly and it has no contract of its own.

`sar/` (S15, water observed by Sentinel-1 radar): `flooded-area.json` carries one record per pass over the pilot area
(`status` = `ok` if it covers ≥ 95 % of the area, `partial` if it is a strip, `low_coverage` if it is unusable) with dB threshold (raw and
applied Otsu, `threshold_clamped`), `flooded_km2` (water outside the permanent channel), `channel_water_km2`,
agreement with JRC (`jrc_precision`, `jrc_recall`), `level_m` (DMH Asunción level of the same local day, `null` if there
is none) and `mask` (path or `null`). `manifest.json` indexes the published masks (`reason` = `evento` | `pico-nivel` |
`pico-area-sar`, with `sha256`/`bytes`), the source/licence/attribution, the method, the computed validation and the
limitations. `uint8` COG masks on the DEM grid (EPSG:4326, 1440×1260): 0 no water · 1 water outside the channel ·
2 water in the permanent channel · 255 no data. Always label "observado por satélite (radar), estimación automática,
puede fallar" (observed by satellite (radar), automatic estimate, it may fail). Adding the path is a compatible v1 change.
S14 (complementary hydrological sources; all are new paths ⇒ compatible v1 change):

- `glofas/{point_id}.json`: daily **modelled** discharge (m³/s) from GloFAS v4 via Open-Meteo, `kind: "modelado"` (modelled) always. `reanalysis` (`consolidated_v4`) and `operational` (archived `forecast_v4`) are arrays of `[fecha, caudal]` (date, discharge) rows (days with no data are omitted); `grid` is the cell actually used (the API snaps to its ~5 km grid) and `selection_note` explains the choice. `glofas/{point_id}.forecast.json`: quantiles of the 50-member ensemble, `columns` fixes the order `[date, control, mean, p10, p25, p50, p75, p90, min, max]`; it is replaced on every daily run.
- `glofas-fit/{station_id}.json`: **evaluation** (not forecast) of the relationship GloFAS discharge ↔ DMH level over the overlap: correlations, best lag, isotonic fit (knots `discharge_m3s` → `level_m`), error in metres with a 50/50 temporal split, breakdown by stretch and a `verdict` generated by the code with fixed rules.
- `upstream/{id}.json`: **observed** level of upstream/neighbouring stations (ANA Brazil, INA Argentina) as `[fecha, nivel_m, calidad]` (date, level_m, quality) rows; `qualities` explains each code (`c` ANA consistent, `b` ANA raw, `t` daily mean of ANA telemetry, `o` INA reading). `datum_note`: the gauge zero is local and is **not** comparable with the DMH. `upstream/index.json` lists the published stations.
- `press/{station_id}.json`: levels cited by the press in 2026 (`quality: "press"`, lower than the DMH), each with the quoted sentence, URL, outlet, publication date and `quote_verified` (the quote was found verbatim on the page). It is a **separate** series: it is never mixed with `series/`.

S35 (external sources, experimental; all under `external/`): `summary.json` (`external-summary`, read by the web), `glofas-seasonal.json` (`external-seasonal-discharge`), `era5land.json` and `seas5.json` (`external-basin-monthly`), `imerg.json` (`external-rain-daily`), `swot.json` (`external-swot`), `water.json` (`external-water-extent`), `evaluation.json` (`external-evaluation`) and `ana/{id}.json` (`upstream-series`). Each file exists only if its source answered. `sources.json` gains the optional fields `kind`, `frequency` and `requires_account`.
