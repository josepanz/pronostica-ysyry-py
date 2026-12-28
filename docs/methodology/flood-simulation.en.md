# Hypothetical water-level scenarios (topographic screening)

**Idioma / Language:** [Español](flood-simulation.md) · [English](flood-simulation.en.md)

> **S31 (2026-12-24):** Concepción, Alberdi and Pilar are now active and there is a 90 m corridor: see the «S31» section at the end (it supersedes the S28 withdrawals).
>
> **S24 (2026-12-23):** the terrain, the river profile, the calibration and the streets changed; read the «S24» section at the end first. The rest of the document describes the base method (priority-flood) and the S11–S22 assumptions.
>
> Status: **Phase 0/1** of spec §10.4. This is a relief-based *screening* exercise, not a flood map, a
> forecast or a risk map. Every output carries the fixed notice (quoted in Spanish, as shown in the interface, followed by its translation):
>
> «Escenario hipotético calculado solo con el relieve (DSM 30 m). No considera caudal, duración, diques,
> desagües ni edificios. No es una predicción ni una alerta.»
> *("Hypothetical scenario calculated from relief only (DSM 30 m). It does not consider discharge, duration, levees,
> drains or buildings. It is not a prediction or an alert.")*
>
> And, when the level comes from a projection: «Estimación no oficial para orientarte y prepararte. No es una alerta
> ni un pronóstico oficial. Seguí a la DMH, la SEN y tu municipalidad.»
> *("Unofficial estimate to help you get oriented and prepare. It is not an alert
> or an official forecast. Follow the DMH, the SEN and your municipality.")*

## 1. What it calculates

For each cell of the DEM (Copernicus GLO-30, DSM 30 m, EGM2008, Gran Asunción–Limpio crop, 1440×1260 cells)
it calculates **`connect_level`**: the minimum water-surface level (m a.s.l., EGM2008) at which that cell becomes
connected to the Paraguay River by an 8-neighbour path whose highest point does not exceed that level. Formally, the minimum
over seed→cell paths of the maximum elevation along the path (*minimax* criterion, «connected bathtub»).

With that, "is this cell connected to the river when the water is at `h`?" is just `connect_level ≤ h`. A low cell
behind a high rim (an isolated basin) is **not** considered connected until `h` exceeds the rim.

Implementation: Priority-Flood (Barnes et al., 2014) with a priority queue (`heapq`), each cell is enqueued once,
O(N log N). No-data cells are barriers. Code: `pipelines/pronostica_pipelines/scenarios/connect.py`. It is
checked against a brute-force relaxation on a small random DEM (`tests/test_scenarios.py`).

### Seeds (river water cells)

OSM `kind=river` lines from the pilot layer (`hydro/osm-pilot.geojson`) whose name contains «Paraguay» (32 ways,
3,638 cells rasterised with `all_touched`). Main channel only: tributaries (the Itay, Yukyry and Salado streams,
the Pilcomayo riacho, etc.) are **not** seeds; they flood through connectivity when the level reaches them.

- We tried adding the OSM water bodies (`natural=water`) that touch the channel: they raised the p95 of the seed
  elevation from 55 m to 61.6 m (high-ground lagoons treated as if they were river) and distorted the low levels. They
  were discarded. Isolated water bodies are never seeds.
- Copernicus Water Body Mask (WBM): not used (access to it was not evaluated in this phase). `seeds.wbm = null`.
- In the DSM, the Paraguay channel is flattened at 54–55 m: the seed takes that elevation (not a real water level).

Published result: `data/published/v1/scenarios/connect-level-gran-asuncion-limpio.tif` (COG Float32, DEFLATE +
predictor 3, values rounded to the cm, nodata −9999, **3.65 MB**) and `scenarios/manifest.json`
(contract `contracts/scenario-manifest.schema.json`). It is regenerated with `python -m pronostica_pipelines scenarios build`
(manual; ~3 s of algorithm compute, ~4 s in total not counting Python start-up).

### Aggregates by elevation

Every 0.25 m, within the suggested useful range: area (km²) and number of cells with `connect_level ≤ cota` (elevation) (cell area varies with
latitude). **It includes the channel itself** and is connected relief area, not flooded area. Useful range =
p5 of the seed elevation (54.0 m) to p95 + 15 m (70.0 m).

## 2. Two ways of choosing the level

### a) Hypothetical elevation (m a.s.l., EGM2008)

The user chooses an elevation; it is not derived from any reading, forecast or historical peak. **Broad depth
classes** are shown (0–0.5 / 0.5–1.5 / >1.5 m above the DSM), with a pattern in addition to colour. Decision: they are shown because the
user chose the level (no datum uncertainty is in play); even so they are indicative, because the DSM includes
buildings and vegetation and has ± several metres of vertical error. No numeric depth is shown.

### b) Level on the Asunción gauge → water elevation

> **Scope change (2026-12-20).** The initial version of the slice forbade converting river readings into elevations because
> the gauge zero was not public. Evidence appeared: the zero of the Port of Asunción gauge is
> **54.04 m a.s.l.** and CEMIT-UNA verified it in 2024, measuring **54.1073 m** (difference ~7 cm), with DMH-DINAC and FIUNA.
> Source: <https://cemit.una.py/verificaron-valor-de-la-cota-cero-del-rio-paraguay/> (published 2024-10-16;
> accessed 2026-12-20). Curated data in `pipelines/curated/gauge_datum.yml`.

```
cota_agua(punto) = cero + nivel + pendiente · distancia_norte
banda baja  = cero + nivel_bajo − U + min(s·d)      («surely connected»: connect_level ≤ banda baja)
banda alta  = cero + nivel_alto + U + max(s·d)      («possible»: between banda baja and banda alta)
```

(`cota_agua(punto)` = water elevation at a point; `cero` = gauge zero; `nivel` = level; `pendiente` = slope; `distancia_norte` = northward distance; `banda baja` / `banda alta` = low / high band; `nivel_bajo` / `nivel_alto` = low / high level.)

Assumptions (all declared, none measured):

| Assumption | Value | Why |
|---|---|---|
| Gauge zero | 54.04 m a.s.l. | CEMIT-UNA 2024 (measured 54.1073) |
| Datum | the source says «sobre el nivel del mar» ("above sea level") without naming the datum; it is treated as «m a.s.l. local (SGM)». The DEM uses EGM2008. **Difference not quantified** | — |
| Datum uncertainty | ±1 m | assumption |
| DEM vertical uncertainty | ±2 m | assumption; the DSM includes built-up areas and vegetation |
| Combination | quadrature √(1²+2²)=2.24 → rounded to **U = ±2.5 m** | simple and conservative |
| Upstream water slope | band of 0 to 3 cm/km | assumption, no measurement |
| Distance | straight line north from the port (`Δlat·111,19 km`) | approximates river distance; south of Asunción the low band *descends* (≤0.4 m at 13 km) |
| Low/high level | the source's range (DMH 8.39–9.12; trend p10/p90 band); without a range, equal to the central value | — |

The result is in **three classes**, not an exact line: *surely connected* (solid), *possible* (hatched) and *not connected according to
the relief*. In the point card: margin = `connect_level − cota_agua`, with its range, and the classification «connected /
uncertainty zone / connection unlikely». The uncertainty zone is equivalent to «|margin| ≤ 2,5 m», widened by the
slope band (which is why it is classified against the band and not only against the central value).

### Level sources (`/escenarios` and point card)

1. **Latest observed**: `stations.json`/published series (DMH, accumulated 15-day window).
2. **Official DMH forecast**: curated preset (`pipelines/curated/level_presets.yml`): 8.75 m for 24-12-2026
   (DMH projection of 17-12-2026 14:25, via La Nación). It only covers that date; for any other date the website says there is no
   official forecast. **The range 8.39–9.12 m was reported by the project coordination and does not appear in the text of the article
   consulted**: the preset marks it `range_verified: false` and the website says so.
3. **Observed trend** (extrapolation): linear regression over the last 3 or 7 days, extrapolated to the target
   date (today…+14 days from the latest observation). Band = extrapolation + empirical p10/p90 quantiles of the error
   at *h* days, calculated by backtest over the whole 2021–2025 series (`scenarios/trend-error-dmh-2000086218.json`,
   contract `trend-error.schema.json`, module `scenarios/trend.py`). The p10–p90 width is forced to be non-decreasing with *h*
   (at 14 days ≈ ±0.78 m with a 7-day window). **Labelled «extrapolación de tendencia: el río puede frenar o
   acelerar; no es un modelo hidrológico»** *("trend extrapolation: the river may slow down or speed up; it is not a hydrological model")*. Limitations: the training data reaches 5.35 m and the current level is 8.26 m
   (the band may underestimate); the error does not distinguish season or whether the river is rising or falling.
4. **Manual level** (−2 to 15 m).

**Projection in the citizen view (`/me-llega-el-agua`)**: the 7-day straight line exaggerates at 2 weeks (with the data of
20-12-2026 it gave 10.8–12.4 m), so the view uses a more cautious rule, only in `apps/web/lib/citizen/`
(`/escenarios` keeps the sources above unchanged):
today = observed; up to the DMH forecast date = linear interpolation observed → DMH, with a band that starts at 0 and grows
with the backtest p10/p90 quantiles without exceeding the DMH range; after that date, the last DMH value is
held and the band starts from the DMH range and widens with p10/p90 at *h* = days from that date; without a current DMH forecast, a
**damped** 7-day trend (level_h = last + slope · Σ φ^i, φ ∈ {0.5; 0.7; 0.8; 0.9; 1.0} chosen by lowest 7-day MAE
in the 2021–2025 backtest: φ = 0.9; `damped` block of `trend-error`). The «worst case» (undamped straight line) is a secondary
switch and never feeds the green/yellow/red rule.
5. **Historical references**: 1983 peak (9.01 m, DMH/ANNP), annual maxima 1992 (8.55), 2015 (7.88), 2019 (7.58)
   from ANNP (manual transcription of a chart, without a second reader).

## 3. Web

Page `/escenarios`. The `connect_level` raster and the DEM are uploaded to the GPU as `R32F` textures (WebGL2) and drawn
in a MapLibre `CustomLayerInterface` with a fragment shader: the pixel is water if `connect_level ≤ umbral` (threshold); the
threshold is a *uniform* (animating the level recalculates nothing on the CPU). If float textures fail, it is encoded to RGBA8
(24 bits, nodata = alpha 0) in the browser and the shader decodes it (`?tex=rgba8` forces that mode for testing).
The decision to encode in the browser and not in the pipeline avoids publishing a second raster of ~7 MB.

- The animation goes from the channel level (gauge level equivalent to the median seed elevation) to the chosen
  level; adjustable speed, pause, step by step (0.25 m), position bar.
- State in the URL: `?fuente=cota&h=62.5` or `?fuente=dmh|ultimo|tendencia|manual|preset&fecha=YYYY-MM-DD&ventana=3|7&nivel=8.9&preset=pico-1983`.
- Export: PNG of the map with the notice and parameters embedded, and a JSON of parameters (method, version, hashes
  of the raster and the DEM, elevation/level, band, assumptions, date) — RF-007/008.
- Accessible: native keyboard-operable controls, legend with a pattern (not colour alone; blue/amber suitable for
  colour blindness), alternative table with the area by elevation (every 1 m) and a chart of area vs elevation with the current position.
- **3D view omitted.** There is a free, keyless elevation source (Terrarium on AWS Open Data), but a custom
  layer would be drawn flat over the 3D terrain and drawing over relief could not be verified; no commercial
  tiles were used.

## 4. Limitations (read them before using a result)

- **DSM, not terrain.** It includes buildings and vegetation; at 30 m it does not see streets, walls, embankments or drains. A
  1 m embankment may not exist in the model; a tree canopy may look like a hill.
- **No hydraulics.** There is no discharge, duration, flood routing, backwater, local rain, water table, urban drainage, levees
  or pumping. «Connected» means *a path of cells below the level*, not «it floods».
- **Datum and zero**: ±1 m assumed between «m a.s.l. local» and EGM2008; DEM ±2 m. With U = 2.5 m, on flat terrain (the
  low Chaco, the Bañado Sur) the «possible» zone spans hundreds of km²: that is the real uncertainty, not a drawing defect.
- **River slope** assumed (0–3 cm/km) and straight-line distance.
- **OSM seeds**: they may be incomplete or misaligned; the channel in the DSM is flattened.
- **A single level for the whole area**, applied simultaneously (steady state); in reality the water takes
  hours or days to arrive.
- The DMH projection belongs to another organisation; the linear trend is an orientation exercise.

## 5. What would be missing for a Phase 2

1. **Gauge zero elevation with an explicit datum** and its relation to EGM2008/SGM (today: assumed ±1 m), ideally
   published by the DMH (request in progress) and with a real river slope profile (cross-sections, discharge measurements).
2. **DTM / LiDAR / photogrammetry** (terrain without buildings or vegetation, ≤5 m) and works (levees, embankments, canals).
3. **Hydraulic engine** (e.g. 2D shallow water or inertial, of the LISFLOOD-FP type) with hydrographs, Paraguay
   backwater into the tributaries and urban drainage.
4. **Calibration and validation** against observed events (1983, 1992, 2014–2019, 2026) with extent maps (Sentinel-1
   SAR, imagery) and high-water marks; spatial skill metrics.
5. A validated hydrological forecast of the river level (today there is only a one-off official projection and an extrapolation).

## 6. Reproducing

```bash
python -m pronostica_pipelines flood build          # (S24, current) FABDEM + channels + profile + calibration + streets → scenarios/*, roads/*, optical/*
python -m pronostica_pipelines scenarios build      # (legacy) uncalibrated DSM only: overwrites connect-level and the manifest; do not use without rerunning `flood build`
cd pipelines && python -m pytest tests/test_scenarios.py
cd apps/web && npm run lint && npm run typecheck && npm test && npm run build
```

## S20 — what is drawn on the map (blue = the most likely)

Before (S11–S16) blue was the **low** band (`nivel_bajo − U`) and amber the **high** one. With the months-ahead outlook the blue almost
disappeared and the amber did not change from one date to another, so the map did not answer «does it reach or not?». Since S20:

```
cota central (azul)  = cero + nivel_central + pendiente_media · distancia_norte        (pendiente_media = (min+max)/2)
cota peor caso (ámbar rayado) = cero + nivel_alto + U + pendiente_máx · distancia_norte  (visible by default, can be hidden)
línea «hoy»          = cero + último nivel observado + pendiente_media · distancia_norte
```

(`cota central (azul)` = central elevation, blue; `cota peor caso (ámbar rayado)` = worst-case elevation, hatched amber; `pendiente_media` = mean slope; `línea «hoy»` = "today" line; `último nivel observado` = latest observed level.)

- **How the vertical uncertainty enters (U = ±2.5 m of datum and DEM):** it does NOT shift the blue. It is an unknown, symmetric error:
  subtracting it (the previous «sure» band) erased the water; adding it would assert water that is not the most likely. It enters in (a) the amber
  «could reach» hatching (high level + U) and (b) the 🟢🟡🔴 rule (1 m margin above that worst case). The central level is the median of the
  outlook, the DMH central value or the damped trend; the high level, the p90 or the end of the range.
- **🟢🟡🔴 rule (`classifyPlain`, with tests):** 🔴 if `connect_level ≤ cota central` (central elevation) (it reaches with the most likely); 🟡 if it does not reach with
  the most likely but `connect_level ≤ cota peor caso + 1 m` (worst-case elevation) (it reaches only in the worst case or the margin is under 1 m); 🟢 if it stays
  more than 1 m above the worst case. In the outlook (> 14 days) 🟢 requires 0.5 m more.
- **Text, colour and map come from the same band** (`waterBand` / `mapWaterParams` in `apps/web/lib/scenarios/`; `paintClassAt` is the
  TypeScript mirror of the shader and is tested against `answerForPlace`). Each place first says yes/no for the most likely, with the
  height of the water above the DSM relief in cm (deliberately rounded: the DSM includes buildings and trees), and separately the worst case.
- `/escenarios` uses the same blue and the same optional amber hatching; the «hypothetical elevation» mode keeps the depth classes.
- «From / to» range and ▶: see `apps/web/lib/citizen/range.ts` (daily up to 21 days, weekly after; the link carries `desde`, `hasta`, `fecha`).

## S22 — retrospective (past dates)

**Range.** «Desde» ("from") and «hasta» ("to") can go backwards to the first date with a usable level at the station that drives the simulation (Asunción): `min = history.start` = **1910-01-02** (reconstructed series `outlook/dmh-2000086218.reconstructed.json`; the published DMH series starts on 2021-01-01). The other stations do not drive the simulation (the model uses only Asunción). Ranges can cross from past to future (e.g. 1 Dec → end of January). Without the reconstructed series, the minimum reverts to today (previous behaviour). The link (`desde`, `hasta`, `fecha`) is clamped to `[min, hoy + 1 año]` (`hoy` = today, `año` = year); a lone past `fecha` is equivalent to that single day.

**Past shortcuts** (`pastQuickRanges`, only those that fall within `[min, hoy]`):

| Button | Rule |
|---|---|
| Hace 1 semana / Hace 1 mes (1 week ago / 1 month ago) | from today − 7 (or − 30) days to today |
| Inicio de la crecida (1 oct) (Start of the flood, 1 Oct) | from the radar's `event_window_start` (2026-10-01) to today: **project convention**, not a hydrological threshold |
| Pico 1983 / 1992 / 2014 / 2019 (1983 / 1992 / 2014 / 2019 peak) | ±10 days around that year's daily maximum in the series (measured or reconstructed), only if the series has that year. Note: the reconstructed 1983 maximum is 8.83 m (29-05, plateau until 31-05) vs. 9.01 m documented (ANNP/DMH); `/eventos/1983` shows both separately (S19: difference −0.18 m = epoch offset of −0.39 m applied vs −0.21 m that the maximum of that year would imply) |

The button is highlighted only if «desde» and «hasta» match the rule exactly (also when choosing in the calendar).

**Level of a past date** (`lib/history/level.ts → pastLevel`, used by `riverForDate` —text, colour, map— and by `/escenarios`):
1. DMH reading → «medido por la DMH» ("measured by the DMH"), no band;
2. reconstructed series `p` → «reconstruido a partir de Puerto Pilcomayo (INA), ±σ m» ("reconstructed from Puerto Pilcomayo (INA), ±σ m"); band = value ± σ (0.11 m since 1980; 0.186 m before);
3. `i` (interpolated gap ≤ 5 days) with its σ; `r` (press) is provided for but there are no rows today;
4. no data → no water is drawn. Before 1980: notice that there is no independent verification. The DMH always overrides the proxy for the same day. The future logic (today onwards) did not change.
The answer is worded in the past tense («that day the river was at… / the water reached / did not reach this place, according to the relief»); the amber hatching reads «could have reached (counting the uncertainty)»; the trend «worst case» only exists going forward.

**▶.** Up to 21 days: 1 day at a time; up to 366 days: weekly; more: monthly; more than ~10 years: quarterly. Each frame shows its source (measured / reconstructed / official forecast / own estimate / outlook) and whether there is satellite imagery. The map camera does not move during ▶.

**`/escenarios`.** New source «Histórico (medido o reconstruido, fechas pasadas)» ("Historical (measured or reconstructed, past dates)") (today or earlier). «Tendencia» (trend) and «Perspectiva» (outlook) with a past date are resolved with the same historical data so that ▶ crosses from past to future. The satellite layer on its own proposes the pass with a mask within ±3 days of the date.

**Limits.** Before 2021 every level is a reconstruction with a fitted offset (not readings); the shape of the water has not been validated on past events; the current DSM does not reflect changes in relief or defences from past periods.

**Header and combined source (S22).** Both screens show above the map an always-visible header: «Simulación del 1 de diciembre de 2026 al 31 de enero de 2027 · mostrando: martes 24 de diciembre de 2026 — río en Asunción 8,75 m (fuente)» ("Simulation from 1 December 2026 to 31 January 2027 · showing: Tuesday 24 December 2026 — river at Asunción 8.75 m (source)"), with a progress bar and the ends of the range, which changes on each ▶ frame. `/escenarios` opens by default with the **Combinada (recomendada)** ("Combined (recommended)") source, which calls the same `riverForDate` as the citizen view (`lib/scenarios/combined.ts`): same date ⇒ same level, same band and same blue/amber; in the point card it repeats the verdict of «¿Me llega el agua?» ("Does the water reach me?"). The other sources are in the «Avanzado» ("Advanced") group, with a line of explanation and the notice «Esta fuente puede diferir de ¿Me llega el agua?» ("This source may differ from Does the water reach me?"). During ▶ the map can be zoomed out/moved: it is only reframed when the user chooses a place (`focus.n`), never per frame.

## S24 — more realistic simulation (terrain without buildings, river profile, calibration, streets)

> Case that motivated it: at a real place in Limpio the map said «el agua no llegó» ("the water did not reach") and, in those same days, the streets next to it were
> waterlogged. This section documents what was tried, with what numbers, and what could NOT be improved. Everything below comes from
> `scenarios/flood-calibration.json` (reproducible with `python -m pronostica_pipelines flood build`).

### 1. Terrain: FABDEM instead of the DSM

Copernicus GLO-30 is a **surface model**: canopies and roofs remain as «hills» and cut off the water's path. FABDEM V1-2
(Hawker et al. 2022, ERL 17 024016; Univ. of Bristol) is Copernicus with buildings and forests removed by machine learning.
- **Licence:** CC BY-NC-SA 4.0 (verified in the official `readme.txt` and in the mirror's `license.txt`, 2026-12-23): **non-commercial** use, **share alike**
  and attribution. The project is citizen-run and non-profit; the published crop (`dem/fabdem-gran-asuncion-limpio.tif`) and what is derived from it
  (`scenarios/connect-level-*.tif`, `roads/pilot-roads.json`) are redistributed under CC BY-NC-SA 4.0 (see `DATA_LICENSES.md`). The code remains AGPL-3.0.
  Commercial use of this data: not permitted (contact Bristol/Fathom for commercial licences).
- **Access:** 1° COG tiles on the public mirror `links-ads/fabdem` (Hugging Face), no credentials; the values are Bristol's.
  The pilot window is read aligned cell by cell with GLO-30 (1440×1260). 3.4 MB.
- **Difference from the DSM** in the pilot: median −0.39 m, p5 −4.4 m, p95 +0.5 m; 39 % of the cells outside the channel have DSM − FABDEM ≥ 1 m (built-up/wooded).
- **Comparison with observed water** (10 observations: Sentinel-1 Apr-2016, Feb-2018, Apr-2018, Apr-2019, Mar-2023, 7/12/19-Dec-2026 and Sentinel-2
  13/18-Dec-2026; only passes with the river out of its channel, ≥ 5 m at Asunción). Median across passes, offset 0 (uncalibrated), cells outside the permanent channel:

| Domain | Terrain | IoU | Hit rate | False alarm |
|---|---|---|---|---|
| All | DSM (previous model) | 0.204 | 0.81 | 0.79 |
| All | FABDEM | 0.164 | 0.83 | 0.83 |
| Open (DSM−FABDEM < 1 m) | DSM / FABDEM | 0.214 / 0.198 | 0.82 / 0.83 | 0.78 / 0.79 |
| **Built-up or wooded** (≥ 1 m) | DSM | 0.046 | **0.60** | 0.95 |
| **Built-up or wooded** (≥ 1 m) | FABDEM | 0.018 | **0.76** | 0.98 |

  Honest reading: on open terrain both agree (FABDEM, even slightly worse in IoU); where the difference shows is **where there are buildings and trees**: the DSM
  leaves unconnected 40 % of the water the satellite did see there, FABDEM 24 %. The «false alarm» in that zone (≈ 98 %) is not a measurable error: radar and optical do not
  see water under roofs and canopies. That is why FABDEM is adopted for physical reasons and for its hit rate in built-up areas, **not** because it improves the overall IoU (it does not).

### 2. Calibration with water observed in this event

For each pass, `connect_level ≤ cota del agua + desvío` (water elevation + offset) is simulated with the daily Asunción level (DMH measured or reconstructed) and the vertical offset that
maximises **F2** (hit rate ×2) is sought: radar and optical do not see water under buildings, canopies or flooded vegetation, so precision is inflated by an unknown amount.
- **Offset fitted per pass:** −1.25 to −2.5 m (median **−1.62 m**, robust spread ±0.56 m, n = 10) with FABDEM + profile + burned channels. It is very stable: 2016–2026 radar and 2026 optical agree.
  Without profile or FABDEM (DSM + previous model) the offset is −1.12 m: the uncalibrated simulated water is systematically HIGHER than observed.
- **What the offset absorbs:** the datum (the gauge uses «m a.s.l. local», the DEM EGM2008), the vertical error of the relief and the real water surface at the shore. They cannot be separated with these data.
- **Before / after** (median of 10 passes, leave-one-pass-out offset, i.e. out of sample):

| Domain | | IoU | Hit rate | False alarm | F2 |
|---|---|---|---|---|---|
| All | before (DSM, previous model, offset 0) | 0.204 | 0.81 | 0.79 | 0.52 |
| All | after (FABDEM + profile + channels + offset) | 0.227 | 0.77 | 0.76 | 0.52 |
| Open | before | 0.214 | 0.82 | 0.78 | 0.54 |
| Open | after | 0.260 | 0.77 | 0.72 | 0.57 |
| Built-up/wooded | before | 0.046 | 0.60 | 0.95 | 0.16 |
| Built-up/wooded | after | 0.034 | 0.68 | 0.96 | 0.12 |
| Near streams (≤ 3 cells) | before | 0.185 | 0.90 | 0.81 | 0.51 |
| Near streams (≤ 3 cells) | after | 0.195 | 0.81 | 0.80 | 0.52 |

  The improvement is **modest** (IoU +0.02 overall, +0.05 on open terrain): the simulation is still far from matching the satellite, which moreover sees little. With the offset some
  hit rate is lost (less water is drawn) in exchange for fewer false alarms.
- **Safety first: calibration only lowers the BLUE («most likely»), never the AMBER («could reach», reasonable worst case).** Radar and optical do not see water under roofs, canopies or flooded
  vegetation, so the negative offset is biased towards drawing less water; in addition, the owner reports waterlogged streets that the map did not show. Rule (`waterBand` in `lib/scenarios/model.ts`, a single helper that feeds
  the map, the text for each place and the 🟢🟡🔴 rule):
  `azul = superficie(nivel central) + desvío` · `ámbar = superficie(nivel alto) + máx(desvío, 0) + U` (blue = surface(central level) + offset; amber = surface(high level) + max(offset, 0) + U) with `U = 2,5 m` (`gauge.vertical_uncertainty_m`, the usual uncertainty: datum ±1 m and DEM ±2 m in quadrature; the owner validated the extent of the previous amber), that is, the UNCALIBRATED high level + U
  (= max(calibrated blue + U, uncalibrated + U), because the high level ≥ central). 🟢 requires the terrain to be more than 1 m above THAT amber. With the river at 8.68 m the amber is ≈ 4.2 m above the blue. It is the same U as before S24; since calibration no longer lowers it, the amber is the same as or somewhat higher than that of S11–S23 (the river profile raises the water a little north of Asunción). Only the blue is calibrated.
- **Central limitation:** 10 observations from 5 years; 5 from December 2026. It is not an independent validation (the offset is fitted with the same passes; the «after» column leaves one out to estimate the error).

### 3. Water surface along the river (several stations)

Before: one gauge (Asunción) + an assumed slope of 0–3 cm/km. Now (`scenarios/water-profile.json`, `flood/gauges.py`, `lib/scenarios/surface.ts`):
water elevation at each station = zero + level, interpolated by latitude; between stations the drop is distributed following the profile of the flattened water in the DEM (if the DEM distinguishes the reach) or linearly.
- **Only the Asunción zero is public** (54.04 m, CEMIT-UNA 2024). The others are **estimated**: the DEM flattens the river water (minimum within ±600 m of the station) → «cero_i = z_DEM_i − (a_i + b_i · L_A0)», with `L_i = a_i + b_i · L_A` from the 2021–2026 daily series and `L_A0 = z_DEM(Asunción) − 54,04 = −0,04 m`.
  Unverifiable assumption: the DEM of each reach was captured at a different discharge → `σ_época = 1 m` (epoch σ). Resulting uncertainty ±1.1 to ±1.4 m per station.
- **Estimated zeros:** Bahía Negra 75.38 (±1.27) · Fuerte Olimpo 69.32 (±1.37) · Isla Margarita 70.25 (±1.28) · Vallemí 68.30 (±1.25) · **Concepción 65.35 (±1.21)** · **Rosario 59.39 (±1.16)** · **Asunción 54.04 (measured)** · **Villeta 53.26 (±1.15)** · **Alberdi 49.51 (±1.36)** · **Pilar 47.59 (±1.40)** m a.s.l.
  Puerto Antequera and Itá Enramada only have 18 days and no coordinates: they are not included. Humaitá, likewise.
- **When there is a reading for the day** (recent months, `recent`), each station's measured reading is used; otherwise, the regression with Asunción.
- **Satellite validation: it does NOT improve the pilot.** With offset 0 and FABDEM, the profile lowers IoU a little (0.164 → 0.150 median) because it raises the water north of Asunción; in that strip the DEM
  indicates ≈ 3 cm/km at low water. The profile is kept for physical consistency and because it is the only thing that covers other reaches, but **there is no satellite evidence that it improves Limpio**. SWOT (PO.DAAC/Earthdata),
  Hydroweb and DAHITI require a personal account: without the owner's credentials they were not used and the profile could not be checked against independent water heights.
- **Coverage today:** the profile and the zeros cover Concepción to Pilar (and 4 stations further north). **The flood raster is still the Gran Asunción–Limpio pilot**: extending the cells to the whole
  reach (tiles per reach with their own connectivity and seeds) was not done; see «What is missing».

### 4. Narrow channels and backwater

OSM channels (streams, minor rivers, canals, `tunnel=culvert` culverts; **not** ditches or drains, too narrow and unreliable) are «burned in» by lowering their elevation by `D` m so that the water enters through channels
narrower than 30 m and passes under bridges and embankments. `D` was chosen from 0, 1, 2 and 3 m: the greatest depth whose mean F2 does not drop more than 0.005 relative to not burning → **D = 2 m**.

| D (m) | Mean F2 (with offset) | Hit rate near streams |
|---|---|---|
| 0 | 0.5037 | 0.794 |
| 1 | 0.5032 | 0.814 |
| **2** | 0.5008 | **0.825** |
| 3 | 0.4986 | 0.827 |

Effect: +3.1 points of hit rate near streams with −0.003 of F2. It is small and is stated as such: at 30 m most of the water that the satellite sees and the model does not connect does not come in through a stream
(it is local rain or wetland). **Levees and riverfront avenues (costaneras):** they are not modelled. The «cota 64» (elevation 64; «referencia de seguridad», "safety reference"; 1983 = 9.01 m ≈ elevation 63) by architect N. Morales Saravia is cited as a reference, not as a measured elevation,
*Asunción entre inundaciones, árboles caídos y una infraestructura que no resiste* ("Asunción between floods, fallen trees and infrastructure that does not hold up"), Arquitectos del Paraguay, 14-12-2026 (<https://arquitectos.com.py/2026/12/asuncion-entre-inundaciones-arboles-caidos-y-una-infraestructura-que-no-resiste/>).
I did not find a source that publishes the crest elevation of the Costanera; none is made up: the costaneras appear flooded when the FABDEM terrain is under water, which matches the press of 20-12-2026 («el río va tomando la Costanera», "the river is taking over the Costanera"), but it is a coincidence, not a validation.

### 5. Streets and roads

`roads/pilot-roads.json` (2.8 MB): OSM streets and roads (ODbL; `highway=motorway…living_street`) of the pilot with the terrain connection level at each vertex (every ≤ 60 m); the segments the river can ever wet (≤ 66 m) and those touching depressions (see 5b). A vertex has water if
its level ≤ the water elevation at its latitude (the same table the map draws); a segment, if both of its ends do. Bridges and tunnels are not marked.
- Map: red line = probably waterlogged (most likely level); dashed orange = only in the worst case. Answer for each place: «Calles cerca con agua (probable): … (a unos 300 m)» ("Nearby streets with water (likely): … (about 300 m away)") at ≤ 800 m, plus those the radar also saw with water (latest pass or that of the past date).
- It is orientation, not passability: 30 m does not resolve kerbs or drains and OSM may be missing data.

### 5b. Streets with possible waterlogging from RAIN (not the river)

Many streets get waterlogged from rain even if the river does not reach them (in Limpio, the terrain connects to the river only at ~75 m and the water is at ~62 m). For that, `roads/pilot-roads.json` also includes the segments that touch relief depressions (S20, ±2 cells ≈ 60 m):
8,090 segments, 2.8 MB (5,248 with some segment in a depression, 22,416 segments in total).
- **Rule (`lib/roads/pluvial.ts`, helper shared by map, text and tests):** a street segment is «with possible waterlogging from rain» if both of its ends fall in a depression AND there is heavy rain for the chosen date:
  **observed** (S23): today or yesterday, the nearest DMH automatic station (≤ 25 km) that is reporting up to date measured ≥ 20 mm (R20mm, `RAIN_THRESHOLDS.heavyDayMm`); or **forecast** (Open-Meteo, existing `classifyRainDay`):
  a «heavy» day (≥ 20 mm or ≥ 7.6 mm/h, with probability ≥ 50 %) or «very heavy» (≥ 50 mm). Observed takes priority. Without data nothing is marked.
- **Map:** dotted violet line with the legend «posible anegamiento por LLUVIA (no es el río)» ("possible waterlogging from RAIN (not the river)"), distinct from the red (river, likely) and the orange (river, worst case). It is anchored to the active place (or to the centre of the pilot).
- **Answer for each place:** «Calles cerca con posible anegamiento por lluvia (no es el río): … (a unos 300 m). Es terreno bajo del relieve y <fuente de la lluvia>. No sabemos si hay desagüe.» ("Nearby streets with possible waterlogging from rain (not the river): … (about 300 m away). It is low ground in the relief and <rain source>. We do not know whether there is drainage.") at ≤ 800 m.
- **Scope:** it is relief susceptibility (FABDEM/DSM, 30 m, without the storm drain network, which is not public) + heavy rain; it does not measure water in the street. Near the centre of Limpio there are 49 segments in depressions at ≤ 800 m (e.g. «14 de Mayo», «Circunvalación de Limpio»), 26 in south Limpio and 3 to the west; none because of the river.

### 6. Depth colours

Checkbox «Colorear el agua por profundidad» ("Colour the water by depth"): <0.5 m (light blue with hatching), 0.5–1.5 m (medium blue), >1.5 m (dark blue) above the terrain. It is a single definition (`depthBucket` in `lib/scenarios/model.ts`, the same thresholds in the shader).
It keeps blue = most likely level and amber = could reach. Off by default.

### Effect at generic points (river at 8.68 m, 22-12-2026; before → now; terrain = connection level)

| Point | Before (blue / amber) | Now (blue / amber, U = 2.5 m) | Traffic light |
|---|---|---|---|
| Centre of Limpio (terrain 75.2 m) | 62.9 / 65.6 | 62.0 / 66.2 | 🟢 → 🟢 |
| 4 km to the west (terrain 65.9 m) | 62.9 / 65.6 | 62.0 / 66.2 | 🟡 → 🟡 (remains under the amber: «could reach») |
| South Limpio (terrain 77.3 m) | 62.9 / 65.5 | 61.7 / 65.8 | 🟢 → 🟢 |
| Mariano Roque Alonso (terrain 55 m) | 63.0 / 65.7 | 62.0 / 66.2 | 🔴 → 🔴 |

What appears in Limpio is not the river: it is the streets in depressions (5b).

### What is missing / limits
- Raster coverage: only Gran Asunción–Limpio (the zeros and the profile do run from Concepción to Pilar).
- Calibration with 10 observations; the offset (−1.62 m) may vary in other floods and does not separate datum from relief error.
- There are no hydraulics: no discharge, duration, lag between stations (in a flood the water takes days to travel down) or real backwater; levees and costaneras are not there.
- Local rain (pluvial waterlogging) is separate (S20): many waterlogged streets are so because of rain, not the river.

## S27 — level per place with each station's outlooks, and places outside the map

### River level rule at each station of the profile (outlook dates, more than 14 days)

The map, the text and the 🟢🟡🔴 rule still go through `waterBand` → `surfaceAt` (`lib/scenarios/model.ts`, `surface.ts`): a single place. What is new is where the level of each profile node comes from.
Priority per profile station (other than Asunción, which is the anchor and carries the level of the date):

1. **Measured reading that day** from that station (`recent`, only today and the recent past);
2. **that station's own outlook** (`outlook/{estación}.json`: median for the «likely» level, p10/p90 for the band and p90 for the pessimistic case) if it is published, current (≤ 7 days) and covers the date (`stationLevelsOn` in `lib/outlook/shared.ts`);
3. **the 2021–2026 regression with Asunción** (`a + b·nivel_Asunción`), as before.

The level per place is still `superficie(lat, niveles de los nudos) + desvío calibrado` (surface from node levels + calibrated offset); the amber band uses each station's p90 and the blue their medians. The rule applies only to the
«outlook» source (or «combined» beyond 14 days) and respects the chosen scenario (S26): «pessimistic» uses each station's p90; «at last week's pace» does not use outlooks (it only reaches 14 days, anchored at Asunción): up to 14 days the level is the usual one (observed → official DMH forecast → damped trend, anchored at Asunción) and the other stations come from the regression;
the 7-day per-station forecasts (`forecasts/`) are **not** used because only 5 stations publish them and their horizon does not reach the outlook. It helps above all the stretch from Limpio northwards and Villeta–Pilar
to the south, which previously followed Asunción with a fixed regression even though the river at Concepción or Pilar evolved differently (e.g. in the run of 23-12-2026, Pilar on 31-01: 8.84 m according to its outlook; the regression from the Asunción level on that date, 6.75 m, gave 7.85 m).
The **flood raster is still the Gran Asunción–Limpio pilot**: the rule changes the water level there, it does not extend the map.

### Places outside the pilot (`/me-llega-el-agua`)

A place outside the raster box is no longer left as «outside the area». It is shown (`components/OutsideRiver.tsx`, `lib/places/outside.ts`):

- **Always:** «El mapa de inundación por el río todavía no cubre esta zona (hoy solo Gran Asunción y Limpio)» ("The river flood map does not yet cover this area (today only Gran Asunción and Limpio)"); the forecast rain (Open-Meteo) and the rain observed by nearby DMH automatic stations (`PlaceRain` + `EmasNearby`).
- **On the Paraguay River (≤ 120 km from a river station):** the nearest DMH station with its latest level and, if there is a current outlook, its key dates (with the notice that it is the river level there, not the water height at the place).
- **Paraná (S29):** nearest DMH station with level and ≈ 7-day trend, the neighbouring Argentine gauge (≤ 40 km) with its official alert and evacuation levels (valid only on that gauge) and, if published, the short outlook; notice that the river is regulated by dams and that there is no flood map.
- **Chaco:** place west of the Paraguay River (more than 0.12° of longitude west of the line interpolated between the river stations; approximation) → if the Pilcomayo station (Pozo Hondo) is ≤ 150 km away, that one is shown; otherwise it says there are no river stations nearby and the nearest one and the Pilcomayo one are shown as distant references. For Cerrito, Paso de Patria, Panchito López, San Cosme y Damián and Pozo Hondo, without coordinates published by the DMH, the approximate location of the town (OSM) is used, labelled as such (`lib/places/rivers.ts`).
- **Far (> 120 km from every station) or another river:** it says so and shows only the rain.

No 🟢🟡🔴 verdict or depth is invented for those places.

## S28 — Concepción–Pilar corridor and river defences

**Active zone: Villeta (2026-12-24, owner's decision), with the notice «estimación más incierta» ("more uncertain estimate").** Its false alarm against
Sentinel-2 (0.73 / 0.46) is comparable to or better than that of the pilot (0.57–0.89), which is also inflated because the satellite does not see
water under roofs or trees; Villeta's level rule follows Asunción (r = 0.997). It has no local calibration, streets,
depressions or radar; Overpass returned no defences in its crop. The notice appears in the answer, the map, `/escenarios`, the card
of `/mapa`, the share message and the images/videos. With the level of 2026-12-24 (8.75 m at Asunción, DMH forecast) the
crop comes out 60.0 % blue (includes the channel and the opposite bank) and 9.1 % amber only. Concepción, Alberdi and Pilar remain withdrawn.

**History of the test.** Concepción, Villeta, Alberdi and Pilar were calculated (FABDEM, river
seeds from OSM, channels burned 2 m, inter-station profile, pilot offset −1.62 m). Comparison with Sentinel-2 (13 and
18-12-2026, water outside the JRC permanent channel), false alarm by date: Concepción 0.79 / 0.63; Villeta 0.73 / 0.46 (0.61
summing cells); Alberdi 0.89 / 0.80; Pilar 0.80 / 0.78. Alberdi and Pilar also drew blue on 81 % and 29 % of the crop,
probably because of the estimated zero (±1.4 m). The publication threshold ≤ 0.6 was applied and they were left out (`withdrawn` in
`curated/flood_zones.yml`). Note: the threshold is more demanding than the pilot's own agreement (false alarm 0.57–0.89 depending on
the pass; the masks do not see water under roofs or trees, which inflates it). The code (`flood zones`) remains to reactivate a
zone when there is local observation.

**Defences.** From OSM: `man_made=dyke|embankment`, `embankment=dyke`, `barrier=retaining_wall` (≥ 300 m and ≤ 900 m from the river) and
«Costanera» avenues (without bridges, projects or cycle paths), ≤ 1.5 km from the river. Elevation = 75th percentile of FABDEM along the
line (not the maximum: it falls on bluffs, up to 81 m a.s.l. in Asunción). In the model, the line sits at `cota − 1 m`; the river gets
behind it when it exceeds that or goes around the ends. The amber (high level + 2.5 m) still shows it as «could reach».

**Main limit.** The elevations **are neither official nor measured**. FABDEM derives from 2011–2015 data: it does not see later works
(parts of the Asunción costaneras) and with 30 m cells it smooths narrow embankments. Several estimated elevations are
below the current river level, so the map may draw water where there is actually a defence. Pumping,
seepage and breaches are not considered. No open, account-free source with crest elevations was found.

## S31 — cities activated and corridor of the Paraguay and Paraná rivers

Everything in this section is **experimental, unofficial, for reference only, and may fail**.

### Concepción, Alberdi and Pilar (30 m)

Activated by the owner's decision (2026-12-24) even though the false alarm against Sentinel-2 (13 and 18-12-2026) is high: Concepción
0.79 / 0.63; Alberdi 0.89 / 0.80; Pilar 0.80 / 0.78. They carry the notice «estimación muy incierta: es probable que el mapa pinte agua de
más» ("very uncertain estimate: the map probably paints too much water"), with an explanation of the elevation, in the answer, the map,
`/mapa`, `/escenarios`, the image/video and, shortened, in the share message. With the readings of 23-12-2026 (Asunción 8.82 m), as a
percentage of the crop (blue / amber only): Villeta 58.4 / 9.9; Concepción 36.8 / 24.2; Alberdi 81.0 / 18.9; Pilar 29.3 / 67.9.

### Corridor (90 m), `flood corridor`

- **Strip:** FABDEM averaged to 3″, 10 km on each side of the Paraguay River (Vallemí → confluence) and 8 km of the Paraná (confluence →
  Encarnación), in 10 stretches (`curated/flood_corridor.yml`). Each cell belongs to the stretch of the nearest OSM river line; the cells
  of the pilot and of the 30 m zones are left empty. Seeds: the river line itself. No stream burning and no defences.
- **Paraguay:** the S24 profile between DMH stations (by latitude). South of Pilar the surface drops to that of the Paraná at the mouth.
- **Paraná downstream of Yacyretá (regulated):** **official** gauge zeros (IGN) of Argentine gauges on the opposite bank: Corrientes
  42.39, Itatí 45.66, Itá Ibaté 52.42 (INA station record) and Ituzaingó 57.41 (ICAA Corrientes, res. 095/2018: shoreline at 61.13 m IGN
  = 3.72 m on the gauge; a recital says 9.72 m, which is incompatible with the rest). Linear interpolation by longitude.
- **Yacyretá reservoir:** level = reservoir water in the terrain model (80.0 m EGM2008; the official operating level is 83 m IGN) + 0.5 m
  rounding margin + departure of the Posadas gauge from its median since 2011. σ ≈ 1 m. The dam sets it: the map does not anticipate
  floods.
- **No forecast on the Paraná** (S29): future dates = last reading, with the 10th/90th percentiles of the change over that lead time
  (series since 2011); «pesimista» (pessimistic) = 90th percentile; «al ritmo de la semana» (at last week's pace) = straight line; more
  than 14 days: no answer.
- **Colours:** same rule as everywhere. Amber adds 2.5 m to the uncalibrated level; 🟢 only if the ground is more than 1 m above amber.
- **Calibration per stretch:** the offset (−3 to 0 m, never adds water) maximises F2 against Sentinel-2 (Planetary Computer); the median
  of the passes with ≥ 500 observed water cells is used. Paraguay: 13, 16 and 18-12-2026. Paraná: 26-10, 06-11 and 16-12-2026 (the
  December ones were cloudy). Without observation: the pilot offset (Paraguay) or 0 (Paraná). The reservoir is not fitted.

| Stretch | Offset (m) | False alarm per pass | Hit rate | Blue / amber of the strip today (%) | MB |
|---|---|---|---|---|---|
| Vallemí – Concepción | 0.00 | 0.50 (18-12) | 0.82 | 30.9 / 18.5 | 1.38 |
| Concepción – Rosario | −1.38 | 0.71 · 0.52 | 0.70 – 0.88 | 51.2 / 33.6 | 0.93 |
| Rosario – Asunción | −1.00 | 0.73 · 0.58 · 0.56 | 0.62 – 0.87 | 64.7 / 29.1 | 0.67 |
| Asunción – Alberdi | −2.50 | 0.80 · 0.57 · 0.65 | 0.88 – 0.91 | 35.1 / 55.8 | 0.87 |
| Alberdi – Pilar | −2.25 | 0.88 · 0.79 · 0.75 | 0.50 – 0.69 | 34.0 / 65.2 | 0.67 |
| Pilar – confluence | −1.00 | 0.89 · 0.92 | 0.43 – 0.65 | 58.9 / 39.6 | 0.43 |
| Confluence – Itá Pirú | −1.00 | 0.29 · 0.28 · 0.26 | 0.88 – 0.98 | 46.8 / 13.4 | 0.36 |
| Itá Corá – Itá Ibaté | −1.25 | 0.24 (26-10) | 0.97 | 56.5 / 7.1 | 0.36 |
| Itá Ibaté – Ayolas | 0.00 | 0.26 (26-10) | 0.96 | 50.0 / 8.1 | 0.36 |
| Reservoir – Encarnación | 0.00 | 0.54 (26-10) | 0.74 | 9.1 / 39.2 | 0.95 |

Total published for the corridor: 7.0 MB. The false alarm is inflated by an unknown amount (the satellite does not see water under
roofs, trees or vegetation), but between Asunción and the confluence it is very high: the blue there probably exaggerates.

**No map:** Upper Paraná (Ciudad del Este, Salto del Guairá, Itaipú): no published zero and swings of tens of metres; Paraguay north of
Vallemí: flat wetlands and estimated zeros; Pilcomayo, Chaco and tributaries. Outside the strip the site says «sin mapa» (no map).

**Reproducing:** `flood zones` and then `flood corridor` (`--only <stretch>` recomputes one; `--offline` reuses OSM and `data/raw/corridor`).
The Paraná readings used by the web are those of `upstream/ina-*.json` (updated daily).

## S33 — blue no longer subtracts the satellite offset (correction, 28-12-2026)

**Replaces the blue rule of S24, S28 and S31.** Experimental and unofficial.

**Field evidence** (citizen observation in Limpio, 27-12-2026): with the river at 9.17 m in Asunción the water reached the property at
ground level where the site said "it does not reach, about 1.5 m short". FABDEM terrain at the point is 64.11 m a.s.l. and the water
surface without the offset ≈ 64.1 m: the error (≈ 1.5–1.6 m) is practically the −1.62 m offset. Even without the offset about 4 cm remain: at 9.17 m that point
shows yellow ("close") and turns blue from ≈ 9.2 m. Nothing was tuned to force it. Likely cause: radar and optical imagery
do not see water under roofs or trees (38.9 % of the calibration area is built-up or wooded), so fitting against the satellite pushed
the water down. It is **a single case**: it justifies no longer subtracting, not fitting something new.

**New rule** (one helper, `appliedOffset` on the web and `applied_offset` in the pipelines): applied offset = max(measured, 0).

- `blue = surface(central level) + max(offset, 0)`
- `amber = surface(high level) + max(offset, 0) + 2.5 m` (unchanged)
- 🟢 still requires terrain > amber + 1 m.

It applies to the pilot, the 30 m zones and every corridor stretch (Paraná included). The **measured** offset is still published for
reference (`calibration.bias_m` in the manifest, `selected.bias_m` in `flood-calibration.json`, `passes[].offset_m` in `corridor.json`);
the S24 and S31 satellite metrics with offset describe the previous model. The observation is in `flood-calibration.json`
(`field_observations`, no coordinates; source `curated/field_observations.yml`).

**Cost:** in open ground blue may now show too much water. False alarm of the 30 m zones against Sentinel-2 (13 and 18-12), before →
after: Villeta 73/46 % → 83/49 %; Concepción 79/63 % → 81/68 %; Alberdi 89/80 % → 93/82 %; Pilar 80/78 % → 83/84 %.

Corridor false alarm (same S31 passes, per pass), before → after: Concepción–Rosario 71/52 % → 81/67 %; Rosario–Asunción 73/58/56 % → 80/82/72 %; Asunción–Alberdi 80/57/65 % → 88/73/85 %; Alberdi–Pilar 88/79/75 % → 95/89/87 %; Pilar–confluence 89/92 % → 92/92 %; Confluence–Itá Pirú 29/28/26 % → 36/36/33 %; Itá Corá–Itá Ibaté 24 % → 35 %.

**Blue cells** (% of cells with data in each raster; Paraguay with Asunción at 9.17 m on 27-12; Paraná with the latest reading):

| Área / area | Desvío anterior / old offset (m) | Azul antes → ahora / blue before → after |
|---|---|---|
| Piloto (Gran Asunción y Limpio) | −1,62 | 23,1 % → 35,8 % |
| Villeta | −1,62 | 61,1 % → 65,4 % |
| Concepción | −1,62 | 31,3 % → 40,1 % |
| Alberdi | −1,62 | 84,4 % → 96,6 % |
| Pilar | −1,62 | 55,1 % → 92,1 % |
| Vallemí – Concepción | 0,00 | 26,0 % → 26,0 % |
| Concepción – Rosario | −1,38 | 42,2 % → 62,1 % |
| Rosario – Asunción | −1,00 | 67,8 % → 85,1 % |
| Asunción – Alberdi | −2,50 | 47,1 % → 86,0 % |
| Alberdi – Pilar | −2,25 | 50,7 % → 94,6 % |
| Pilar – confluencia | −1,00 | 70,7 % → 87,3 % |
| Confluencia – Itá Pirú (Paraná) | −1,00 | 46,8 % → 53,5 % |
| Itá Corá – Itá Ibaté (Paraná) | −1,25 | 56,8 % → 61,4 % |
| Itá Ibaté – Ayolas | 0,00 | 50,4 % → 50,4 % |
| Embalse – Encarnación | 0,00 | 45,6 % → 45,6 % |

The terrain rasters did not change (they do not depend on the offset): the published metadata was updated. `flood build` was not rerun,
because with the new data it would also change the stream burn depth (2 → 3 m) and the measured offset (−1.62 → −1.50 m), which is
unrelated to this correction.
