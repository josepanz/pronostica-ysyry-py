# Roadmap

**Idioma / Language:** [Español](ROADMAP.md) · [English](ROADMAP.en.md)

Source of truth: [docs/PLAN.en.md](docs/PLAN.en.md). Status as of 2026-12-20. Legend: ✅ done · 🟡 in progress · ⬜ planned.

## 0.1 — River level and point observatory (✅)

S0, S1a, S1b, R, S1c, S2 (Supabase + PostgREST + Compose, ADR-015), S3 (2021–2025), S4 (31 conventional
stations), CI on every push. Pending formal closure: test `docker compose up` end to end.

## 0.5 — Hydrological context and baselines (✅)

- CHIRPS v3 rainfall (S5/S8) and Open-Meteo in the browser.
- OSM hydrography and distance to watercourses (S6).
- Walk-forward baselines with the 2025 test set untouched (S7).

## 1.0 — Forecast, scenarios and satellite (🟡)

- ✅ Experimental operational forecast with safeguards (S10); today only Fuerte Olimpo.
- ✅ Animated topographic screening scenarios (S11) and the citizen view "¿Me llega el agua?" *("Will the water reach me?")* (S13).
- ✅ Daily Telegram notice.
- 🟡 S14 Complementary sources (implemented, pending validation): GloFAS (discharge 1997–today and forecast to ~200 days, 10 points), upstream
  levels (ANA Brazil, INA Argentina; INA Puerto Pilcomayo since 1910 correlates 0.996 with Asunción), 61 cited press records.
- ✅ S15 Water detection with Sentinel-1 radar (observed, with partial validation: the area–level relationship was not confirmed).
- ✅ S16 Seasonal outlook for Asunción (minimum March 2027, published up to ~200 days), with daily retraining.
- ✅ S20 Rain by place (Open-Meteo 16 days), pluvial waterlogging (DSM sinks, separate from the river), map with the water of the most likely level, from/to range with ▶, single location picker and upper-basin rain evaluated in the backtest (see `docs/methodology/seasonal-outlook.md`).
- ✅ S22 Retrospective: range going back to 1910 (reconstructed series), past level measured/reconstructed ±σ/no data, answer in the past tense, ▶ past→future with the source per frame and satellite water of that day (±3 days) over the simulated water (`/me-llega-el-agua` and `/escenarios`).
- ✅ S23 Observed rain: DMH automatic weather stations (97, `emas/data.json`) and accumulated rain per local day ("Precipitación Acumulada" *(Accumulated Precipitation)* listing), hourly ingestion with history, layer on `/mapa`, «Lluvia medida cerca» *("Rain measured nearby")* (≤ 25 km, station up to date), measured versus forecast on `/pronostico` and a line in the Telegram notice (`docs/data-sources/dmh-emas.md`).
- ✅ S27 Seasonal outlook evaluated at 9 stations of the Paraguay River (published only where and as far as it is reliable; proxy and lag chosen by the data, backtest and calibration per station), water profile driven by them, offline national place search (OSM, ODbL) and answer for places outside the pilot (nearest station and rain).
- ✅ S28 Reference places (map and search), riverside embankments as a barrier in the pilot (elevation estimated with uncertainty) and a separate checkbox for the orange streets. Villeta activated on 2026-12-24 with the «estimación más incierta» *("less certain estimate")* notice (pending validation with local observation). Pending: water map in Concepción, Alberdi and Pilar (withdrawn: high false alarm; local observation is missing), streets and sinks outside the pilot, measured defense elevations (not published).
- ✅ S17 Minor fixes (button contrast, preload 404, CHIRPS `rnl`/`sat`, Supabase pause).

Every forecast or outlook is published as **experimental, unofficial, for reference only**, with its
validation in view; the model is retrained every day with the new data.

- ✅ S29 Paraná River and Pilcomayo/Chaco: INA gauges with official levels, answer by river outside the pilot and stations grouped by river; Paraná outlook evaluated and withheld (it was not reliable). General rule: it is published up to the last lead time whose 10–90 % band was right ≥ 70 %; intermediate spans that fall short are flagged as "less reliable".
- ✅ S30 «Qué dice la prensa» *("What the press says")*: automatic headline collector (news RSS/sitemaps only, no keys) about the river flood and waterlogging, with filtering, no duplicates, 90-day retention and a link to the original article (`docs/data-sources/noticias.md`).
- ✅ S31 Concepción, Alberdi and Pilar activated (notice "very uncertain") and a coarse (90 m) water map of the corridor of the Paraguay (Vallemí → confluence) and Paraná (confluence → Encarnación) rivers, with false alarm per stretch; street legend only where there are streets. Pending: validation with local observation and official zeros for the Paraguay gauges.
- ✅ S34 Short forecast (1–14 d) using upstream/downstream stations and GloFAS where it beats the previous one; automatic stations enter the evaluation after 1 year. Pending: evaluate against the full 2026–2027 flood and repeat with the 2026 test.
- ✅ S33 Satellite bias correction (blue no longer subtracts water) and DMH automatic river level stations (experimental).

## Low priority

- ~~S18 SIAGUAPY/MADES watercourses~~ ✅ done: basins, hydrographic units and the pilot's water network as context (see `docs/data-sources/siaguapy.md`).
- ~~S19 Daily replay of 1983~~ ✅ (reconstructed from Puerto Pilcomayo, with a ±σ band and the documented maximum separately) and ▶ that keeps the last frame. DMH automatic stations: **no data** (no code, coordinates or series; see `docs/data-sources/dmh-automaticas.md`).

## 2.x — Additional modules (⬜)

Rain, drought and heat under the Pronostica Ysyry PY brand; to be detailed when 1.0 closes.

> Informational estimate; it is not an official alert nor does it replace instructions from the authorities.
