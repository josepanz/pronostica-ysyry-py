# Methodology — rainfall (0.5)

**Idioma / Language:** [Español](rain.md) · [English](rain.en.md)

## Historical rainfall: CHIRPS v3.0 (published)
- **Product**: CHIRPS v3.0 *final*, **`rnl`** variant (daily disaggregation with ERA5), daily, 0,05° (~5 km), at
  `data.chc.ucsb.edu/products/CHIRPS/v3.0/daily/final/rnl/{año}/chirps-v3.0.rnl.{año}.{mm}.{dd}.tif`.
  It replaces v2.0 (the source withdraws it after Dec-2026; S8 migration, 2026-12-20).
- **Verified format** (2026-12-20): global GeoTIFF 7200×2400 (60°N–60°S), float32, LZW, **in one-row strips, with no
  tiles or overviews: it is NOT a COG**. Since each row is an independent strip, reading the 7 rows of the bbox by
  HTTP range (`/vsicurl`) downloads only those strips (~100 KB/day, ~2 s) instead of ~12 MB/day (≈ 26 GB for
  2021–today). Origin (−180, 60), cell 0,05°.
- **Why `rnl` and not `sat`**: both start from the *same* CHIRPS pentad total and differ only in how they split it
  across the 5 days (ERA5 vs IMERG Late V07); CHC does not recommend either one (daily README). `rnl` was chosen
  because it uses the same disaggregation source over the whole period (1981→today; `sat` starts in 1998 and depends on
  IMERG) and gives a temporally consistent series; `sat` keeps more fine-scale variability but is not independent of
  `rnl`. Sensitivity measured in the pilot area: see "Sensitivity rnl vs sat" below.
- **Latency**: a month's final data arrives ~2 weeks later (final 2026 reaches 2026-11-30 as of 2026-12-20).
  The **preliminary** data (`daily/prelim/sat`, always IMERG) arrives ~2 days after each pentad.
- **Preliminary**: published **separately**, in `rain/{area}.prelim.json/.csv` (same `rain-series` contract,
  `dataset_version` = "CHIRPS v3.0 PRELIMINAR (sat, IMERG)… será reemplazado por el final" (preliminary, will be
  replaced by the final)), only with the days after the last final day, and each time the final data catches up with
  them they are discarded. It is never mixed with the final series (different disaggregation method and without the
  final quality control). The website plots only the final series. In the database it is loaded with its own `dataset_version`.
- **Aggregation**: simple mean of the cells whose centre falls inside the area's bbox (`regions.yml`, via
  `rain_areas.yml`); `cells_used` = cells with data. Pilot `gran-asuncion-limpio`: 8×7 = 56 cells.
- **Date**: the source's UTC day, not shifted to Paraguay time (ERA5/IMERG use the UTC calendar day; the stations that
  feed the pentad may have other observation windows).
- **Gaps**: whatever the source does not publish is declared in `gaps`, never interpolated. The v3 series 2021-01-01 →
  2026-11-30 has **2160 days, with no gaps** (v2.0 had 1946 days and a gap Apr–May 2026). Preliminary: 15 days
  (2026-12-01 → 2026-12-15).
- **What it is NOT**: it is not point rainfall or a rain gauge measurement. CHIRPS is essentially a pentad/month
  product; the daily value is not independent (it splits the pentad using ERA5) and, if ERA5 gives zero for the pentad,
  the total is split evenly across its days (artificial wet spells). Daily extremes, rain onset and dry spells can
  differ a lot between `rnl` and `sat`. Correlation with river level does not imply causation.
- **Licence/citation**: the official page (chc.ucsb.edu/data/chirps3) states public domain (CC0) and CC BY 4.0; it is
  attributed. Funk et al. (2026), Sci. Data 13, 718, doi:10.1038/s41597-026-07096-4; data doi:10.15780/G2JQ0P.
- **Command**: `python -m pronostica_pipelines ingest chirps` (manual, incremental: final series and then
  preliminary; retries only missing days). Max. 3 simultaneous requests with a 0,5 s pause (the source responds 429 if
  abused); identifiable User-Agent. A series already published with a different `dataset_version`
  (e.g. v2.0) is not reused: it is rebuilt entirely. The full 2021→2026 load took ~35 min.

### v2.0 vs v3.0 comparison (common days, 1946: 2021-01-01 → 2026-06-30, area `gran-asuncion-limpio`)

The v2.0 series was taken from the one published before the migration (same cells and same averaging method).

| Year | Common days | v2.0 total (mm) | v3.0 total (mm) | v3/v2 | Days ≥ 1 mm v2 | Days ≥ 1 mm v3 |
|---|---|---|---|---|---|---|
| 2021 | 365 | 1153,8 | 1122,7 | 0,973 | 81 | 106 |
| 2022 | 365 | 1404,7 | 1188,6 | 0,846 | 85 | 106 |
| 2023 | 365 | 1494,5 | 1344,6 | 0,900 | 101 | 129 |
| 2024 | 366 | 1198,7 | 1096,2 | 0,914 | 94 | 100 |
| 2025 | 365 | 1193,4 | 1314,2 | 1,101 | 102 | 124 |
| 2026 (to 30-Jun) | 120 | 433,4 | 449,9 | 1,038 | 36 | 38 |
| **Total** | 1946 | 6878,4 | 6516,0 | 0,947 | 499 | 603 |

- Daily correlation (Pearson) **0,74**; Spearman 0,65. On 5-day totals: 0,89; on 30-day totals: 0,94. Mean daily
  absolute error 2,6 mm; mean difference v3 − v2 = −0,19 mm/day. Daily maximum: 77,9 (v2) vs 77,0 mm (v3).
- Reading: they agree fairly well at pentad/month scale and **disagree at daily scale**, as expected from two
  different disaggregations (CFSv2 vs ERA5) of the pentad total, and from different stations/corrections. v3 has
  ~21 % more days with ≥ 1 mm. In this area the 2021–2026 total of v3 is ~5 % lower than that of v2.0 (it varies from
  −15 % to +10 % depending on the year); this is not generalised to other areas. v2.0 is not published: v3 is the
  current series and the two are not mixed.

### Sensitivity rnl vs sat

Computed on 2026-12-20 over `gran-asuncion-limpio` with `python -m pronostica_pipelines analyze chirps-sensitivity
--out docs/methodology/rain-sensitivity.json` (code: `pipelines/pronostica_pipelines/sensitivity.py`; tests with
synthetic series in `pipelines/tests/test_sensitivity.py`). It compares the published `final/rnl` series with
`final/sat` read from the source with the same reader and the same areal mean (56 cells), over the **2160 common days**
2021-01-01 → 2026-11-30 (`sat` final exists for all those days). Full result: `docs/methodology/rain-sensitivity.json`.
It is a single pilot area; it is not generalised.

| Measure (rnl vs sat, 2160 days) | Value |
|---|---|
| Cumulative total rnl / sat | 7401,4 mm / 7401,4 mm (ratio 1,000; per year they differ by ≤ 0,1 mm) |
| Total of each pentad (426 complete) | identical: maximum difference 0,0 mm; correlation 1,000 |
| Monthly total (71 complete months) | correlation 1,000 |
| Daily correlation Pearson / Spearman | 0,806 / 0,715 |
| Daily mean absolute error / RMSE | 2,10 / 5,46 mm |
| Days ≥ 1 mm: rnl / sat | 683 / 600 (86,6 % of days agree on dry vs wet) |
| Days ≥ 20 mm: rnl / sat / in both | 105 / 110 / 68 (147 days ≥ 20 mm in either of the two) |
| Daily maximum rnl / sat | 81,9 / 101,0 mm |

Per year (days ≥ 1 mm rnl / sat): 2021 106/94, 2022 106/91, 2023 129/110, 2024 100/90, 2025 124/115, 2026 (to 30-Nov) 118/100.

Reading:
- It confirms what is expected by construction: both variants share the pentad total, so **5-day, monthly and annual
  totals are equivalent**; the choice between `rnl` and `sat` only matters at daily scale.
- At daily scale they are **not interchangeable**: ~13 % of days change from dry to wet (or vice versa); `sat` has
  ~12 % fewer days ≥ 1 mm (600 vs 683) and 5 more days ≥ 20 mm, but only 68 of the 147 days ≥ 20 mm coincide in both.
  The daily maximum of the period is 81,9 mm with `rnl` and 101,0 mm with `sat`. Any daily threshold (extremes, wet/dry
  spells) depends on the variant; that is why they are not mixed in one series and the preliminary data is published separately.
- Which one reproduces real rainfall better was not measured (there are no reference rain gauges in the repo): only how much they differ.

**Preliminary (`prelim/sat`) vs final**, days where the preliminary data is still published at the source (690 days,
2025-01-01 → 2026-11-30; of 699 possible, 9 could not be read and are omitted):

| Comparison (690 days) | Daily Pearson corr. | Pentad total: corr. / mean abs. diff. / max. diff. | Totals (mm) |
|---|---|---|---|
| `prelim/sat` vs `final/sat` | 0,932 (Spearman 0,995) | 0,914 / 4,65 mm / 52,9 mm | final 2560,3; prelim 2539,7 (ratio 0,992) |
| `prelim/sat` vs `final/rnl` | 0,749 | same as above (same pentad total as `final/sat`) | same |

Per year, the preliminary total against the final one: 2025 1297,7 vs 1225,1 mm (+5,9 %); 2026 1242,0 vs 1335,3 mm
(−7,0 %). That is, the preliminary data can deviate by several percent from the final data in the total, and by up to
~53 mm in one pentad; its days ≥ 1 mm agree with those of final-sat on 98,1 % of days. When the final data replaces the
preliminary data, recent values can change appreciably; the website already labels them as preliminary.

## Rainfall forecast: Open-Meteo (not published)
- It is queried by the **browser** per point (`/v1/forecast`, `precipitation_sum`,
  `precipitation_probability_max`, 7 days, `America/Asuncion`), cached in memory; no pipeline and no copy in the
  repo. URL configurable with `NEXT_PUBLIC_OPEN_METEO_URL`.
- It is always labelled "Pronóstico de lluvia (Open-Meteo) — no es un pronóstico del nivel del río" (Rainfall forecast
  (Open-Meteo) — it is not a river level forecast).
- Terms verified 2026-12-20 (open-meteo.com/en/terms): data CC BY 4.0 with attribution; free API for non-commercial
  use only (<10 000 calls/day, 5 000/hour, 600/min). If the project shows advertising or charges subscriptions, it must
  move to a paid plan or self-host.
- If it fails, the website says so; there are no fallback values.

## S20 — forecast rainfall by place and upper basin rainfall
- **By place** (web, in the browser): 16-day Open-Meteo (daily + hourly) at `/me-llega-el-agua`, in plain language ("jueves: 70 % de probabilidad, ~45 mm" (Thursday: 70 % probability, ~45 mm)),
  with general, unofficial heavy rain thresholds. Details and sources in `docs/methodology/pluvial.md`.
- **Summary in the Telegram notice**: one daily Open-Meteo query for the centre of Greater Asunción; it warns only with ≥ 20 mm/day or ≥ 7,6 mm/h and ≥ 50 % probability.
- **Upper basin (monthly CHIRPS v3)**: see `docs/methodology/seasonal-outlook.md` (`analyze outlook-rain` analysis).

## S21 — rainfall on the technical screens
- Same service, thresholds and wording as the citizen view (`lib/citizen/rain.ts` is the only definition; `lib/rain/summary.ts` summarises totals and heavy rain days; `lib/rain/useRainForecast.ts` makes the query, with a single
  request per place and session).
- **Point card in `/mapa`**: 16 days (daily mm, probability, heavy rain days marked) and hollow (low spot) status. **Stations** (`/estaciones/[id]`): 7 days at the station's location when the source published
  coordinates; without a location a note is shown and nothing else. **`/pronostico`**: rainfall context for Greater Asunción (same point as the Telegram notice, −25,28 / −57,63), 16 days.
- `/pronostico` makes clear that local rainfall is **not a variable** of the level forecast (or of the outlook) and summarises, without recomputing, the upper basin analysis (monthly CHIRPS v3, evaluated and **not integrated**:
  figures in `docs/methodology/outlook-rain-backtest.json`, explanation in `seasonal-outlook.md`).
- If Open-Meteo fails (no network, HTTP ≠ 200, unexpected format) the block says so and shows no fallback values; the CC BY 4.0 attribution is always shown.

## S23 — rainfall observed by the DMH automatic stations
- **What it is**: rainfall measured (not forecast or estimated by satellite) by the DMH automatic weather stations (EMAS), accumulated per **Paraguay local day** (the DMH "Precipitación Acumulada" (accumulated precipitation) listing) and queried again every hour (`emas.yml`). Semantics, evidence and terms: [docs/data-sources/dmh-emas.en.md](../data-sources/dmh-emas.en.md).
- **What it is NOT**: it is not areal rainfall (like CHIRPS) and is not compared with it; a station measures one point; it has no quality control; absent from the listing = "no rain recorded" or "not transmitting". It does not feed into the river level forecast or the outlook.
- **Where it shows**: `/mapa` (layer "Lluvia observada (estaciones DMH)" (observed rainfall, DMH stations): number = today's rainfall so far; grey = not transmitting today), point card of `/mapa` and `/me-llega-el-agua` ("Lluvia medida cerca" (rainfall measured nearby)), `/pronostico` (measured today against today's forecast for Greater Asunción) and the Telegram notice (yesterday and today, station closest to the centre of Greater Asunción).
- **"Nearby" rule**: the closest station at **25 km or less** (own criterion) whose last reading is **less than 3 hours** old (class `actualizado` (up to date) in the DMH feed). If the closest one is not transmitting today, a warning is given and it is not used; if there is none, this is said and no measured rainfall is shown.
- **Today and yesterday, not "last 24 h"**: the DMH publishes totals per local day; there are no intermediate readings to build an exact moving window. Today = 00:00 up to the last reading.
- Values ≥ 150 mm in a day are labelled "muy alto, sin control de calidad" (very high, no quality control) (own criterion; on 2026-12-20 one station shows 236,2 mm and it was not validated).
