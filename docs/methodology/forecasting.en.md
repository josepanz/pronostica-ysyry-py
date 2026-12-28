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
forecast at 1–14 days (1–7 until S34) is issued on each station's gauge scale. **It is not an official alert and does not indicate water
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
- Issues h = 1..14 (p10, p50, p90) from the **last observation**. Output `forecasts/{id}/latest.json` and, if published,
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

Evaluation generated 2026-12-28T15:23:59Z; `data_sha256` `c7c34acc811f…`.

| h | Chosen model (backtest only) | Backtest MASE | 2025 test MASE | Test coverage | Interval |
|---|---|---|---|---|---|
| 1 | Ridge on differences | 0.713 | 0.697 | 0.708 | not calibrated |
| 2 | Ridge on differences | 0.628 | 0.627 | 0.728 | not calibrated |
| 3 | Ridge on differences | 0.614 | 0.637 | 0.732 | not calibrated |
| 4 | Ridge with limited lags | 0.625 | 0.618 | 0.727 | not calibrated |
| 5 | Ridge with limited lags | 0.629 | 0.623 | 0.716 | not calibrated |
| 6 | Ridge with limited lags | 0.640 | 0.633 | 0.706 | not calibrated |
| 7 | Ridge with limited lags | 0.656 | 0.647 | 0.701 | not calibrated |
| 8 | Ridge with limited lags | 0.671 | 0.652 | 0.696 | not calibrated |
| 9 | Ridge with limited lags | 0.688 | 0.661 | 0.678 | not calibrated |
| 10 | Ridge on differences | 0.706 | 0.714 | 0.682 | not calibrated |
| 11 | Ridge with limited lags | 0.720 | 0.682 | 0.696 | not calibrated |
| 12 | Ridge on differences | 0.736 | 0.743 | 0.717 | not calibrated |
| 13 | Ridge on differences | 0.748 | 0.758 | 0.712 | not calibrated |
| 14 | Ridge on differences | 0.756 | 0.768 | 0.714 | not calibrated |

Status as of 2026-12-27 (origin): **published**. Reasons: —


#### Vallemi (`dmh-2000086088`, lags ≤ 14 d)

Evaluation generated 2026-12-28T15:23:59Z; `data_sha256` `c3cf811639ec…`.

| h | Chosen model (backtest only) | Backtest MASE | 2025 test MASE | Test coverage | Interval |
|---|---|---|---|---|---|
| 1 | Ridge on differences | 0.783 | 0.623 | 0.766 | calibrated |
| 2 | Ridge on differences | 0.745 | 0.620 | 0.749 | not calibrated |
| 3 | Ridge on differences | 0.765 | 0.648 | 0.721 | not calibrated |
| 4 | Ridge on differences | 0.795 | 0.685 | 0.701 | not calibrated |
| 5 | Ridge with limited lags | 0.816 | 0.686 | 0.717 | not calibrated |
| 6 | Ridge with limited lags | 0.830 | 0.712 | 0.674 | not calibrated |
| 7 | Ridge with limited lags | 0.843 | 0.731 | 0.642 | not calibrated |
| 8 | Ridge on differences | 0.851 | 0.816 | 0.672 | not calibrated |
| 9 | Ridge on differences | 0.858 | 0.832 | 0.669 | not calibrated |
| 10 | Ridge with limited lags | 0.863 | 0.758 | 0.625 | not calibrated |
| 11 | Ridge with limited lags | 0.869 | 0.762 | 0.621 | not calibrated |
| 12 | Ridge with limited lags | 0.878 | 0.762 | 0.635 | not calibrated |
| 13 | Ridge with limited lags | 0.888 | 0.762 | 0.628 | not calibrated |
| 14 | Ridge with limited lags | 0.898 | 0.767 | 0.627 | not calibrated |

Status as of 2026-12-27 (origin): **withheld**. Reasons: Current level outside the training range (max. trained 5.66 m; level at the origin 7.50 m).; No horizon passes the skill and calibration safeguards.


#### Concepción (`dmh-2000086134`, lags ≤ 14 d)

Evaluation generated 2026-12-28T15:23:59Z; `data_sha256` `ca748f1ee095…`.

| h | Chosen model (backtest only) | Backtest MASE | 2025 test MASE | Test coverage | Interval |
|---|---|---|---|---|---|
| 1 | Ridge on differences | 0.697 | 0.588 | 0.739 | not calibrated |
| 2 | Ridge on differences | 0.687 | 0.617 | 0.689 | not calibrated |
| 3 | Ridge on differences | 0.732 | 0.665 | 0.693 | not calibrated |
| 4 | Ridge on differences | 0.781 | 0.716 | 0.673 | not calibrated |
| 5 | Ridge on differences | 0.831 | 0.763 | 0.669 | not calibrated |
| 6 | AR with limited lags | 0.865 | 0.712 | 0.632 | not calibrated |
| 7 | AR with limited lags | 0.888 | 0.724 | 0.620 | not calibrated |
| 8 | AR with limited lags | 0.899 | 0.725 | 0.625 | not calibrated |
| 9 | AR with limited lags | 0.913 | 0.731 | 0.629 | not calibrated |
| 10 | AR with limited lags | 0.916 | 0.742 | 0.623 | not calibrated |
| 11 | AR with limited lags | 0.920 | 0.750 | 0.613 | not calibrated |
| 12 | AR with limited lags | 0.923 | 0.762 | 0.584 | not calibrated |
| 13 | AR with limited lags | 0.927 | 0.774 | 0.562 | not calibrated |
| 14 | AR with limited lags | 0.929 | 0.783 | 0.533 | not calibrated |

Status as of 2026-12-27 (origin): **withheld**. Reasons: Current level outside the training range (max. trained 6.52 m; level at the origin 9.62 m).; No horizon passes the skill and calibration safeguards.


#### Rosario (`dmh-2000086183`, lags ≤ 12 d)

Evaluation generated 2026-12-28T15:23:59Z; `data_sha256` `be7c89617032…`.

| h | Chosen model (backtest only) | Backtest MASE | 2025 test MASE | Test coverage | Interval |
|---|---|---|---|---|---|
| 1 | Ridge on differences | 0.638 | 0.597 | 0.753 | calibrated |
| 2 | Ridge with limited lags | 0.641 | 0.587 | 0.747 | not calibrated |
| 3 | Ridge with limited lags | 0.669 | 0.616 | 0.729 | not calibrated |
| 4 | Ridge with limited lags | 0.707 | 0.647 | 0.726 | not calibrated |
| 5 | Ridge with limited lags | 0.744 | 0.668 | 0.708 | not calibrated |
| 6 | Ridge on differences | 0.778 | 0.721 | 0.680 | not calibrated |
| 7 | Ridge on differences | 0.797 | 0.740 | 0.670 | not calibrated |
| 8 | Ridge on differences | 0.813 | 0.758 | 0.667 | not calibrated |
| 9 | Ridge on differences | 0.828 | 0.775 | 0.663 | not calibrated |
| 10 | Ridge on differences | 0.842 | 0.795 | 0.654 | not calibrated |
| 11 | Ridge on differences | 0.850 | 0.821 | 0.638 | not calibrated |
| 12 | Ridge on differences | 0.861 | 0.844 | 0.626 | not calibrated |
| 13 | Ridge on differences | 0.867 | 0.865 | 0.605 | not calibrated |
| 14 | Ridge on differences | 0.875 | 0.882 | 0.613 | not calibrated |

Status as of 2026-12-27 (origin): **withheld**. Reasons: Current level outside the training range (max. trained 6.14 m; level at the origin 9.21 m).; No horizon passes the skill and calibration safeguards.


#### Villeta (`dmh-2000086211`, lags ≤ 14 d)

Evaluation generated 2026-12-28T15:23:59Z; `data_sha256` `21d823d11181…`.

| h | Chosen model (backtest only) | Backtest MASE | 2025 test MASE | Test coverage | Interval |
|---|---|---|---|---|---|
| 1 | AR with limited lags | 0.532 | 0.485 | 0.761 | calibrated |
| 2 | Ridge with limited lags | 0.546 | 0.513 | 0.755 | calibrated |
| 3 | Ridge with limited lags | 0.583 | 0.546 | 0.727 | not calibrated |
| 4 | Ridge with limited lags | 0.615 | 0.570 | 0.729 | not calibrated |
| 5 | Ridge with limited lags | 0.643 | 0.590 | 0.717 | not calibrated |
| 6 | Ridge with limited lags | 0.666 | 0.607 | 0.727 | not calibrated |
| 7 | Ridge with limited lags | 0.685 | 0.619 | 0.715 | not calibrated |
| 8 | Ridge with limited lags | 0.711 | 0.636 | 0.689 | not calibrated |
| 9 | Ridge with limited lags | 0.730 | 0.652 | 0.683 | not calibrated |
| 10 | Ridge with limited lags | 0.745 | 0.671 | 0.701 | not calibrated |
| 11 | AR with limited lags | 0.757 | 0.703 | 0.692 | not calibrated |
| 12 | AR with limited lags | 0.763 | 0.724 | 0.683 | not calibrated |
| 13 | AR with limited lags | 0.769 | 0.742 | 0.670 | not calibrated |
| 14 | AR with limited lags | 0.778 | 0.757 | 0.661 | not calibrated |

Status as of 2026-12-27 (origin): **published**. Reasons: Horizon 1 d: no neighbour model beats the current one. Current level outside the training range (max. trained 5.64 m; level at the origin 9.09 m).; Horizon 2 d: no neighbour model beats the current one. Current level outside the training range (max. trained 5.64 m; level at the origin 9.09 m).; Horizon 3 d: no neighbour model beats the current one. Current level outside the training range (max. trained 5.64 m; level at the origin 9.09 m).


#### Asunción (`dmh-2000086218`, lags ≤ 14 d)

Evaluation generated 2026-12-28T15:23:59Z; `data_sha256` `de2e1d36eaeb…`.

| h | Chosen model (backtest only) | Backtest MASE | 2025 test MASE | Test coverage | Interval |
|---|---|---|---|---|---|
| 1 | Ridge on differences | 0.583 | 0.527 | 0.797 | calibrated |
| 2 | Ridge on differences | 0.600 | 0.564 | 0.788 | calibrated |
| 3 | Ridge on differences | 0.633 | 0.596 | 0.776 | calibrated |
| 4 | Ridge on differences | 0.669 | 0.619 | 0.751 | calibrated |
| 5 | Ridge on differences | 0.693 | 0.640 | 0.744 | not calibrated |
| 6 | Ridge on differences | 0.719 | 0.654 | 0.738 | not calibrated |
| 7 | Ridge on differences | 0.741 | 0.671 | 0.715 | not calibrated |
| 8 | Ridge on differences | 0.759 | 0.692 | 0.711 | not calibrated |
| 9 | Ridge on differences | 0.777 | 0.711 | 0.705 | not calibrated |
| 10 | Ridge on differences | 0.791 | 0.734 | 0.710 | not calibrated |
| 11 | Ridge on differences | 0.802 | 0.754 | 0.718 | not calibrated |
| 12 | Ridge on differences | 0.811 | 0.777 | 0.731 | not calibrated |
| 13 | Ridge on differences | 0.820 | 0.797 | 0.719 | not calibrated |
| 14 | Ridge on differences | 0.830 | 0.817 | 0.718 | not calibrated |

Status as of 2026-12-27 (origin): **published**. Reasons: Horizon 1 d: no neighbour model beats the current one. Current level outside the training range (max. trained 5.35 m; level at the origin 9.17 m).; Horizon 2 d: no neighbour model beats the current one. Current level outside the training range (max. trained 5.35 m; level at the origin 9.17 m).; Horizon 3 d: no neighbour model beats the current one. Current level outside the training range (max. trained 5.35 m; level at the origin 9.17 m).
<!-- END GENERATED: operational-models -->

### Limitations of the operational forecast

- The training data of the own-level model (2021–2025) contain no levels like the current ones at Asunción, Concepción,
  Rosario and Villeta: it **does not extrapolate** and safeguard (a) withholds it. This is not relaxed. Since S34, where a
  neighbour model with long history won in the tests and has seen such levels (Asunción and Villeta from 4 days), that one
  is published; Concepción and Rosario stay withheld. Errors measured in 2025 are from a low-water year: expect clearly
  larger errors during a flood (see the December 2026 check).
- Fuerte Olimpo is published because its current level is within the training range ± 10 %, but at the upper edge and
  with an uncalibrated band (coverage 0.70–0.73 against 0.80).
- Conformal intervals are no guarantee: they assume exchangeable residuals, and the test year is not entirely so
  (the band under-covers at almost every horizon: only Asunción h1–h4 and Villeta/Rosario h1–h2 fall within 0.80 ± 0.05).
- The own-level model uses no other variables; neighbouring stations come in as described in section S34.

## Up and down the river in the short forecast (S34)

Previously the 1–7 day forecast used only the station's own level. It now reaches **14 days** and, per station and lead
time, may use what happens at neighbouring gauges, **only where the tests show it helps**.

Command: `python -m pronostica_pipelines evaluate exog [--station ID]` → `evaluation-exog/{id}.json` (`exog-evaluation`
contract). It is manual (≈ 6–10 min per station), like `evaluate operational`; the daily cron only refits the adopted
models.

- **Candidates**: Ridge, Ridge on differences and HistGradientBoosting on differences, with these predictor groups: long
  history of the river itself; Ladário + Porto Murtinho (ANA); + GloFAS discharge; + Pilcomayo and Formosa; + Corrientes
  and Itá Ibaté (Paraná backwater); everything together; DMH stations upstream; DMH + ANA.
- **Physical lag**: for each source, the 0–30 day offset that maximises the correlation of 3-day changes, measured **only
  on data before the backtest** (before 2022-09).
- **History**: long groups train from 1975 (including the 1979, 1983 and 1992 floods). Before 2021 the DMH level is a
  **reconstruction** (not measured): Asunción uses the project's reconstructed series; the others a regression on the long
  proxy fitted only on data before the backtest. Metrics are always measured against DMH readings.
- **No peeking**: ANA and GloFAS enter with a 1-day delay; gaps ≤ 3 days are filled with the previous reading; evaluation
  is the same monthly walk-forward (trees: retrained quarterly).
- **Adoption rule**: chosen by backtest MAE and published only if it beats the current model by **≥ 2 %** in the backtest
  **and** in the 2025 test, beats persistence (MASE < 0.95), does not move coverage further from 0.80 than the current
  model and can forecast ≥ 75 % of the same days. The 2025 test therefore acts as a filter: its figures are somewhat
  optimistic.
- **If a reading is missing**: the next candidate that also passed is used; otherwise the own-level model. Every published
  value stores `model_id` and `inputs`. A candidate is also skipped if today's level (or a source's) is outside what was
  seen up to 2025 ± 10 % of the range.

### Before and after (generated from `evaluation-exog/*.json`)

<!-- BEGIN GENERATED: exog-results -->
#### Fuerte Olimpo (`dmh-2000086010`)

Test 2025, same days for both. «Before» = current model (own level only; persistence where there is none). «After» = model adopted for that lead time, or the best candidate by backtest marked «not adopted».

| h | MAE before (m) | MASE before | Coverage before | Candidate | MAE after (m) | MASE after | Coverage after | Adopted |
|---|---|---|---|---|---|---|---|---|
| 1 | 0.019 | 0.70 | 0.71 | `ridge+propio` | 0.019 | 0.69 | 0.75 | not adopted |
| 3 | 0.049 | 0.64 | 0.73 | `ridge+propio` | 0.047 | 0.61 | 0.74 | not adopted |
| 7 | 0.108 | 0.65 | 0.70 | `ridge+propio` | 0.105 | 0.63 | 0.72 | yes |
| 14 | 0.246 | 0.77 | 0.71 | `ridge_diff+ana` | 0.232 | 0.72 | 0.74 | yes |

Test 2025 MAE (m) of the best model of each predictor group (chosen by backtest), against the current model:

| Group | h1 | h3 | h7 | h14 |
|---|---|---|---|---|
| propio | 0.019 | 0.047 | 0.105 | 0.213 |
| ana | 0.022 | 0.050 | 0.126 | 0.188 |
| ana_gf | 0.021 | 0.050 | 0.118 | 0.195 |
| abajo | 0.018 | 0.040 | 0.110 | 0.153 |
| parana | 0.022 | 0.050 | 0.120 | 0.194 |
| todo | 0.019 | 0.041 | 0.108 | 0.156 |
| current model | 0.019 | 0.049 | 0.108 | 0.246 |

Travel time found by cross-correlation (data before 2022-09 only):

Ladário (Brasil): 14 d (r = 0.99); Porto Murtinho (Brasil): 12 d (r = 0.45); caudal modelado GloFAS: 11 d (r = 0.13); Puerto Pilcomayo (Argentina): 9 d (r = 0.19); Formosa (Argentina): 30 d (r = 0.21); Corrientes (río Paraná): 6 d (r = 0.00); Itá Ibaté (río Paraná): 7 d (r = -0.01).

Check on the current flood (December 2026, informative only, few cases): h7: MAE 0.75 m (persistence 0.52 m, n = 15); h14: MAE 0.87 m (persistence 0.93 m, n = 4).

#### Vallemi (`dmh-2000086088`)

Test 2025, same days for both. «Before» = current model (own level only; persistence where there is none). «After» = model adopted for that lead time, or the best candidate by backtest marked «not adopted».

| h | MAE before (m) | MASE before | Coverage before | Candidate | MAE after (m) | MASE after | Coverage after | Adopted |
|---|---|---|---|---|---|---|---|---|
| 1 | 0.017 | 0.62 | 0.77 | `hgb_diff+propio` | 0.017 | 0.60 | 0.75 | yes |
| 3 | 0.052 | 0.65 | 0.72 | `hgb_diff+propio` | 0.048 | 0.61 | 0.74 | yes |
| 7 | 0.129 | 0.72 | 0.65 | `ridge+dmh_ana` | 0.122 | 0.69 | 0.71 | yes |
| 14 | 0.240 | 0.75 | 0.64 | `ridge+dmh_ana` | 0.234 | 0.73 | 0.68 | yes |

Test 2025 MAE (m) of the best model of each predictor group (chosen by backtest), against the current model:

| Group | h1 | h3 | h7 | h14 |
|---|---|---|---|---|
| propio | 0.017 | 0.048 | 0.118 | 0.219 |
| ana | 0.023 | 0.064 | 0.164 | 0.260 |
| ana_gf | 0.021 | 0.063 | 0.161 | 0.257 |
| abajo | 0.022 | 0.057 | 0.137 | 0.233 |
| parana | 0.021 | 0.063 | 0.161 | 0.249 |
| todo | 0.022 | 0.058 | 0.140 | 0.221 |
| dmh | 0.016 | 0.048 | 0.129 | 0.261 |
| dmh_ana | 0.016 | 0.048 | 0.122 | 0.234 |
| current model | 0.017 | 0.052 | 0.129 | 0.240 |

Travel time found by cross-correlation (data before 2022-09 only):

Ladário (Brasil): 30 d (r = 0.44); Porto Murtinho (Brasil): 29 d (r = 0.97); caudal modelado GloFAS: 30 d (r = 0.28); Puerto Pilcomayo (Argentina): 24 d (r = 0.42); Formosa (Argentina): 23 d (r = 0.28); Corrientes (río Paraná): 25 d (r = 0.09); Itá Ibaté (río Paraná): 29 d (r = 0.06); Fuerte Olimpo: 0 d (r = 0.53).

Check on the current flood (December 2026, informative only, few cases): h1: MAE 0.05 m (persistence 0.05 m, n = 7); h3: MAE 0.10 m (persistence 0.10 m, n = 5).

#### Concepción (`dmh-2000086134`)

Test 2025, same days for both. «Before» = current model (own level only; persistence where there is none). «After» = model adopted for that lead time, or the best candidate by backtest marked «not adopted».

| h | MAE before (m) | MASE before | Coverage before | Candidate | MAE after (m) | MASE after | Coverage after | Adopted |
|---|---|---|---|---|---|---|---|---|
| 1 | 0.021 | 0.59 | 0.74 | `ridge+propio` | 0.020 | 0.57 | 0.74 | yes |
| 3 | 0.067 | 0.65 | 0.69 | `hgb_diff+dmh` | 0.049 | 0.48 | 0.73 | yes |
| 7 | 0.157 | 0.72 | 0.61 | `hgb_diff+dmh` | 0.128 | 0.59 | 0.74 | yes |
| 14 | 0.295 | 0.77 | 0.54 | `ridge+dmh_ana` | 0.271 | 0.71 | 0.63 | yes |

Test 2025 MAE (m) of the best model of each predictor group (chosen by backtest), against the current model:

| Group | h1 | h3 | h7 | h14 |
|---|---|---|---|---|
| propio | 0.020 | 0.062 | 0.160 | 0.329 |
| ana | 0.023 | 0.072 | 0.185 | 0.328 |
| ana_gf | 0.022 | 0.070 | 0.179 | 0.329 |
| abajo | 0.023 | 0.068 | 0.154 | 0.255 |
| parana | 0.022 | 0.070 | 0.168 | 0.328 |
| todo | 0.023 | 0.073 | 0.176 | 0.262 |
| dmh | 0.017 | 0.049 | 0.128 | 0.266 |
| dmh_ana | 0.017 | 0.046 | 0.117 | 0.271 |
| current model | 0.021 | 0.067 | 0.157 | 0.295 |

Travel time found by cross-correlation (data before 2022-09 only):

Ladário (Brasil): 19 d (r = 0.43); Porto Murtinho (Brasil): 17 d (r = 0.93); caudal modelado GloFAS: 18 d (r = 0.26); Puerto Pilcomayo (Argentina): 12 d (r = 0.40); Formosa (Argentina): 11 d (r = 0.23); Corrientes (río Paraná): 12 d (r = 0.08); Itá Ibaté (río Paraná): 17 d (r = 0.05); Fuerte Olimpo: 0 d (r = 0.50); Vallemi: 2 d (r = 0.63).

Check on the current flood (December 2026, informative only, few cases): h1: MAE 0.08 m (persistence 0.15 m, n = 19).

#### Rosario (`dmh-2000086183`)

Test 2025, same days for both. «Before» = current model (own level only; persistence where there is none). «After» = model adopted for that lead time, or the best candidate by backtest marked «not adopted».

| h | MAE before (m) | MASE before | Coverage before | Candidate | MAE after (m) | MASE after | Coverage after | Adopted |
|---|---|---|---|---|---|---|---|---|
| 1 | 0.024 | 0.59 | 0.75 | `ridge_diff+dmh` | 0.021 | 0.51 | 0.80 | yes |
| 3 | 0.070 | 0.60 | 0.73 | `ridge_diff+dmh` | 0.054 | 0.47 | 0.80 | yes |
| 7 | 0.188 | 0.74 | 0.67 | `ridge+ana_gf` | 0.150 | 0.59 | 0.74 | yes |
| 14 | 0.404 | 0.88 | 0.61 | `ridge+ana_gf` | 0.316 | 0.69 | 0.72 | yes |

Test 2025 MAE (m) of the best model of each predictor group (chosen by backtest), against the current model:

| Group | h1 | h3 | h7 | h14 |
|---|---|---|---|---|
| propio | 0.026 | 0.074 | 0.186 | 0.396 |
| ana | 0.024 | 0.065 | 0.154 | 0.323 |
| ana_gf | 0.024 | 0.063 | 0.150 | 0.316 |
| abajo | 0.026 | 0.073 | 0.164 | 0.328 |
| parana | 0.025 | 0.065 | 0.155 | 0.322 |
| todo | 0.027 | 0.071 | 0.169 | 0.332 |
| dmh | 0.021 | 0.054 | 0.140 | 0.302 |
| dmh_ana | 0.021 | 0.055 | 0.137 | 0.302 |
| current model | 0.024 | 0.070 | 0.188 | 0.404 |

Travel time found by cross-correlation (data before 2022-09 only):

Ladário (Brasil): 3 d (r = 0.19); Porto Murtinho (Brasil): 3 d (r = 0.44); caudal modelado GloFAS: 4 d (r = 0.20); Puerto Pilcomayo (Argentina): 0 d (r = 0.78); Formosa (Argentina): 0 d (r = 0.54); Corrientes (río Paraná): 0 d (r = 0.20); Itá Ibaté (río Paraná): 4 d (r = 0.11); Fuerte Olimpo: 3 d (r = 0.42); Vallemi: 4 d (r = 0.49); Concepción: 1 d (r = 0.79).

Check on the current flood (December 2026, informative only, few cases): h7: MAE 0.82 m (persistence 1.03 m, n = 4); h14: MAE 1.71 m (persistence 2.42 m, n = 4).

#### Villeta (`dmh-2000086211`)

Test 2025, same days for both. «Before» = current model (own level only; persistence where there is none). «After» = model adopted for that lead time, or the best candidate by backtest marked «not adopted».

| h | MAE before (m) | MASE before | Coverage before | Candidate | MAE after (m) | MASE after | Coverage after | Adopted |
|---|---|---|---|---|---|---|---|---|
| 1 | 0.020 | 0.47 | 0.77 | `ridge_diff+dmh` | 0.016 | 0.38 | 0.81 | yes |
| 3 | 0.066 | 0.54 | 0.73 | `ridge_diff+dmh` | 0.050 | 0.41 | 0.79 | yes |
| 7 | 0.164 | 0.62 | 0.71 | `ridge+ana_gf` | 0.143 | 0.54 | 0.76 | yes |
| 14 | 0.360 | 0.76 | 0.66 | `ridge+parana` | 0.312 | 0.66 | 0.76 | yes |

Test 2025 MAE (m) of the best model of each predictor group (chosen by backtest), against the current model:

| Group | h1 | h3 | h7 | h14 |
|---|---|---|---|---|
| propio | 0.023 | 0.067 | 0.162 | 0.356 |
| ana | 0.021 | 0.062 | 0.145 | 0.316 |
| ana_gf | 0.021 | 0.060 | 0.143 | 0.308 |
| abajo | 0.024 | 0.067 | 0.149 | 0.311 |
| parana | 0.021 | 0.060 | 0.144 | 0.312 |
| todo | 0.024 | 0.066 | 0.152 | 0.310 |
| dmh | 0.016 | 0.050 | 0.135 | 0.324 |
| dmh_ana | 0.017 | 0.051 | 0.133 | 0.310 |
| current model | 0.020 | 0.066 | 0.173 | 0.372 |

Travel time found by cross-correlation (data before 2022-09 only):

Ladário (Brasil): 4 d (r = 0.19); Porto Murtinho (Brasil): 4 d (r = 0.45); caudal modelado GloFAS: 5 d (r = 0.23); Puerto Pilcomayo (Argentina): 0 d (r = 0.90); Formosa (Argentina): 0 d (r = 0.66); Corrientes (río Paraná): 0 d (r = 0.21); Itá Ibaté (río Paraná): 5 d (r = 0.11); Fuerte Olimpo: 4 d (r = 0.44); Vallemi: 6 d (r = 0.49); Concepción: 3 d (r = 0.68); Rosario: 2 d (r = 0.86); Asunción: 0 d (r = 0.98).

Check on the current flood (December 2026, informative only, few cases): h7: MAE 0.57 m (persistence 1.35 m, n = 7); h14: MAE 1.69 m (persistence 2.58 m, n = 5).

#### Asunción (`dmh-2000086218`)

Test 2025, same days for both. «Before» = current model (own level only; persistence where there is none). «After» = model adopted for that lead time, or the best candidate by backtest marked «not adopted».

| h | MAE before (m) | MASE before | Coverage before | Candidate | MAE after (m) | MASE after | Coverage after | Adopted |
|---|---|---|---|---|---|---|---|---|
| 1 | 0.023 | 0.52 | 0.80 | `ridge_diff+dmh` | 0.019 | 0.44 | 0.80 | yes |
| 3 | 0.072 | 0.59 | 0.79 | `ridge_diff+dmh` | 0.057 | 0.47 | 0.79 | yes |
| 7 | 0.177 | 0.67 | 0.71 | `ridge+ana_gf` | 0.149 | 0.56 | 0.77 | yes |
| 14 | 0.386 | 0.82 | 0.72 | `ridge+ana_gf` | 0.318 | 0.67 | 0.78 | yes |

Test 2025 MAE (m) of the best model of each predictor group (chosen by backtest), against the current model:

| Group | h1 | h3 | h7 | h14 |
|---|---|---|---|---|
| propio | 0.025 | 0.071 | 0.166 | 0.359 |
| ana | 0.024 | 0.065 | 0.148 | 0.323 |
| ana_gf | 0.024 | 0.064 | 0.149 | 0.318 |
| abajo | 0.027 | 0.073 | 0.171 | 0.312 |
| parana | 0.024 | 0.067 | 0.155 | 0.324 |
| todo | 0.026 | 0.070 | 0.158 | 0.322 |
| dmh | 0.019 | 0.057 | 0.144 | 0.323 |
| dmh_ana | 0.019 | 0.058 | 0.143 | 0.319 |
| current model | 0.023 | 0.072 | 0.189 | 0.411 |

Travel time found by cross-correlation (data before 2022-09 only):

Ladário (Brasil): 4 d (r = 0.19); Porto Murtinho (Brasil): 4 d (r = 0.45); caudal modelado GloFAS: 5 d (r = 0.23); Puerto Pilcomayo (Argentina): 0 d (r = 0.90); Formosa (Argentina): 0 d (r = 0.65); Corrientes (río Paraná): 0 d (r = 0.21); Itá Ibaté (río Paraná): 5 d (r = 0.11); Fuerte Olimpo: 4 d (r = 0.45); Vallemi: 6 d (r = 0.49); Concepción: 3 d (r = 0.71); Rosario: 1 d (r = 0.88).

Check on the current flood (December 2026, informative only, few cases): h7: MAE 0.62 m (persistence 1.55 m, n = 6); h14: MAE 1.81 m (persistence 2.87 m, n = 4).
<!-- END GENERATED: exog-results -->

### What did not get in

- **Bahía Negra, Alberdi, Pilar, Isla Margarita**: the DMH series has no 2025 readings, so there is no test to measure
  them either as forecast targets or as predictors (nor Pilar/Alberdi as backwater).
- **Paraná backwater**: tried with Corrientes and Itá Ibaté; see the `parana` row in each table (it helps over Brazil
  alone at some lead times, rarely more than GloFAS).
- **Rain**: tried with daily CHIRPS over the Concepción–Asunción contributing basin (bbox −59.0 −25.4 −55.5 −22.5; 2021+, with a 6-day delay), added to DMH + ANA. It does not improve consistently: at Asunción the test MAE goes from 0.0195 to 0.0195 (1 d), 0.0575 to 0.0568 (3 d), 0.143 to 0.142 (7 d) and 0.319 to 0.327 (14 d), and the backtest gets worse at long lead times. It is not published and no daily download is added. Observed EMAS do not have enough history to train on.
- **DMH automatic stations** (Jejuí, Aguaray, Ypané, Tebicuary, Ypacaraí): not enough history. They join `evaluate exog`
  (`automaticas` group) by themselves once they accumulate `eval_min_days` readings (365, in
  `pipelines/config/auto_stations.yml`); to be published they also need data in the test period, which will have to be
  moved forward then.
- **Mind the current flood**: recent history (2021–2025) was low water. The December 2026 check has very few cases; at
  Fuerte Olimpo the adopted model has been erring more than persistence during this flood.
