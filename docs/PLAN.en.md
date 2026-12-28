# Pronostica Ysyry PY — Implementation plan

**Idioma / Language:** [Español](PLAN.md) · [English](PLAN.en.md)

> **Pronostica Ysyry PY**: a generic brand for adding modules (water, rain, drought, heat). Today: open
> observatory for water and floods in Paraguay (independent citizen initiative, unofficial).
> It grew out of the *Limpio Flood Intelligence v1.0.0* specification (2026-12-20), generalized
> to the whole country: Limpio is the **pilot area**, not the product scope.

Status: **LFI 0.1 → Pronostica Ysyry PY 0.1 in progress.** This file is the source of truth for the plan; each slice
is marked when it closes and is validated against the code, not against the agent's report.

---

## 1. Verified findings (2026-12-20)

| Source | Verified | Implication |
|---|---|---|
| DMH `nivel-rio/vermas_convencional.php?code=2000086218` (Asunción) | HTTP 200. HTML table `#theDataTable` with **only the last 15 days** (`<span>DD-MM-YYYY</span>` / `<span>8.26m</span>`). The historical `desde/hasta` form is **commented out** in the HTML; queries with those parameters return an empty table. No robots.txt (404). | Real source for **current data**. The history is built by **accumulating** daily (15-day window ⇒ tolerates up to 14 days of failures without gaps). **No use for 1983.** |
| DMH `nivel-rio/indexconvencional.php`, `indexautomatica.php` | They exist. | Station index to inventory (slice R). |
| DMH Hydrological Yearbooks 2021–2025 (text PDF) | Actual daily series only 2021–2025; 1904–2020 not published. | S3 ingests yearbooks; request 1904–2020 formally from the DMH. See `data-sources/research-2026-12-20.md`. |
| ANNP `?p=22784` | Returns 44 bytes to automated clients (block/challenge). | The 1983 maximum of 9.01 m stays **"documented, pending verification"** until validated manually. |
| SIAP indicator 43 | HTTP 200; the "Descargar" *(Download)* section is built by JS. | Investigate the download mechanism (slice R). |
| Copernicus DEM GLO-30 on AWS Open Data (`copernicus-dem-30m`, COG, no auth) | HTTP 200 (`Copernicus_DSM_COG_10_S26_00_W058_00_DEM`). | Real DEM available free from day 1. |

Current reading as of 20-12-2026: Asunción **8.26 m** and rising (DMH). The product is relevant today.

## 2. Contradictions with the specification and decisions (see `architecture/decisions.md`)

1. **Name**: LFI → **Pronostica Ysyry PY**, national scope (see ADR-013).
2. **GitHub is primary** (the spec says GitLab). GitLab can be a mirror later.
3. **Free publishing from day 1 ⇒ *static-first* architecture**: GitHub Actions (cron)
   runs the Python pipelines and publishes versioned JSON/CSV; the Next.js web is exported statically to
   GitHub Pages and reads those files. FastAPI + PostGIS + Docker Compose are kept for
   self-hosting and are built in slice 2 **reading the same published artifacts** (a single
   data contract, `contracts/`).
4. **1983 without a daily series for now**: the 0.1 replay shows what is verified (documented annual
   peak + evidence gaps) and the series is added when slice R finds a downloadable
   source with a clear license. Nothing is invented or interpolated.
   (S19, 2026-12-21: the reconstructed daily series for Asunción covers 1983, so `/eventos/1983` shows a
   **reconstructed** daily replay with a ±σ band and the documented maximum separately; there is still no *measured* series.)

## 3. Architecture 0.1

```
GitHub Actions (daily cron)             GitHub Pages
  pipelines/ (Python 3.12)               apps/web (Next.js static export)
   ├─ adapters/dmh  ──► data/published/v1/*.json|csv ──► /data/v1/...  ◄── MapLibre + ECharts
   ├─ dem/ (Copernicus GLO-30 COG crop)     dem/*.tif ──► geotiff.js (sampling in the browser)
   └─ catalog (sources + ingestion runs)
```

- Published data contract: `contracts/*.schema.json` (JSON Schema 2020-12). It is the same one that
  `/api/v1` will expose in slice 2. **Any contract change goes through here first.**
- Base tiles: OpenFreeMap (no key, OSM attribution), configurable by environment variable.
- Text geocoding: public Nominatim from the browser, 1 req/s, no autocomplete,
  local cache, optional. Coordinates, DMS, Google Maps URL and Plus Code are resolved **offline**.

## 4. Slices (each one end to end, with tests and docs)

| # | Slice | Executes | Validates | Status |
|---|---|---|---|---|
| S0 | Repo, license, plan, ADRs, contracts | Opus | — | ✅ |
| S1a | DMH Asunción pipeline (cumulative) + DEM crop + catalogue + ingestion Action | Sonnet | Opus | ✅ |
| S1b | Static web: map, location input, point card (DEM), station + chart + CSV, sources, 1983 event, Pages Action | Sonnet | Opus | ✅ (on Pages) |
| R | Research of historical sources (DMH yearbooks, SIAP, ANNP, DMH station inventory) | Sonnet | Opus | ✅ |
| S1c | Repo docs (README es/en, CONTRIBUTING, SECURITY, CoC, CITATION, DATA_LICENSES, THIRD_PARTY_NOTICES) | Haiku | Opus | ✅ |
| S2 | Supabase database (PostGIS) + PostgREST REST API + self-host Compose; `db sync` loader of `data/published` (ADR-015; FastAPI deferred) | Sonnet | Opus | ✅ connected to Supabase (ibhbmoyoxkiepzmtvqwz), daily sync |
| S3 | Asunción historical series (from the source R finds) + 1983 replay with data | Sonnet | Opus | ✅ 2021–2025 (2023 published with a documented correction for 03-01-2023: `0,25` → −0.25 m, `quality: estimated`, owner's decision 2026-12-20; 2023 extremes = ANNP 5.35 / −0.25; see `corrections/` and `docs/data-sources/anuarios.md`) |
| S4 | More DMH stations (all conventional/automatic ones with permitted access) | Sonnet | Opus | ✅ **31 conventional stations**: daily ingestion 1 request/station with a 2 s pause and one run per station (`dmh-convencional-<código>`); 16 with a location (coordinates only from the yearbooks, `precision: source`) and 15 `location: null`; yearbooks generalized to the 16 stations with a table (each station-year is published only if it validates; those that do not validate are omitted and reported); `suspect` rule documented in `docs/data-sources/quality.md`; web: `/estaciones`, map with a note on stations without a location. Automatic ones (`indexautomatica.php`) remain out: no code, no coordinates, no series (see R). |
| 0.5-a | Level forecast baselines: honest retrospective evaluation (rolling-origin, 2025 test set apart), `evaluate baselines`, `evaluation` contract, `/pronostico` page, `docs/methodology/` | Sonnet | Opus | ✅ evaluation only; **no operational forecast** (gap 2026-01..2026-12-05) |
| S5 | 0.5 rain: daily areal CHIRPS v3.0 (migrated from v2.0 in S8) (`ingest chirps`, manual) + Open-Meteo in the browser + rain/level chart for Asunción (see `docs/methodology/rain.md`, ADR-016) | Sonnet | Opus | ✅ (`rnl` vs `sat` sensitivity: pending in S17) |
| S6 | 0.5 — OSM hydrography (detailed pilot + rivers of Paraguay), distance to the nearest watercourse on the card, SIAGUAPY evaluated | Sonnet | Opus | ✅ see `docs/methodology/geospatial.md` (SIAGUAPY: shapefiles with no declared license/scale ⇒ `planned`, not published) |
| S10 | EXPERIMENTAL operational level forecast with safeguards: models with lags ≤ L and on differences, conformal intervals, daily `forecast run` (cron step), `forecast` contract, block on `/pronostico` and on each station, verified history | Sonnet | Opus | ✅ see `docs/methodology/forecasting.md`; today only Fuerte Olimpo is published (uncalibrated interval); Asunción, Concepción, Rosario and Villeta remain `withheld` (current level outside the training range) |
| S11 | Hypothetical topographic screening scenarios: `connect_level` (priority-flood) over the DSM, Asunción gauge zero (54.04 m, CEMIT-UNA 2024) with uncertainty, estimative level projection (DMH / trend with a band from backtest / manual), `/escenarios` with animated WebGL2 layer and point card (see `docs/methodology/flood-simulation.md`) | Sonnet | Opus | ✅ (verified in headless Chrome with SwiftShader; no real GPU) |
| S7 | Walk-forward baselines (persistence, trend, moving average, Ridge, AR, HGB), 2025 test set untouched, MASE | Sonnet | Opus | ✅ |
| S8 | CHIRPS v3, mirror on Supabase, animated simulation | Sonnet | Opus | ✅ |
| S12 | Visual and responsive redesign (tokens, dark mode, visual verification with Playwright) | Sonnet | Opus | ✅ |
| S13 | Citizen view `/me-llega-el-agua` (saved places, dates up to 14 days, 🟢🟡🔴, map) + daily Telegram notice | Sonnet | Opus | ✅ |
| CI | `ci` workflow on every push/PR: ruff + pytest, eslint + tsc + vitest + build | Opus | — | ✅ |
| S14 | **Complementary hydrological sources**: GloFAS v4 via Open-Meteo Flood API (10 points on the Paraguay River: reanalysis 1997–2025-05, operational archive since 2023-06 and ~200-day ensemble forecast, `ingest glofas`, daily; CC BY 4.0, non-commercial use); upstream/neighbouring levels with verified public access: ANA Brazil (Ladário since 1900, Porto Murtinho since 1939) and INA Argentina (Puerto Pilcomayo since 1910, Puerto Formosa since 2006) (`ingest ana`/`ingest ina`, daily); 61 curated press records with quote, URL and verification (`ingest press`); discharge↔level evaluation (`evaluate glofas-fit`: **poor fit**, see `docs/data-sources/glofas.md`); database mirror (migration 0003); chart on the station card | Sonnet | Opus | 🟡 implemented, pending validation by Opus (see findings: INA Puerto Pilcomayo r = 0.996 with Asunción since 1910; GloFAS↔level poor) |
| S15 | **Water detection with satellite radar**: Sentinel-1 RTC (Planetary Computer, anonymous STAC) over the pilot area, water mask per pass (VV threshold with Otsu, validated), flooded-area series since 2015 and since the start of the event, "observed water" layer with date on the map, contrast with the DSM screening | Sonnet | Opus | ✅ (2026-12-21: 504 passes 2015–2026, 276 complete; **partial validation**: river channel at low water 74 % (median), F1 vs JRC 0.70; **flooded area vs Asunción level relationship NOT confirmed** (Spearman −0.02, n=129); anomalous 2020 unexplained; Otsu capped at −14 dB in 79 % of passes; see `docs/methodology/sar-water.md`) |
| S16 | **Seasonal outlook to March 2027 (and up to ~200 days)**: reconstructed Asunción series (DMH + Puerto Pilcomayo proxy, 1910–today), 7 models with rolling-origin backtest since 1945, calibrated p10/p50/p90 bands (CQR), per-horizon selection against persistence and climatology, daily retraining (`forecast outlook` in `ingest.yml`), history verified against observations, section on `/pronostico`, dates > 14 days on `/me-llega-el-agua` and «Perspectiva» *("Outlook")* source on `/escenarios` (same helper `lib/outlook/shared.ts`). See `docs/methodology/seasonal-outlook.md` | Sonnet | Opus | ✅ validated by Opus 2026-12-20 (splice with the 14-day DMH rule and proxy verified; Asunción only; at ≥ 130 days the advantage over the baseline is lost in 2018–2026 and the bands cover < 55 %) |
| S17 | Minor items: button contrast (share location and others), RSC preload 404, CHIRPS `rnl` vs `sat` sensitivity, documented Supabase pause policy | Sonnet | Opus | 🟡 |
| S20 | **Rain and pluvial waterlogging**: rain forecast by area (Open-Meteo, hourly probability and mm up to 16 days) and seasonal rain; sinks and runoff over the DSM (depressions, flow accumulation); rain waterlogging notice separate from river risk; stormwater network only with open data (OSM) and a warning that the official one is missing; upper-basin rain (CHIRPS + forecast) as a variable of the S16 outlook if it improves the backtest. Integrated into everything that uses the model: `/me-llega-el-agua`, `/escenarios`, `/pronostico`, technical cards and Telegram notice. **Includes a single location picker** (`LocationPicker`) on all screens that ask for a place (`/mapa`, `/me-llega-el-agua`, `/escenarios`, cards): coordinates in any format, Google Maps/OSM/Apple link, Plus Code, "use my location", click or marker drag on the map, saved places and share link, with the same parser and the same URL everywhere | Sonnet | Opus | ✅ (see notes) |
| S22 | **Retrospective**: «desde» *("from")* range going back to the first date with a level (Asunción 1910-01-02: DMH + Puerto Pilcomayo proxy with σ), shortcuts to the past, level and past-tense text with a single helper, «Histórico» *("Historical")* source on `/escenarios`, ▶ past→future (day / week / month / quarter) with the source of each frame, satellite water of that day (±3 days, published masks only) | Sonnet | Opus | ✅ see `docs/methodology/flood-simulation.md` §S22 |
| S18 | SIAGUAPY/MADES watercourses: used if they provide what is missing (owner's decision 2026-12-20), with attribution and whatever license/conditions they have documented | Sonnet | Opus | ✅ 2026-12-21: `ingest hydro-siaguapy`, `siaguapy-*` layers, panel on `/mapa` and basin/unit/named watercourse on the card; no explicit license (see docs/data-sources/siaguapy.md); Wetlands excluded |
| S19 | **Daily 1983 replay + ▶ bug + DMH automatic stations**: (1) ▶ of `/me-llega-el-agua` and `/escenarios` with a pure state machine (`lib/citizen/playback.ts`): on finishing or pausing, the map, header, answer and markers stay on the last frame («hasta» *("to")*) until the person changes something; `/escenarios` also cuts the «Animación» *("Animation")* sweep and takes it to t = 1 on changing date or range; (2) `/eventos/1983`: reconstructed daily chart Jan–Dec 1983 (Puerto Pilcomayo, INA) with a ±σ band, documented maximum 9.01 m (29-05-1983, DMH/ANNP) marked separately, difference −0.18 m explained (epoch offset) and «Ver la crecida de 1983 en el mapa» *("See the 1983 flood on the map")* button (`/escenarios`, 1 Apr → 30 Jul 1983) with the note on today's terrain; (3) DMH automatic stations: re-verified, **still without code, coordinates or series** → `planned (sin datos)` *(no data)*, see `docs/data-sources/dmh-automaticas.md` | Sonnet | Opus | 🟡 implemented 2026-12-21; pending validation by Opus (the "clean map when ▶ finishes" failure did not reproduce in headless Chromium: see notes) |
| S23 | **Observed rain (DMH automatic stations)**: `ingest emas` (`emas/data.json` snapshot + accumulated rain per local day from `precipitacion-automatica/data.php`, with history and revisions), hourly `emas.yml`, `emas-stations`/`emas-latest`/`emas-daily`/`emas-recent` contracts; «Lluvia observada (estaciones DMH)» *("Observed rain (DMH stations)")* layer on `/mapa`, «Lluvia medida cerca» *("Rain measured nearby")* (≤ 25 km, up-to-date station) on the point card and on `/me-llega-el-agua`, measured-vs-forecast on `/pronostico` and a line in the Telegram notice; semantics inferred and documented in `docs/data-sources/dmh-emas.md` | Sonnet | Opus | ✅ 2026-12-21 |
| S24 | **More realistic flood simulation**: (1) terrain without buildings or trees (FABDEM, CC BY-NC-SA 4.0) instead of the DSM; (2) calibration of the vertical offset with observed water (Sentinel-1 and Sentinel-2 MNDWI; IoU / hit rate / false alarm, before and after, by terrain); (3) water surface between DMH stations (estimated zeros with uncertainty, `water-profile.json`); (4) OSM watercourses "burned" into the terrain; (5) probably flooded streets and roads on the map and «calles cerca con agua» *("nearby streets with water")* at each place; (6) depth colours with a single helper; `flood build`, `water-profile`, `flood-calibration`, `pilot-roads` contracts | Sonnet | Opus | ✅ 2026-12-23 (see `docs/methodology/flood-simulation.md` §S24) |
| S27 | **Outlook on the whole Paraguay River and national search**: (1) seasonal outlook for Bahía Negra, Fuerte Olimpo, Vallemí, Concepción, Rosario, Villeta, Alberdi and Pilar (`outlook/stations.py`: proxy chosen by out-of-sample error among Pilcomayo, Formosa, Ladário, Porto Murtinho and Asunción, with lag, regression, σ and backward extension; same model zoo, backtest, selection and CQR margin; soft failure per station; ≈ 70–105 s per station); (2) station selector on `/pronostico`, outlook on each station card, and the water profile (S24) driven by each station's own outlook on outlook dates (`stationLevelsOn`); (3) static index of places in Paraguay (OSM/Overpass, ODbL) with accent-insensitive, typo-tolerant search in `LocationPicker`, `places build`; (4) places outside the pilot: nearest DMH station, today's level, outlook, rain and a notice that the river map does not cover the area (Paraná/Chaco: no river data) | Sonnet | Opus | ✅ 2026-12-23 (see `docs/methodology/seasonal-outlook.md` §S27, `flood-simulation.md` §S27, `docs/data-sources/admin-boundaries.md`) |
| S26 | **User experience**: progressive disclosure (a single `Disclosure` component: «Cómo se calcula» *("How it is calculated")*, «Fuentes y límites» *("Sources and limits")*, «Ver más» *("See more")*; mandatory attributions in one visible line), one-time-per-browser step-by-step guide (`/me-llega-el-agua` 6 steps, `/escenarios` 4), and share/download the simulation: Web Share + WhatsApp + link that reproduces place/range/date/case, PNG image, short video (MediaRecorder, MP4/WebM) and GIF (gifenc) with date header, legend, markers and the notice «experimental, no oficial» *("experimental, unofficial")*. Rules in `docs/ux.md` | Sonnet | Opus | ✅ 2026-12-23 |
| S25 | **Citizen context**: return periods of the Asunción level (table from IDB IDB-TN-02494 Table 4 p. 74 + own GEV/Gumbel analysis with bootstrap CI, `ingest return-periods`, `return-periods` contract), river status and «¿qué tan seguido llega el río a esta altura?» *("how often does the river reach this height?")* bar on the home page, «El río en otras ciudades» *("The river in other cities")* panel (level, 7-day change and trend of the Paraguay River stations, with the notice that the gauges are not comparable), evacuated/affected families with quote, date and link (`curated/affected.yml`, `ingest affected --verify`, `affected` contract), emergency phone numbers verified at an official source and «Comparar años» *("Compare years")* (up to 5, observed vs reconstructed, peak table) on `/estaciones/[Asunción]` | Sonnet | Opus | ✅ 2026-12-23 |
| S29 | **Paraná River and Pilcomayo/Chaco**: INA gauges on the Paraná with official alert/evacuation levels, evaluation of a short outlook (≤ 45 days) on the Paraná (today withheld), general horizon rule (last lead time with coverage ≥ 70 %) and «menos confiable» *("less reliable")* notice on intermediate spans, answer outside the pilot with the corresponding river (level, trend, neighbouring gauge, outlook) and stations grouped by river | Sonnet | Opus | ✅ 2026-12-24 |
| S30 | **Press headlines**: `ingest news` (news RSS and sitemaps of 6 outlets, robots.txt respected; only title, outlet, date, link and feed summary), `noticias` workflow 4×/day, `news` contract and «Qué dice la prensa» *("What the press says")* block on the home page | Sonnet | Opus | ✅ |
| S28 | **Places, corridor and riverside embankments**: OSM reference places on the map and in search (`ingest poi`, weekly); riverside walkways and embankments as a barrier with estimated elevation (FABDEM); separate checkbox for the orange streets; corridor water map: only Villeta active (with a "less certain estimate" notice); Concepción, Alberdi and Pilar withdrawn (`curated/flood_zones.yml`) | Sonnet | Opus | ⏳ implemented, pending review (see `docs/methodology/flood-simulation.md` §S28) |
| S31 | **Water level along the whole corridor**: activate Concepción, Alberdi and Pilar with a notice; `flood corridor` (FABDEM 90 m, Paraguay and Paraná rivers, official zeros on the Paraná, Sentinel-2 calibration per stretch), `flood-corridor` contract, lazy per-stretch web loading and notices; street legend | Sonnet | Opus | ⏳ implemented, pending review (`docs/methodology/flood-simulation.md` §S31) |
| S33 | **Satellite bias correction** (applied offset = max(measured, 0), field observation) and **DMH automatic level stations** (ingestion, /estaciones, outside-map answer). | Sonnet | Opus | ⏳ implemented, pending review |
| S34 | **Upstream and downstream in the short forecast** (1–14 d): DMH/ANA/INA/GloFAS neighbours with physical lag, history from 1975, adopted only if it wins in backtest and test; more stations; automatic stations ready to join. | Sonnet | Opus | ⏳ implemented, pending review |

**0.1 exit criteria** (spec §16.2 adapted): the public web loads a map; a point can be queried
by coordinates/URL/Plus Code/click; the card shows DSM elevation with dataset, resolution and
warnings; the Asunción series is shown with date and source and can be downloaded as CSV; the source
catalogue exists with its status; the 1983 page exists with what is verified and its limits; tests are green;
`docker compose up` (S2) brings up API + DB with the same data.

After 0.1: 0.5 (CHIRPS, Open-Meteo, MADES/OSM hydrography, distance to watercourses, walk-forward
baselines) ✅, 1.0 (validated forecast, scenarios ✅, SAR detection → S15, seasonal outlook → S16).

## 5. Rules for all agents

- Do not invent data, coordinates, thresholds, metrics or source capabilities. If something is missing:
  `null` + a note in `limitations`.
- Synthetic data only in `**/fixtures/**`, with `"synthetic": true` or an equivalent comment.
- The specification's private test points in Limpio are **not** written into the repo.
- Respectful scraping: 1 request per source per run, identifiable User-Agent
  (`PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py)`), timeout, no aggressive retries.
- Every screen with estimates carries: *"Estimación informativa, no constituye una alerta oficial
  ni sustituye indicaciones de las autoridades."* *(Informational estimate; it is not an official alert
  nor does it replace instructions from the authorities.)*
- Agents **do not commit**: Opus validates and commits.

### S20 closing notes (2026-12-20)
- ✅ Map with the water of the most likely level (blue), amber «podría llegar» *("could reach")* hatching visible by default and hideable, «hoy» *("today")* line; yes/no per place; new 🟢🟡🔴 rule with tests.
- ✅ From/to range + ▶ that respects the range and travels in the link; single `LocationPicker` (`/mapa`, `/me-llega-el-agua`, `/escenarios`); rain per place (Open-Meteo, 16 days).
- ✅ Rain waterlogging (DSM sinks, pilot only; not validated against events; official stormwater network not public, not modelled). General and NOT official heavy-rain thresholds (`docs/methodology/pluvial.md`).
- ⚠️ Upper-basin rain: evaluated (monthly CHIRPS v3) and **not integrated**: mixed improvement, within the noise (`docs/methodology/seasonal-outlook.md`).
- Telegram notice: heavy rain for Greater Asunción and one outlook line. - ✅ (closure of pending items) Rain on the technical screens: `/mapa` point card (16 days + sink status), `/estaciones/[id]` with location (7 days; without location: a note) and `/pronostico` (Greater Asunción, 16 days, with the clarification that local rain and upper-basin rain do not enter the level forecast). Optional layer «Zonas donde se junta el agua de lluvia» *("Areas where rainwater collects")* (off by default) on `/mapa`, `/me-llega-el-agua` and `/escenarios`, with OSM drains in the same panel. Shared code: `lib/rain/`, `lib/pluvial/`.
- Pending: seasonal rain forecast not incorporated (there is no free and evaluable one).
