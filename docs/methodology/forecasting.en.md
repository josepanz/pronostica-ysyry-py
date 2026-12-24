# Water level forecasting: baselines (slice 0.5)

**Idioma / Language:** [Español](forecasting.md) · [English](forecasting.en.md)

> This document covers the **retrospective evaluation of baselines** (0.5-a, S7) and, at the end, the **experimental
> operational forecast** with safeguards (S10, see ["Experimental operational forecast (S10)"](#experimental-operational-forecast-s10)).
> The baseline evaluation on its own issues no forecasts: the recent series has a gap (2026-01 to 2026-12-05).
> Informative estimate; it is not an official alert and does not replace instructions from the authorities.

## What is evaluated

Daily river level (m) at the DMH conventional stations with ≥ 3 continuous years of daily series and an almost complete
2025 (≥ 330 days). Each station is evaluated **separately**, never pooled. Stations evaluated: Fuerte Olimpo (`dmh-2000086010`), Concepción (`dmh-2000086134`), Rosario (`dmh-2000086183`), Villeta (`dmh-2000086211`), Asunción (`dmh-2000086218`).
Main target: Asunción (`dmh-2000086218`).

Command: `python -m pronostica_pipelines evaluate baselines [--station ID]` → `data/published/v1/evaluation/{station_id}.json`
(contract `contracts/evaluation.schema.json`).

## Models (no neural networks)

| id | Description | Candidate hyperparameters (chosen per fold on validation) |
|---|---|---|
| `persistence` | `ŷ(t+h) = y(t)` | — |
| `persistence_trend` | `y(t)` + OLS slope of the last k days × h | k ∈ {3, 5, 7, 14} |
| `moving_average` | mean of the last w days | w ∈ {2, 3, 5, 7, 14} |
| `ridge_lags` | Ridge on `y(t)` and differences `y(t)−y(t−l)`, one model per horizon, target = increment; `StandardScaler` fitted on train only | lag sets ⊂ {1,2,3,7,14,21,28} (4 sets), α ∈ {0.1; 1; 10; 100} |
| `ar` | AR(p) by OLS on levels with intercept, recursive forecast | p ∈ {1, 2, 3, 5, 7} |
| `hist_gradient_boosting` | HistGradientBoosting with lags {1,2,3,7,14,21,28} + cyclic day of year (sin/cos), one model per horizon, target = increment | fixed: 150 iterations, learning rate 0.05, depth 3, min. leaf 20, L2 = 1 |

## Protocol

- **Horizons** 1..7 days.
- **Rolling-origin with monthly retraining**: on the first day of each month everything is refitted with an expanding train
  set (only rows whose *target* falls before that day) and evaluated from **every daily origin** in that month
  (≈30 pairs per horizon and month). This is one reading of "monthly origins": retraining is monthly, evaluation is
  daily so as not to end up with a tiny n.
- **Hyperparameters and scalers only inside the fold's train set**: the last 180 days of the train set are the validation
  block; models are fitted on what precedes it, the candidate with the lowest mean MAE (over the 7 horizons) on that
  block is chosen, and it is refitted on the whole train set.
- **Untouchable final test**: all of 2025, reported separately. It is evaluated with the same fold-by-fold procedure
  (nothing is chosen by looking at 2025). The development backtest runs from 2022-09-01 to 2024-12-31 and uses no 2025 truths.
- **Same rows for all models**: an origin is valid if `y(t−l)` exists for `l = 0..28`; an origin–horizon pair is used if
  the real `y(t+h)` exists.
- **Gaps**: nothing is interpolated. Origins/pairs with gaps are skipped and counted (`skipped_origins`).
- **Metrics** per horizon and model: MAE, RMSE, bias (`forecast − observed`, m), MASE = model MAE ÷ persistence MAE on
  the same rows, n. No MAPE.
- **Flood / normal**: flood if the level *at the origin* ≥ P90 of the observations in the fold's train set (the origin
  level is used, not the target level, to avoid conditioning on the outcome).
- **Intervals**: empirical p10/p90 quantiles of the residuals per horizon, measured out of sample on the validation
  block of the fold's train set; coverage measured on test (nominal 0.80).
- **Reproducibility**: seed 20261220, python 3.13.3, numpy 2.5.5, scikit-learn 1.10.0, `data_sha256` of the series JSON in every output.
- **Conclusion**: `conclusion_text` is generated with fixed rules (`forecast/conclusion.py`; MASE < 0.95 improves, > 1.05
  worsens) and is never written by hand.

## Asunción results on the 2025 test (copied from `evaluation/dmh-2000086218.json`)

Generated: 2026-12-20T18:47:43Z; `code_version` 0.1.0; data sha256 `bc53fa1f2b1d461ad06b99e629e5424dd8c5dfaeb1610631a0ce65102547129b`.

### Best model per horizon versus persistence

| h | Best model (MAE) | MAE (m) | Persistence MAE (m) | MASE | p10–p90 coverage | n |
|---|---|---|---|---|---|---|
| 1 | AR | 0.023 | 0.044 | 0.53 | 0.78 | 364 |
| 2 | Ridge with lags | 0.047 | 0.084 | 0.56 | 0.77 | 363 |
| 3 | Ridge with lags | 0.071 | 0.121 | 0.58 | 0.74 | 362 |
| 4 | Ridge with lags | 0.097 | 0.158 | 0.61 | 0.72 | 361 |
| 5 | Ridge with lags | 0.122 | 0.194 | 0.63 | 0.70 | 360 |
| 6 | Ridge with lags | 0.148 | 0.230 | 0.64 | 0.69 | 359 |
| 7 | Ridge with lags | 0.174 | 0.265 | 0.66 | 0.69 | 358 |

### MAE (m), all models

| Model | 1 d | 2 d | 3 d | 4 d | 5 d | 6 d | 7 d |
|---|---|---|---|---|---|---|---|
| persistence | 0.044 | 0.084 | 0.121 | 0.158 | 0.194 | 0.230 | 0.265 |
| persistence with trend | 0.029 | 0.058 | 0.087 | 0.115 | 0.145 | 0.177 | 0.209 |
| moving average | 0.063 | 0.102 | 0.139 | 0.175 | 0.211 | 0.247 | 0.281 |
| Ridge with lags | 0.023 | 0.047 | 0.071 | 0.097 | 0.122 | 0.148 | 0.174 |
| AR | 0.023 | 0.047 | 0.073 | 0.100 | 0.127 | 0.153 | 0.182 |
| HistGradientBoosting | 0.024 | 0.048 | 0.074 | 0.100 | 0.128 | 0.154 | 0.178 |

### MASE versus persistence

| Model | 1 d | 2 d | 3 d | 4 d | 5 d | 6 d | 7 d |
|---|---|---|---|---|---|---|---|
| persistence | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| persistence with trend | 0.67 | 0.70 | 0.72 | 0.73 | 0.75 | 0.77 | 0.79 |
| moving average | 1.44 | 1.22 | 1.15 | 1.11 | 1.09 | 1.07 | 1.06 |
| Ridge with lags | 0.53 | 0.56 | 0.58 | 0.61 | 0.63 | 0.64 | 0.66 |
| AR | 0.53 | 0.57 | 0.60 | 0.63 | 0.65 | 0.67 | 0.69 |
| HistGradientBoosting | 0.55 | 0.57 | 0.61 | 0.63 | 0.66 | 0.67 | 0.67 |

### Bias (m)

| Model | 1 d | 2 d | 3 d | 4 d | 5 d | 6 d | 7 d |
|---|---|---|---|---|---|---|---|
| persistence | -0.0036 | -0.0075 | -0.0117 | -0.0161 | -0.0205 | -0.0248 | -0.0290 |
| persistence with trend | -0.0001 | -0.0008 | -0.0022 | -0.0042 | -0.0068 | -0.0093 | -0.0118 |
| moving average | -0.0054 | -0.0094 | -0.0136 | -0.0180 | -0.0223 | -0.0265 | -0.0305 |
| Ridge with lags | -0.0019 | -0.0051 | -0.0099 | -0.0158 | -0.0229 | -0.0310 | -0.0398 |
| AR | -0.0021 | -0.0060 | -0.0116 | -0.0187 | -0.0272 | -0.0367 | -0.0468 |
| HistGradientBoosting | -0.0018 | -0.0045 | -0.0104 | -0.0191 | -0.0326 | -0.0381 | -0.0393 |

### Coverage of the p10–p90 interval (nominal 0.80)

| Model | 1 d | 2 d | 3 d | 4 d | 5 d | 6 d | 7 d |
|---|---|---|---|---|---|---|---|
| persistence | 0.69 | 0.68 | 0.67 | 0.66 | 0.63 | 0.63 | 0.64 |
| persistence with trend | 0.76 | 0.72 | 0.74 | 0.76 | 0.75 | 0.78 | 0.78 |
| moving average | 0.66 | 0.65 | 0.65 | 0.63 | 0.62 | 0.63 | 0.63 |
| Ridge with lags | 0.78 | 0.77 | 0.74 | 0.72 | 0.70 | 0.69 | 0.69 |
| AR | 0.78 | 0.75 | 0.73 | 0.72 | 0.70 | 0.69 | 0.70 |
| HistGradientBoosting | 0.77 | 0.78 | 0.74 | 0.75 | 0.74 | 0.72 | 0.73 |

### Flood vs normal (best model for each horizon)

| h | Flood MAE (m) | flood n | Normal MAE (m) | normal n |
|---|---|---|---|---|
| 1 | 0.025 | 59 | 0.023 | 305 |
| 2 | 0.045 | 59 | 0.047 | 304 |
| 3 | 0.057 | 59 | 0.073 | 303 |
| 4 | 0.074 | 59 | 0.101 | 302 |
| 5 | 0.086 | 59 | 0.129 | 301 |
| 6 | 0.103 | 59 | 0.156 | 300 |
| 7 | 0.121 | 59 | 0.185 | 299 |

### Skipped

| Period | Reason | Unit | Count |
|---|---|---|---|
| backtest | gaps in the previous 28 days | origin | 0 |
| backtest | no real observation | origin_horizon | 0 |
| backtest | truth outside the period | origin_horizon | 28 |
| test | gaps in the previous 28 days | origin | 0 |
| test | no real observation | origin_horizon | 0 |
| test | truth outside the period | origin_horizon | 28 |

### Generated conclusion

The code generates this text in Spanish; below is its translation.

> Retrospective evaluation at Asunción over 2025, with no operational forecast. Each model is compared with persistence (MASE = model MAE ÷ persistence MAE; improves if < 0.950, worsens if > 1.050, equivalent in between). At 1 d the best model is AR (MAE 0.023 m, MASE 0.525): improves. At 2 d the best model is Ridge with lags (MAE 0.047 m, MASE 0.560): improves. At 3 d the best model is Ridge with lags (MAE 0.071 m, MASE 0.585): improves. At 4 d the best model is Ridge with lags (MAE 0.097 m, MASE 0.613): improves. At 5 d the best model is Ridge with lags (MAE 0.122 m, MASE 0.630): improves. At 6 d the best model is Ridge with lags (MAE 0.148 m, MASE 0.642): improves. At 7 d the best model is Ridge with lags (MAE 0.174 m, MASE 0.658): improves. It beats persistence at 1, 2, 3, 4, 5, 6, 7 d. The measured coverage of the p10–p90 interval (nominal 0.80) ranges between 0.617 and 0.783. In flood conditions (level ≥ train P90) there are 413 origin–horizon cases: read those metrics with caution.

### All stations evaluated (2025 test)

| Station | h=1 best (MASE) | h=3 best (MASE) | h=7 best (MASE) | Test skipped (input / truth) |
|---|---|---|---|---|
| Fuerte Olimpo (`dmh-2000086010`) | AR (0.68) | HistGradientBoosting (0.60) | HistGradientBoosting (0.58) | 41 / 28 |
| Concepción (`dmh-2000086134`) | HistGradientBoosting (0.54) | HistGradientBoosting (0.61) | HistGradientBoosting (0.69) | 0 / 0 |
| Rosario (`dmh-2000086183`) | Ridge with lags (0.58) | Ridge with lags (0.61) | Ridge with lags (0.70) | 0 / 0 |
| Villeta (`dmh-2000086211`) | Ridge with lags (0.49) | Ridge with lags (0.55) | Ridge with lags (0.63) | 0 / 0 |
| Asunción (`dmh-2000086218`) | AR (0.53) | Ridge with lags (0.58) | Ridge with lags (0.66) | 0 / 0 |

Ridge choices across the Asunción test folds (hyperparameters → number of folds): `{"{\"alpha\": 0.1, \"lags\": [1, 2, 3, 7, 14, 21, 28]}": 2, "{\"alpha\": 100.0, \"lags\": [1, 2, 3, 7, 14, 21, 28]}": 3, "{\"alpha\": 100.0, \"lags\": [1, 2, 3, 7]}": 3, "{\"alpha\": 100.0, \"lags\": [1, 2, 3]}": 4}`.

## Limitations

- It is a **retrospective evaluation**: there is no operational forecast and no guarantee of future performance.
- Only 5 years of series (2021–2025) with 1 test year: a single hydrological year, with no extreme events such as 1983;
  flood is defined as the train P90, not as a flooding event.
- With few floods, performance on that subset is uncertain (see n in the tables).
- The intervals under-cover (measured coverage < 0.80 in all models): do not use them as probabilities.
- Ridge often chooses α = 100 (edge of the grid): the grid could be extended.
- A single variable (the station's own level): no rainfall, no upstream stations, no discharge.
- The 2021–2025 data come from yearbooks with one documented correction in Asunción 2023 (`quality: estimated`, see
  `contracts/README.md`); it is not excluded from the evaluation.
- No bias correction or interval calibration is applied; the statistical significance of the differences is not assessed.

## Experimental operational forecast (S10)

Since there have been ≥ 15 continuous days of DMH daily accumulation (from 2026-12-06), an **experimental** level
forecast at 1–7 days is issued on each station's gauge scale. **It is not an official alert and does not indicate water
depth in any neighbourhood.** It is published only if it passes the safeguards; otherwise `status: withheld` is published
with the reasons and no figures.

### What changes compared with S7

1. **Lags limited to L** = continuous days available at the end of the series − 1, capped at 14
   (`operational_max_lag`; today L = 14 at Fuerte Olimpo, Concepción and Asunción, 10 at Villeta, 5 at Rosario). No
   model uses longer lags or windows (`build_capped_grids`). The value of L is recorded in `protocol.max_lag` of the evaluation.
2. **Difference variants** (`ridge_diff_capped`, `hgb_diff_capped`): target `y[t+h] − y[t]` and inputs only
   `y[t] − y[t−l]`, with no absolute level or seasonality. The `*_capped` variants keep the level as an input.
   A test pins down that the difference variants give the same increments even if the series is shifted by +7 m.
3. **Split conformal intervals** (`conformal_bounds`): signed residuals (truth − forecast) of each fold's validation
   block (180 d), per horizon, with finite-sample correction (rank `floor((n+1)·0,1)` below and `ceil((n+1)·0,9)` above).
   Coverage is measured on the 2025 test and the target is 0.80 ± 0.05.
4. **Same validation**: same monthly walk-forward, same untouchable 2025 test. Command:
   `python -m pronostica_pipelines evaluate operational [--station ID]` →
   `evaluation/{id}.operational.json` (same `evaluation` contract, with optional `protocol.max_lag` and `interval.method`).
   It takes ≈ 2 min per station (run by hand when the evaluation data change, not in the cron).

### Model selection

Per station **and horizon**, the model with the lowest **backtest** MAE (before 2025; persistence is included as a
candidate). The 2025 test is only read to *report* coverage (`select_models`; a test pins down that changing the test
metrics does not alter the choice). If the chosen model has a backtest MASE ≥ 0.95 at a horizon, that horizon is not published.

### Daily forecast

`python -m pronostica_pipelines forecast run [--station ID]` (step of the `ingest.yml` cron, after `ingest dmh` and
before `catalog`). For each station with an operational evaluation:

- Trains on the **continuous stretches of ≥ 365 days** of the series (today 2021–2025; a short recent stretch serves as
  input but not for training; once it reaches one year it is incorporated automatically). It chooses hyperparameters
  using the last 180 valid rows as validation and calibrates the interval with those residuals. ≈ 2 s per station: **no
  model artefacts are saved** (`data/models/` is not needed); it retrains on every run.
- Issues h = 1..7 (p10, p50, p90) from the **last observation**. Output `forecasts/{id}/latest.json` and, if published,
  `forecasts/{id}/{origin_date}.json` (historical). When the real values arrive, each run adds `verification`
  (p50 − observed, within p10–p90?) to the old files.
- Contract: `contracts/forecast.schema.json` (2020-12, `additionalProperties: false`).

### Safeguards (all mandatory; they are not relaxed)

| | Rule | Effect |
|---|---|---|
| a | Level at the origin outside the training [min, max] ± 10 % of the range | `withheld`: "Nivel actual fuera del rango de entrenamiento (máx. entrenado X m)" (current level outside the training range, max. trained X m) |
| b | Input window with gaps (L+1 consecutive days are needed) | `withheld` |
| c | Backtest MASE ≥ 0.95 at a horizon | that horizon is not published (if all of them, `withheld`) |
| d | Last observation more than 2 days old | `withheld` |
| — | Test coverage outside 0.80 ± 0.05 | published with the visible label "intervalo no calibrado" (interval not calibrated) |

### Results (generated from `evaluation/*.operational.json` and `forecasts/*/latest.json`)

Regenerate with `python pipelines/scripts/build_forecast_docs.py`.

<!-- BEGIN GENERATED: operational-models -->
#### Fuerte Olimpo (`dmh-2000086010`, lags ≤ 14 d)

Evaluation generated 2026-12-20T19:35:19Z; `data_sha256` `274d2d3f6061…`.

| h | Chosen model (backtest only) | Backtest MASE | 2025 test MASE | Test coverage | Interval |
|---|---|---|---|---|---|
| 1 | Ridge on differences | 0.713 | 0.697 | 0.708 | not calibrated |
| 2 | Ridge on differences | 0.628 | 0.627 | 0.728 | not calibrated |
| 3 | Ridge on differences | 0.614 | 0.637 | 0.732 | not calibrated |
| 4 | Ridge with limited lags | 0.625 | 0.618 | 0.727 | not calibrated |
| 5 | Ridge with limited lags | 0.629 | 0.623 | 0.716 | not calibrated |
| 6 | Ridge with limited lags | 0.640 | 0.633 | 0.706 | not calibrated |
| 7 | Ridge with limited lags | 0.656 | 0.647 | 0.701 | not calibrated |

Status as of 2026-12-23 (origin): **published**. Reasons: —


#### Concepción (`dmh-2000086134`, lags ≤ 14 d)

Evaluation generated 2026-12-20T19:35:20Z; `data_sha256` `abe80703982f…`.

| h | Chosen model (backtest only) | Backtest MASE | 2025 test MASE | Test coverage | Interval |
|---|---|---|---|---|---|
| 1 | Ridge on differences | 0.697 | 0.588 | 0.739 | not calibrated |
| 2 | Ridge on differences | 0.687 | 0.617 | 0.689 | not calibrated |
| 3 | Ridge on differences | 0.732 | 0.665 | 0.693 | not calibrated |
| 4 | Ridge on differences | 0.781 | 0.716 | 0.673 | not calibrated |
| 5 | Ridge on differences | 0.831 | 0.763 | 0.669 | not calibrated |
| 6 | AR with limited lags | 0.865 | 0.712 | 0.632 | not calibrated |
| 7 | AR with limited lags | 0.888 | 0.724 | 0.620 | not calibrated |

Status as of 2026-12-23 (origin): **withheld**. Reasons: Current level outside the training range (max. trained 6.52 m; level at the origin 9.65 m).


#### Rosario (`dmh-2000086183`, lags ≤ 5 d)

Evaluation generated 2026-12-20T19:35:13Z; `data_sha256` `022056aafe41…`.

| h | Chosen model (backtest only) | Backtest MASE | 2025 test MASE | Test coverage | Interval |
|---|---|---|---|---|---|
| 1 | Ridge on differences | 0.637 | 0.597 | 0.755 | calibrated |
| 2 | Ridge with limited lags | 0.641 | 0.587 | 0.749 | not calibrated |
| 3 | Ridge on differences | 0.669 | 0.635 | 0.721 | not calibrated |
| 4 | Ridge with limited lags | 0.708 | 0.647 | 0.720 | not calibrated |
| 5 | Ridge with limited lags | 0.745 | 0.670 | 0.708 | not calibrated |
| 6 | Ridge with limited lags | 0.780 | 0.688 | 0.682 | not calibrated |
| 7 | Ridge on differences | 0.799 | 0.743 | 0.662 | not calibrated |

Status as of 2026-12-23 (origin): **withheld**. Reasons: Current level outside the training range (max. trained 6.14 m; level at the origin 9.06 m).


#### Villeta (`dmh-2000086211`, lags ≤ 10 d)

Evaluation generated 2026-12-20T19:35:20Z; `data_sha256` `4371cdafc2a5…`.

| h | Chosen model (backtest only) | Backtest MASE | 2025 test MASE | Test coverage | Interval |
|---|---|---|---|---|---|
| 1 | AR with limited lags | 0.532 | 0.485 | 0.761 | calibrated |
| 2 | Ridge with limited lags | 0.548 | 0.512 | 0.758 | calibrated |
| 3 | Ridge on differences | 0.585 | 0.556 | 0.740 | not calibrated |
| 4 | Ridge on differences | 0.617 | 0.579 | 0.737 | not calibrated |
| 5 | Ridge with limited lags | 0.646 | 0.591 | 0.719 | not calibrated |
| 6 | Ridge with limited lags | 0.669 | 0.609 | 0.724 | not calibrated |
| 7 | Ridge with limited lags | 0.689 | 0.622 | 0.709 | not calibrated |

Status as of 2026-12-23 (origin): **withheld**. Reasons: Current level outside the training range (max. trained 5.64 m; level at the origin 8.67 m).


#### Asunción (`dmh-2000086218`, lags ≤ 14 d)

Evaluation generated 2026-12-20T19:33:53Z; `data_sha256` `bc53fa1f2b1d…`.

| h | Chosen model (backtest only) | Backtest MASE | 2025 test MASE | Test coverage | Interval |
|---|---|---|---|---|---|
| 1 | Ridge on differences | 0.583 | 0.527 | 0.797 | calibrated |
| 2 | Ridge on differences | 0.600 | 0.564 | 0.788 | calibrated |
| 3 | Ridge on differences | 0.633 | 0.596 | 0.776 | calibrated |
| 4 | Ridge on differences | 0.669 | 0.619 | 0.751 | calibrated |
| 5 | Ridge on differences | 0.693 | 0.640 | 0.744 | not calibrated |
| 6 | Ridge on differences | 0.719 | 0.654 | 0.738 | not calibrated |
| 7 | Ridge on differences | 0.741 | 0.671 | 0.715 | not calibrated |

Status as of 2026-12-23 (origin): **withheld**. Reasons: Current level outside the training range (max. trained 5.35 m; level at the origin 8.82 m).
<!-- END GENERATED: operational-models -->

### Limitations of the operational forecast

- The training data (2021–2025) contain no levels like the current ones at Asunción, Concepción, Rosario and Villeta: the
  model **does not extrapolate**, which is why safeguard (a) withholds those stations. This is the correct behaviour and it is not relaxed.
- Fuerte Olimpo is published because its current level is within the training range ± 10 %, but at the upper edge and
  with an uncalibrated band (coverage 0.70–0.73 against 0.80).
- Conformal intervals are no guarantee: they assume exchangeable residuals, and the test year is not entirely so
  (the band under-covers at almost every horizon: only Asunción h1–h4 and Villeta/Rosario h1–h2 fall within 0.80 ± 0.05).
- A single variable (the station's own level): no rainfall and no upstream stations.
