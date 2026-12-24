# GloFAS v4 via the Open-Meteo Flood API (S14)

**Idioma / Language:** [Español](glofas.md) · [English](glofas.en.md)

**Modeled** daily discharge (m³/s) of the Paraguay River: reanalysis since 1997, operational archive since 2023-06 and a 50-member ensemble forecast 210 days ahead. It serves to fill in what DMH does not publish (its page only shows 15 days) and for the seasonal outlook (S16). **It is not a measurement.**

## Access, license and conditions (verified 2026-12-20)

- Public API without a key: `https://flood-api.open-meteo.com/v1/flood` (documentation: <https://open-meteo.com/en/docs/flood-api>).
- Parameters used: `daily=river_discharge`, `models=consolidated_v4` (reanalysis) / `forecast_v4` (operational archive and forecast), `start_date`/`end_date`, `ensemble=true`, `past_days`, `forecast_days=210` (maximum).
- Data license: **CC BY 4.0** (<https://open-meteo.com/en/terms>). Attribution used: «Datos GloFAS v4 (Copernicus Emergency Management Service, JRC/ECMWF) servidos por Open-Meteo.com (CC BY 4.0) — https://open-meteo.com/ — Uso no comercial» ("GloFAS v4 data (Copernicus Emergency Management Service, JRC/ECMWF) served by Open-Meteo.com (CC BY 4.0) — https://open-meteo.com/ — Non-commercial use").
- The free API is **for non-commercial use only** (fewer than 10 000 calls/day, 5 000/hour, 600/minute). The project makes ~30 calls per daily run (3 per point, 1,5 s pause). If the site were to carry advertising or subscriptions, it would have to move to a paid plan.
- The API weights the limit by the number of points per request (with requests of 49 points, HTTP 429 was obtained when repeating them without a pause): the pipeline requests one point at a time.

## What is published

| File | Contents |
|---|---|
| `glofas/{punto}.json` (`glofas-series`) | `reanalysis` (consolidated_v4, 1997-01-01 to 2025-05-31), `operational` (forecast_v4 from 2023-06-01 to today), cell used (`grid`), mean discharge, limitations |
| `glofas/{punto}.forecast.json` (`glofas-forecast`) | 50-member ensemble: control, mean, p10, p25, p50, p75, p90, min and max per day (≈ 200 days) |
| `glofas-fit/{station_id}.json` (`glofas-fit`) | discharge ↔ DMH level relationship over the overlap (see below) |

Everything carries `kind: "modelado"` ("modeled") (or `"evaluacion"`, "evaluation"). The consolidated reanalysis ends ~1,5 years before today; what comes after comes from the operational archive, **which is a different run** (over the 2023-06..2025-05 overlap the two agree with r = 0,99 at Asunción and means of 1880 and 1893 m³/s). The Open-Meteo documentation says «desde 1984» ("since 1984"); at the points used, `consolidated_v4` starts on **1997-01-01** (1984–1996 come back empty).

Ingestion: `python -m pronostica_pipelines ingest glofas` (daily in the cron; incremental reanalysis), `--backfill` re-downloads the full reanalysis (manual), `--point <id>` a single point.

## Choosing the coordinates (the cell may fall on another channel)

The API snaps each request to its own ~5 km grid (the returned cell may be up to ~0,05° from the requested point): the published file carries `grid` (the cell actually used), which is the one that counts. For each station a window of surrounding cells was requested (±0,10° to ±0,20°), the mean discharge of each was computed (reanalysis 2022-06..2025-05), those with discharge < 90 % of the window maximum were discarded (small tributaries or another channel) and the one closest to the station was taken.

| Point | Station (source coordinate) | Cell used (`grid`) | Distance | Mean discharge 1997–2025-05 | Most recent discharge |
|---|---|---|---|---|---|
| Ladário (upstream) | ANA 66825000 (−19,0017, −57,5942) | −19,025, −57,625 | 4,1 km | 2360 m³/s | 406 m³/s |
| Bahía Negra | DMH (−20,2298, −58,1676) | −20,275, −58,175 | 5,1 km | 3066 m³/s | 880 m³/s |
| Fuerte Olimpo | DMH (−21,0434, −57,8696) | −21,025, −57,925 | 6,1 km | 3152 m³/s | 963 m³/s |
| Vallemí | DMH (−22,1582, −57,9589) | −22,175, −58,025 | 7,1 km | 3352 m³/s | 2041 m³/s |
| Concepción | DMH (−23,4075, −57,4546) | −23,425, −57,525 | 7,4 km | 3567 m³/s | 3191 m³/s |
| **Rosario** | DMH (−24,4485, −57,146) | −24,275, −57,275 | **23,3 km** | 4681 m³/s | 6621 m³/s |
| Asunción | DMH (−25,2760, −57,6406) | −25,275, −57,675 | 3,5 km | 4995 m³/s | 9182 m³/s |
| Villeta | DMH (−25,5057, −57,5755) | −25,525, −57,625 | 5,4 km | 5058 m³/s | 9660 m³/s |
| Alberdi | DMH (−26,1830, −58,1383) | −26,225, −58,175 | 5,9 km | 5263 m³/s | 9375 m³/s |
| Pilar | DMH (−26,8691, −58,3289) | −26,825, −58,375 | 6,7 km | 5879 m³/s | 10 092 m³/s |

Sanity checks:

- **Magnitude**: mean discharge grows from upstream to downstream with no inversions (Ladário 2360 → Pilar 5879 m³/s), and today's value at Asunción (~9200 m³/s) is that of the large river, not of a tributary. The request the task guide uses as an example, (−25,28, −57,65), falls in the same cell used for Asunción.
- **Rosario**: GloFAS has no river cell near the DMH coordinate (the neighboring cells yield < 4 m³/s); the nearest river cell is used, 23 km to the north, which represents the river upstream of the point, not the station. Treat it with caution.
- The Concepción cell (−23,425, −57,525) yields 3567 m³/s; the highest-discharge cell of its window is about 17 km downstream and yields ~2 % more.
- The discharge was not cross-checked against gaugings from ANA or any other agency: the values are taken as a modeled signal (temporal shape), not as absolute gauged discharge.
- Isla Margarita (DMH) has no point of its own: the window evaluated for that station gave the same discharge magnitude as Fuerte Olimpo, but it is not published separately.

## GloFAS discharge ↔ DMH level relationship (evaluation, not a forecast)

`python -m pronostica_pipelines evaluate glofas-fit` computes, for each point with a DMH station, over the overlap (2021-01-01..today, 893–1841 days): Pearson and Spearman correlation, the lag with the highest Spearman (−5 to 60 days), an increasing isotonic fit level = f(discharge) and the error in meters, in-sample and with a 50/50 time split (trains on the first half, measures on the second); plus the same calculation per segment (reanalysis up to 2025-05-31 / operational archive from 2025-06-01).

**Honest result: the fit is POOR at all stations** (Pearson r between 0,43 and 0,61). At Asunción (n = 1841 days, 2021-01-01..2026-12-20): r = 0,47 (Pearson), ρ = 0,52 (Spearman), best lag 46 days (very flat lag curve), mean error of the isotonic fit 1,00 m in-sample (RMSE 1,25 m) and **1,09 m with time split, versus 1,24 m for simply predicting the average**: it barely improves. By segment: up to 2025-05-31 (reanalysis) r = 0,58 with lag 34 d; from 2025-06-01 (operational archive, only 229 days of higher water) ρ = 0,90 with lag 45 d but Pearson 0,71 (in a separate exploratory calculation, with a 10-day lag the Pearson of that segment gave ≈ 0,89). There is more detail per station in `glofas-fit/*.json`. Probable causes, unverified: 2021–2025 was almost entirely low water (at Asunción the mean annual level does not follow the mean annual discharge: 2025 has less discharge than 2021 and a higher level), GloFAS has little skill in that regime, and the real discharge-level relationship has hysteresis and backwater effects that a monotonic fit ignores.

Consequence for S16: **do not convert GloFAS discharge to meters with this curve**. Use the discharge as a trend signal/feature of the seasonal model and validate again with more high water. The fit clips outside the training range (today the Asunción discharge, ~9200 m³/s, exceeds the overlap maximum: 6052 m³/s), so it does not extrapolate.
