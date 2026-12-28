# Seasonal outlook of the river level at Asunción (S16) — EXPERIMENTAL

**Idioma / Language:** [Español](seasonal-outlook.md) · [English](seasonal-outlook.en.md)

> **Experimental, unofficial, for reference only, may fail.** The model is retrained every day with the new data and keeps improving.
> Informative estimate; it does not constitute an official alert nor replace instructions from the authorities.

It answers: "how high or how low may the river at Asunción go in the coming months?". Target horizon: 31-03-2027 (subject to the publication rule: see "the band has to have been reliable");
**published** horizon: up to 200 days (≈ July 2027, the reach of the GloFAS ensemble), configurable with `OUTLOOK_MIN_END` and
`OUTLOOK_MAX_DAYS`. The longer the lead time, the greater the uncertainty (see "Results"). **There is no 3-month rainfall forecast skill.**

Artefacts (`data/published/v1/outlook/`, contracts in `contracts/`): `dmh-2000086218.json` (`outlook`), `.evaluation.json`
(`outlook-evaluation`), `.history.json` (`outlook-history`), `.reconstructed.json` (`reconstructed-series`). Code:
`pipelines/pronostica_pipelines/outlook/`. Daily step: `python -m pronostica_pipelines forecast outlook` (in `ingest.yml`, soft fail).

## 1. Reconstructed series (training data)

Priority per day: **DMH observed** (`d`) → **Puerto Pilcomayo proxy** (`p`) → quality press with a verified citation (`r`, only if there is nothing else)
→ interpolation of gaps ≤ 5 days (`i`). Each value keeps its quality and its uncertainty (`sigma_m`). `series/dmh-*.json` is never touched.

- Proxy: `Asunción(t) ≈ Pilcomayo(t+1) + offset`. The best lag in the 2021–2026 overlap (1675 days) is **+1 day** (r = 0.9974; with lag 0, r = 0.9965): INA publishes the last reading of the day, DMH the morning one.
- DMH-era offset (2021+): **−0.574 m** (drift −0.013 m/year), proxy error (σ) **0.11 m**.
- Historical-era offset: **−0.386 m**, derived from the ANNP annual extremes 1980–2019 (40 years; mean of maximum and minimum). Jump of ≈ 0.19 m between eras, **of unknown origin** (gauge zero or channel). Before 1980 the same offset is assumed with σ = 0.19 m. The ANNP extremes are a manual transcription of a chart (no second reader): the check against them (mean absolute error 0.08 m) **is not independent**, because they set the offset.
- Independent validation against verified press (18 data points between 2026-01 and 2026-12-05, where the value is proxy): mean absolute error **0.14 m**, bias +0.12 m (the proxy overestimates: the 2026 offset looks more negative, ≈ −0.67 m), maximum 0.69 m.
- Coverage: 1910-01-02 → 2026-12-20, 40,189 days with a value out of 42,722 (1841 DMH, 38,258 proxy, 90 interpolated, 0 press).

## 2. Models (p10/p50/p90 quantiles of the level at h days)

All are trained by time of year (origin in month M ⇒ rows within ≤ 45 days) and **only with rows whose target falls before the origin** (the backtest test verifies that modifying the future does not change the prediction).

| Model | What it is |
|---|---|
| `persist` (baseline) | today's level; band from historical changes at any time of year |
| `clim` (baseline) | typical level for that date, without looking at the current level |
| `clim_change` (baseline) | today's level + typical change for the season |
| `analog` | 20 years with similar level, 30-day rise and date (one per year); quantiles of what happened afterwards |
| `ridge_loc` | ridge regression of the change on the river's own level and 7/30/90-day variations; out-of-sample residuals (cross-validation by year) |
| `ridge_up` | `ridge_loc` + Ladário and Porto Murtinho (level and variations; their own ANA gauges) |
| `ridge_glofas` | `ridge_loc` + ln(**today's** GloFAS discharge at Asunción), available since 1997 |

Features are clipped to the range seen in training (no extrapolation). If today's state exceeds the 99th percentile for that time of year (it does today: 8.26 m against p99 = 6.78 m; 30-day rise 6.46 m against 3.1 m), the band is widened with that of the analogue years and `extrapolation.flag` is set.

**Calibration (CQR):** per model and horizon, margin = 80 % quantile of `max(p10 − y, y − p90)` over Nov–Jan origins since 1990; the final band is `[p10 − δ, p90 + δ]`. The join between horizons with different models is smoothed with a 15-day moving average.

**GloFAS:** the *future change* in discharge (ensemble) **does not enter the bands**: even using the reanalysis future change as a "crystal ball", the error does not improve (30 d: 0.798 → 0.786 m; 60 d: 1.087 → 1.098; 90 d: 1.225 → 1.230), and there is no archive of past forecasts to validate the ensemble. *Today's state* does contribute (`ridge_glofas`). The ensemble signal is published only as information. Discharge is never converted to metres (poor mapping, see `data-sources/glofas.md`).

## 3. Backtest protocol

Rolling-origin in 5-year blocks since 1945: the training for each block uses only origins with a target before the block. Origins every 3 days in Oct–Mar. Metrics: MAE of the median, mean *pinball* loss over p10/p50/p90 (≈ approximate CRPS), p10–p90 coverage (target 80 %). Selection per horizon with Nov–Jan origins **common to all models**: the best baseline is chosen, unless a candidate beats it by ≥ 2 % in 2010–2017 (`seleccion`) and does not worsen it in 2018–2026 (`confirmacion`). The `larga` periods (1945–2009) exclude GloFAS (it starts in 1997).

## 4. Results (Nov–Jan origin, MAE of the median in m; coverage with CQR margin)

Period 2018–2026 (`confirmacion`, n = 256 origins per horizon, autocorrelated: few independent seasons) and 1945–2009 (`larga`):

| Horizon | Chosen model | MAE 2018–26 | Persistence | Climatology | 10–90 % coverage 2018–26 (cal.) | MAE 1945–2009 (pers. / clim.) | Coverage 1945–2009 |
|---|---|---|---|---|---|---|---|
| 7 d | ridge_glofas | 0.32 | 0.35 | 1.78 | 77 % | — | — |
| 14 d | ridge_glofas | 0.56 | 0.59 | 1.73 | 85 % | — | — |
| 30 d | ridge_loc | 0.82 | 0.92 | 1.62 | 86 % | 0.85 (0.90 / 1.34) | 79 % |
| 60 d | analog | 1.23 | 1.36 | 1.66 | 72 % | 0.99 (1.15 / 1.28) | 79 % |
| 90 d | ridge_loc | 1.36 | 1.57 | 1.78 | 73 % | 1.00 (1.24 / 1.19) | 80 % |
| 100 d | ridge_loc | 1.36 | 1.59 | 1.77 | 75 % | 1.02 (1.26 / 1.19) | 80 % |
| 130 d | ridge_loc | 1.46 | 1.60 | 1.91 | 54 % | 1.09 (1.45 / 1.21) | 80 % |
| 150 d | ridge_loc | 1.47 | 1.61 | 1.96 | 51 % | 1.16 (1.59 / 1.29) | 80 % |
| 175 d | clim (nothing beats it) | 1.97 | 1.55 | 1.97 | 41 % | 1.38 (1.69 / 1.38) | 78 % |
| 200 d | clim (nothing beats it) | 2.07 | 1.38 | 2.07 | 46 % | 1.47 (1.67 / 1.47) | 79 % |

Honest reading:
- Up to ≈ 100 days the models improve on persistence and climatology by 10–25 %, in both periods. At 7–21 days today's GloFAS discharge adds something in 2018–2026.
- Beyond ≈ 110 days the advantage fades and in 2018–2026 (years of extreme floods) persistence or climatological change **beat** the models chosen with 2010–2017, and the bands cover only 40–55 %: they are too narrow for the recent regime. That is why from 110 days on they are labelled "more uncertain". At 175–200 days the climatological band (`clim`) is published because nothing beats it over the long period.
- The uncalibrated coverage of the band (`coverage` columns of the evaluation) is 50–85 % depending on horizon and period; the CQR margin brings it to ≈ 80 % in 1945–2009 but does not correct the 2018+ regime change (the `confirmacion` margin comes from origins ≤ 2017, an honest holdout).
- The selection uses few independent years (8 for selection, 9 for confirmation) with many models: there is overfitting of the choice; the differences between neighbouring models are small compared with the width of the band.

## 5. Today's outlook (origin 2026-12-20, level 8.26 m)

Published median and 10–90 % band (see `outlook/dmh-2000086218.json`): **31-01-2027: 6.08 m (4.82–8.52)**, **28-02-2027: 6.61 m (5.05–8.38)**, **31-03-2027: 4.82 m (3.36–8.34)**; 30-04: 5.10 (3.47–8.90); 31-05: 4.60 (2.67–9.56); 30-06: 3.80 (1.53–9.13). The upper band includes the scenario of the river staying high (the historical maximum is 9.01 m, 1983). The models disagree by up to ≈ 1.5 m (analogue years higher; regressions lower).

## 6. Daily retraining and verification

`forecast outlook` rebuilds the reconstruction, repeats the full backtest and refits with all the data (≈ 1–2 min). It archives the day's forecast in `outlook/*.history.json` (one run per origin date) and compares it with what the DMH observed (`d`) when each target date arrives: mean error, bias and coverage per horizon. The website shows "updated today with N days of data" and the accumulated 7-day error since verification began (it starts on 2026-12-20; until there are mature forecasts the backtest MAE is quoted).

## 7. Limitations

- No rainfall forecast: the model does not know how much it is going to rain; it only knows what state the river/basin is in and what happened in similar years.
- Regime changes (channel, gauge zero, climate): the proxy offset changed by ≈ 0.19 m between eras; levels from different decades are not exactly comparable (proxy σ ≥ 0.11 m; 0.19 m before 1980).
- Current state outside what has been seen (p99): the real uncertainty exceeds that of the backtest.
- Datum differences between stations (Ladário and Porto Murtinho use their ANA zero; they only enter as features).
- The band is not a guaranteed probability; coverage reported above.
- (S27) The other stations on the Paraguay River have their own outlook with regression-based reconstruction (see section S27 at the end); their histories are less solid than that of Asunción.

## Publication rule: how far and with what confidence (all stations, since 2026-12-24)

A 10–90 % range that in practice is right 45 % or 60 % of the time misleads if no warning is given. Rules:

1. The calibration margin (CQR) comes **only from 2010–2017 origins** (if not enough, 1990–2017). `confirmacion` (2018+) never calibrates, and the published band uses that same margin: it is the band that was evaluated.
2. For each lead time, the p10–p90 coverage of the model **actually used today** is measured on `confirmacion` (Nov–Jan).
3. **Withheld** (with the reason in plain language) if the first lead time (7 days) covers less than 70 %, or if no lead time is both reliable (≥ 70 %) and better than the baseline.
4. Otherwise, it is published **up to the last lead time that meets both** (coverage ≥ 70 % and beats the reference), without exceeding the maximum (200 days; 45 on the Paraná).
5. Intermediate stretches with coverage < 70 % are published **flagged** (`low_confidence_ranges`: `from`, `to`, `coverage`, `low_confidence: true`). A day between two lead times of the grid is flagged if either of the two fails. The website shows: «Menos confiable: en las pruebas con años pasados, el rango acertó X de cada 10 veces (debería ser 8)» ("Less reliable: in tests with past years, the range was right X out of every 10 times (it should be 8)"), with X rounded down, on /me-llega-el-agua (answer and map header; the day strip reaches 14 days, before the outlook starts), /escenarios, /pronostico, the station card and the exported image/GIF/video.

Owner's decision (2026-12-24): Asunción is published up to 110 days with the warning, instead of being cut at the first lead time that fails. `minimum_end` in the artefact is `min(31-03-2027, target_end)`. The earlier results sections (S16, S27) describe the evaluation as of their date; the current state is this one (run with origin 2026-12-23):

| Station | Published | "Less reliable" stretches (worst coverage of the stretch) |
|---|---|---|
| Asunción | up to 110 d (2027-04-12) | 22-02 to 22-03 (64.5 %) |
| Bahía Negra | withheld: Data needed by the chosen method is missing today, and the replacement method was not reliable in tests with recent years. | — |
| Fuerte Olimpo | up to 60 d (2027-02-21) | — |
| Vallemí | up to 14 d (2027-01-06) | — |
| Concepción | up to 100 d (2027-04-02) | — |
| Rosario | up to 100 d (2027-04-02) | — |
| Villeta | up to 110 d (2027-04-12) | 22-02 to 22-03 (65.2 %) |
| Alberdi | up to 130 d (2027-05-02) | 07-01 to 21-01 (69.7 %); 23-01 to 22-03 (64.6 %) |
| Pilar | withheld: Data needed by the chosen method is missing today, and the replacement method was not reliable in tests with recent years. | — |
| Ciudad del Este (Paraná) | withheld: The uncertainty range was not reliable in tests with recent years: already at 7 days it included what happened less than 70 % of the time. | — |
| Ayolas (Paraná) | withheld: In tests with past years no model beats the simple reference (climatology or persistence) at the lead times with a reliable range. | — |
| Itá Corá (Paraná) | withheld: In tests with past years no model beats the simple reference (climatology or persistence) at the lead times with a reliable range. | — |
| Itá Pirú (Paraná) | withheld: In tests with past years no model beats the simple reference (climatology or persistence) at the lead times with a reliable range. | — |
| Encarnación (Paraná) | withheld: It is in the Yacyretá reservoir: the level is set by the dam and barely varies (about 10 m), so there is nothing to forecast. | — |
| Salto del Guairá (Paraná) | withheld: It is in the Itaipú reservoir: the level is set by the operation of the dam, not by the river. | — |

Notes: the 70 % cut-off is strict (69.7 % is flagged). If data needed by the chosen model is missing today, the baseline that replaces it is evaluated; if at 7 days that one does not reach 70 %, the station stays withheld until the data arrive (today Bahía Negra and Pilar). Since a baseline does not "beat the reference", the lead times served by the replacement do not extend the horizon: today several models ask for the level of 90 days ago and it falls in a Ladário (ANA) gap, which shortens Vallemí (14 days) and Fuerte Olimpo (60 days). The horizon can change from one day to the next because of this. The water profile uses the level of each neighbouring station without a warning of its own: the warning in the citizen answer is that of Asunción.

## S20 — upper-basin rainfall as a candidate feature (evaluated, NOT integrated)

**Question:** does adding the areal rainfall of the upper Paraguay River basin (Pantanal, upstream of Ladário) improve the outlook?

**Feature.** CHIRPS v3.0 *monthly* (`monthly/global/tifs/chirps-v3.0.AAAA.MM.tif`, 1981-01 → 2026-11, 551 months, read via HTTP-range window), simple mean of the
0.05° cells inside a **documented, approximate bbox** lon −59.5…−54.5, lat −19.0…−14.0 (the Bacia do Alto Paraguai/Pantanal occupies ~14–23° S and 55–60° W according to
Embrapa/ANA; it is cut off at the latitude of Ladário ≈ 19° S). **It is not a hydrographic polygon** (HydroBASINS was not used) and it includes some terrain outside the basin.
Features per origin (only complete months before the origin month, because the final product arrives ~2 weeks late): `rain1` (last month) and `rain3` (3-month sum).
Monthly rather than daily was tested because the daily data 1981–today are ~16,000 files; the monthly ones are 551.

**Protocol.** The same rolling-origin backtest (5-year blocks, origins every 3 days, training only with targets before the block), Nov–Jan origins common to the
five models compared: `ridge_loc`, `ridge_loc_rain`, `ridge_up`, `ridge_up_rain`, `clim_change`. The rainfall models train only from 1981 (without rain there is no feature), the others from 1945:
part of the difference may be due to the training period. Command: `python -m pronostica_pipelines analyze outlook-rain --out docs/methodology/outlook-rain-backtest.json`.

**Results** (mean pinball loss in m — lower is better — / p10–p90 coverage, target 0.80; n = common origins):

| Period | h (days) | n | ridge_up | ridge_up + rain | ridge_loc | ridge_loc + rain |
|---|---|---|---|---|---|---|
| selection 2010–17 | 30 | 207 | 0.331 | **0.319** | 0.325 | 0.336 |
| selection | 60 | 208 | 0.414 | **0.392** | 0.403 | 0.417 |
| selection | 90 | 208 | 0.409 | 0.409 | **0.392** | 0.407 |
| selection | 100 | 208 | **0.404** | 0.409 | **0.386** | 0.403 |
| confirmation 2018–26 | 30 | 256 | **0.254** | **0.254** | 0.269 | 0.277 |
| confirmation | 60 | 256 | 0.367 | **0.354** | 0.372 | 0.387 |
| confirmation | 90 | 256 | 0.406 | **0.396** | 0.425 | **0.413** |
| confirmation | 100 | 256 | 0.409 | **0.396** | 0.423 | **0.398** |

(In confirmation `ridge_up` and `ridge_up_rain` are the best at 30–60 d; see the full JSON with MAE and coverage.)

**Decision: it is not incorporated into the daily forecast.** Rainfall improves `ridge_up` at 30–60 days (−3.6 % and −5.3 % in selection; −3.5 % at 60 days in confirmation), does not improve it at 90 days
in selection and worsens it at 100 (+1.2 %); with `ridge_loc` it worsens in selection at all four horizons. The best selection model at 90–100 days is still `ridge_loc` without rain.
With ~200 origins from 8 highly autocorrelated seasons (in practice, 8 years), differences of 2–5 % are not distinguishable from chance; and the project rule requires a candidate to win by ≥ 2 % in selection
and not worsen in confirmation against the best alternative. The code (`outlook/rainfeat.py`, `ridge_*_rain` models in `models.py`) remains as a reproducible analysis: **it does not enter `MODELS` or `forecast outlook`**.
It will be re-evaluated when there are more seasons. No seasonal rainfall forecast is added: there is no free, documented one that can be evaluated against a comparable history.

## S27 — outlook for the other stations on the Paraguay River

In addition to Asunción, the outlook is published for **Bahía Negra, Fuerte Olimpo, Vallemí, Concepción, Rosario, Villeta, Alberdi and Pilar**
(`outlook/{estación}.json` + `.evaluation.json` + `.history.json` + `.reconstructed.json`, same contracts; `outlook` was extended with
`station_name` and `reconstruction`, and `reconstructed-series.method` with `kind`, `intercept_m`, `candidates`, `extension`). Isla Margarita has no
GloFAS point configured: it is not published. Code: `outlook/stations.py` (configuration, proxy choice,
reconstruction) and `outlook/run.py` (`run_station`, `run_all`). `forecast outlook` runs the 9 stations (Asunción first, because others use it
as a candidate proxy); if one fails or is withheld, the others continue (soft fail per station). `forecast outlook --station <id>` runs just one.
Actual time measured on a desktop PC: **≈ 70–105 s per station, 10.5–16 min for all 9** (most of it is the rolling-origin backtest).

### How each station's history is reconstructed

Only Asunción has annual extremes (ANNP 1980–2019) and press to set the Puerto Pilcomayo offset; the others have **only the DMH readings from 2021 onwards**
(Bahía Negra 896 days, Pilar 1113, Alberdi 1473, Fuerte Olimpo 1811, the rest ≈ 1840). So:

1. **Candidates** (published long series): INA Puerto Pilcomayo (1910+), INA Formosa (2006+), ANA Ladário (1900+), ANA Porto Murtinho (1939+) and the Asunción reconstruction (1910+).
2. For each candidate and each lag from −30 to +60 days, `DMH(t) ≈ a + b·proxy(t + rezago)` (`rezago` = lag) is fitted on the overlap (minimum 300 days). A positive lag uses the
   proxy's future: it is legitimate **only because it reconstructs the past**; the forecast model never sees that datum.
3. **The choice is made by out-of-sample error** (leave-one-year-out cross-validation, not by in-sample r). Among the candidates within ≤ 10 % of the best σ, the one with the longest history is preferred.
   r ≥ 0.90 is required; otherwise the outlook is withheld with the reason.
4. **Backward extension:** if the chosen proxy starts late (Formosa 2006 for Alberdi and Pilar), the earlier stretch is completed with the best longer-history candidate with r ≥ 0.85
   (Pilcomayo), with **its own, larger σ**. It is worse: the pre-2006 backtest of those two stations measures against a noisier target.
5. **Uncertainty** `σ`: the cross-validation of the proxy (`sigma_new`) from 2021 and, before 2021, `√(σ² + 0,20²)`: the 0.20 m is the change of era (gauge zero or channel) that was measured at
   Asunción (≈ 0.18 m) and that here **cannot be verified** (no independent annual extremes). These are assumptions, not measurements.
6. The observed series (`d`) always takes priority; `DMH` is never modified.

| Station | Chosen proxy | Lag (d) | r | σ 2021+ / before (m) | History from | Earlier extension | Days with data |
|---|---|---|---|---|---|---|---|
| Asunción (ref.) | INA Puerto Pilcomayo | −1 | 0.998 | 0.11 / 0.11 | 1910 | — | 40,192 |
| Bahía Negra | ANA Ladário | −6 | 0.937 | 0.29 / 0.35 | 1900 | — | 46,276 |
| Fuerte Olimpo | ANA Porto Murtinho | −5 | 0.975 | 0.31 / 0.37 | 1900 | Ladário (r 0.91, σ 0.52) before 1939 | 46,283 |
| Vallemí | ANA Porto Murtinho | 0 | 0.977 | 0.30 / 0.36 | 1939 | — | 31,651 |
| Concepción | ANA Porto Murtinho | 0 | 0.946 | 0.38 / 0.43 | 1909 | Asunción (r 0.93, σ 0.53) before 1939 | 41,208 |
| Rosario | Asunción reconstruction | +2 | 0.980 | 0.29 / 0.36 | 1909 | — | 40,194 |
| Villeta | Asunción reconstruction | 0 | 0.997 | 0.13 / 0.24 | 1910 | — | 40,192 |
| Alberdi | INA Formosa | 0 | 0.992 | 0.31 / 0.37 | 1910 | Pilcomayo (r 0.93, σ 0.71) before 2006 | 40,188 |
| Pilar | INA Formosa | +1 | 0.985 | 0.30 / 0.36 | 1910 | Pilcomayo (r 0.88, σ 0.82) before 2006 | 40,175 |

Negative lag = the proxy runs ahead (upstream): `Bahía Negra(t) ≈ Ladário(t − 6)`. For Fuerte Olimpo the best candidate is Porto Murtinho (downstream) with −5 days:
the river is so flat and its wave so slow that the daily-level fit prefers it; it is a result of the data (out-of-sample σ 0.31 m against 0.52 m for Ladário), not a causal relationship.
The long series of **Villeta is that of Asunción rescaled (slope 1.009)**: its skill is not independent of Asunción's. Rosario also depends on the Asunción reconstruction.

### Results per station (rolling-origin backtest, same protocol, selection and CQR calibration as Asunción)

MAE of the median in 2018–2026, Nov–Jan origins, in metres: **chosen model / if the river stayed the same (persistence) / typical climatology**; and coverage of the 10–90 % band with CQR margin (target 80 %).

| Station | 7 days | 30 days | 90 days |
|---|---|---|---|
| Asunción | ridge_glofas: 0.32 / 0.35 / 1.78 · 77 % | ridge_loc: 0.81 / 0.91 / 1.62 · 86 % | ridge_loc: 1.36 / 1.57 / 1.78 · 73 % |
| Bahía Negra | ridge_up: 0.08 / 0.12 / 0.90 · **45 %** | ridge_up: 0.22 / 0.37 / 0.85 · **57 %** | ridge_up: 0.48 / 0.95 / 0.86 · 79 % |
| Fuerte Olimpo | ridge_up: 0.10 / 0.14 / 1.25 · 73 % | ridge_up: 0.32 / 0.41 / 1.12 · 91 % | ridge_loc: 0.80 / 1.10 / 1.24 · 84 % |
| Vallemí | ridge_up: 0.14 / 0.15 / 1.17 · 89 % | ridge_loc: 0.41 / 0.40 / 1.08 · 89 % | ridge_loc: 0.85 / 1.07 / 1.24 · 76 % |
| Concepción | analog: 0.20 / 0.20 / 1.23 · 76 % | analog: 0.45 / 0.48 / 1.16 · 74 % | ridge_loc: 0.99 / 1.10 / 1.41 · 81 % |
| Rosario | ridge_glofas: 0.31 / 0.33 / 1.63 · 75 % | ridge_loc: 0.69 / 0.78 / 1.44 · 88 % | ridge_loc: 1.19 / 1.34 / 1.59 · 76 % |
| Villeta | ridge_glofas: 0.32 / 0.35 / 1.78 · 77 % | ridge_loc: 0.82 / 0.93 / 1.63 · 85 % | ridge_loc: 1.39 / 1.61 / 1.79 · 73 % |
| Alberdi | ridge_up: 0.32 / 0.41 / 2.01 · 79 % | ridge_up: 1.06 / 1.28 / 1.84 · 78 % | ridge_loc: 1.53 / 2.12 / 1.72 · 70 % |
| Pilar | ridge_up: 0.31 / 0.40 / 1.83 · 75 % | clim_change: 1.19 / 1.18 / 1.64 · 70 % | ridge_loc: 1.35 / 1.96 / 1.47 · 76 % |

Honest reading:

- **Upstream (Bahía Negra, Fuerte Olimpo)** is where it works best: the Ladário and Porto Murtinho levels arrive days earlier and bring the 30- and 90-day error down to less than half that of persistence (Bahía Negra 90 d: 0.48 against 0.95 m). **But Bahía Negra's band
  at 7 and 30 days covers only 45 % and 57 %** (margin calibrated with very small errors that then do not hold in 2018–2026): do not trust that short-range band; it is in `evaluation.json`.
- **Vallemí and Concepción at 7–30 days: no gain over persisting** (the chosen model ties with persistence; the selection rule chose a candidate for ≥ 2 % of pinball loss, not for MAE). At 90 days they do improve on persistence and climatology.
- **Pilar at 30 days:** the baseline wins (climatological change), nothing beat it: it is published that way.
- **At 90 days all stations** beat persistence and, except Bahía Negra/Fuerte Olimpo (by a lot), beat typical climatology by little; band coverage at that lead time is between 70 % and 84 %.
- At all of them today the current state is outside what has been seen for the time of year (p99): the band is widened with the analogue years (`extrapolation.flag`).
- No station was withheld because of a poor reconstruction (all r ≥ 0.93). If one were tomorrow, `status: withheld` is published with the reason.
- Published size: ≈ 4 MB in `outlook/`. The Asunción reconstruction is published in full (it is a candidate proxy for others); those of the other stations only **from 2020-01-01** (≈ 90 KB each; `method.published_from`): `period` and `coverage` describe the full series used in the backtest, which is reproduced with the published proxies and `method`.
- All live verifications (`history.verification`) start from zero for these 8 stations: they are archived from the first run (2026-12-23).

## S29: Paraná River (experimental, unofficial)

The Paraná is **regulated by the Itaipú and Yacyretá dams**: its downstream level depends on how much water is turbined and spilled, and that is not known in advance.

- Its own proxies: INA Argentine gauges (Puerto Iguazú, Posadas, Ituzaingó, Itá Ibaté, Itatí, Paso de la Patria, Corrientes) **since 1995** (with the dams in operation; before that it is another regime).
- Without GloFAS (the global model does not represent dam operation) and without the Ladário/Porto Murtinho features.
- Maximum horizon 45 days; requires r ≥ 0.90 and the publication rule above.
- Runs once a day (`forecast outlook --river parana --once-a-day`, ≈ 1 min).

**Result as of 2026-12-24: all 6 stations are withheld** (table above). Ciudad del Este, Encarnación and Salto del Guairá already fail coverage at 7 days; at Ayolas, Itá Corá and Itá Pirú no lead time is both reliable and better than persistence. The website shows today's level, the trend, the neighbouring Argentine gauge and the reason. Encarnación is in the Yacyretá reservoir (nearly constant level, ≈ 10 m; the DMH series also has 46 days that differ by more than 0.5 m from Posadas) and Salto del Guairá in that of Itaipú.

## S34 — challengers with DMH stations upstream and the Paraná River

Two candidates were added: `ridge_up_dmh` (Ladário, Porto Murtinho and the two DMH stations immediately upstream, as
reconstructed series) and `ridge_up_pn` (Ladário, Porto Murtinho, Corrientes and Itá Ibaté: Paraná backwater). The
selection and coverage rules are unchanged; in addition, a challenger **replaces the chosen model only if its pinball
loss is ≥ 2 % lower on the same Nov–Jan origins in both `seleccion` (2010–2017) and `confirmacion` (2018+)** without
losing coverage. The previous models and their metrics are untouched.

Result (origin 2026-12-27): `ridge_up_pn` was chosen only where the table shows; `ridge_up_dmh` was not chosen at any
lead time (the DMH reconstruction adds little because before 2021 it comes from the same Brazilian proxies). Pilar stays
withheld. `confirmacion` MAE (m) / coverage, Nov–Jan:

| Station | Lead (d) | Before | After |
|---|---|---|---|
| Asunción | 7 | `ridge_glofas` 0.32 / 0.77 | `ridge_up_pn` 0.31 / 0.78 |
| Villeta | 7 | `ridge_glofas` 0.32 / 0.77 | `ridge_up_pn` 0.30 / 0.78 |
| Alberdi | 14 | `ridge_up` 0.63 / 0.74 | `ridge_up_pn` 0.64 / 0.73 |
| Alberdi | 21 | `clim_change` 1.02 / 0.70 | `ridge_up_pn` 0.89 / 0.74 |
| Pilar | 21 | `clim_change` 0.95 / 0.68 | `ridge_up_pn` 0.82 / 0.73 |
