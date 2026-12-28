# Temporal validation of the baselines

**Idioma / Language:** [Español](validation.md) · [English](validation.en.md)

Summary of the validation scheme of `evaluate baselines` (details of models and results in
[`forecasting.en.md`](forecasting.en.md)).

## Scheme

```
time ─────────────────────────────────────────────────────────────►
 expanding train (target < start of month M)            │ month M │
 ├── fit (to choose) ──────┤── 180 d validation ───┤     │ daily origin → y(t+1..7)
                            └ choose candidate and measure p10/p90 residuals
 refit with the whole train ─────────────────────►       evaluation of month M
```

- Monthly folds from 2022-09-01 (first month with ≥ 600 observed days
  before it) to 2024-12 (**backtest**) and 2025-01..2025-12 (**test**, reported separately).
- No training row uses a target later than the start of month M; validation is later than the fit.
- The backtests do not use 2025 truths; the test set is not used to choose hyperparameters, thresholds or intervals.
- Data after 2025-12-31 are discarded (2026 gap).

## Automatic checks (`pipelines/tests/test_forecast.py`)

| Check | What it verifies |
|---|---|
| `test_filas_de_train_cronologicas` | fit targets < start of validation; validation later; everything < start of the fold |
| `test_scaler_solo_con_train` | the mean of the `StandardScaler` is that of the training rows, not of the whole series |
| `test_sin_fuga_del_futuro` | altering data after what is visible does not change any prediction (persistence, Ridge, AR, HGB) |
| `test_metricas_contra_valores_a_mano` | MAE, RMSE, bias, MASE and coverage against manual calculation |
| `test_conteo_de_huecos` | gaps counted by reason; no pair uses the missing day; same rows for all models |
| `test_hgb_determinista`, `test_evaluacion_completa_determinista_y_valida` | same seed ⇒ same output; the output validates against the schema |

## Validation result at Asunción

Backtest (2022-09 to 2024-12), best model per horizon against persistence:

| h | Best model (MAE) | MAE (m) | Persistence MAE (m) | MASE | p10–p90 coverage | n |
|---|---|---|---|---|---|---|
| 1 | AR | 0.026 | 0.044 | 0.58 | 0.77 | 852 |
| 2 | Ridge with lags | 0.052 | 0.085 | 0.61 | 0.73 | 851 |
| 3 | Ridge with lags | 0.080 | 0.123 | 0.65 | 0.73 | 850 |
| 4 | AR | 0.109 | 0.159 | 0.69 | 0.71 | 849 |
| 5 | AR | 0.138 | 0.194 | 0.71 | 0.70 | 848 |
| 6 | AR | 0.168 | 0.228 | 0.74 | 0.68 | 847 |
| 7 | AR | 0.199 | 0.261 | 0.76 | 0.67 | 846 |

Test (2025): see [`forecasting.en.md`](forecasting.en.md). Omitted due to gaps at Asunción: none due to input or
truth gaps (the series is continuous); only the pairs whose truth falls outside the evaluated period (end of each period).

## Limitations of the validation

- A single test year; the folds share the same station and consecutive years (strong autocorrelation): the
  confidence intervals of the differences between models were not calculated.
- The choice of hyperparameters uses 180 days of validation: it may not cover a full season of the year.
- Interval coverage is measured only on test and turned out lower than nominal.

## Operational variant (S10): limited lags and conformal

Same scheme (monthly folds, 180 d validation, untouchable 2025 test), with three differences: lags ≤ L, variants in
differences and split conformal intervals with finite-sample correction (details in
[`forecasting.en.md`](forecasting.en.md#experimental-operational-forecast-s10)).

<!-- BEGIN GENERATED: operational-coverage -->
Coverage measured on **test 2025** of the p10–p90 band (nominal 0.80) of the model chosen by backtest; `*` = outside 0.80 ± 0.05 (published as «intervalo no calibrado», "uncalibrated interval").

| Station | L | h1 | h2 | h3 | h4 | h5 | h6 | h7 | h8 | h9 | h10 | h11 | h12 | h13 | h14 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Fuerte Olimpo | 14 | 0.71* | 0.73* | 0.73* | 0.73* | 0.72* | 0.71* | 0.70* | 0.70* | 0.68* | 0.68* | 0.70* | 0.72* | 0.71* | 0.71* |
| Vallemi | 14 | 0.77 | 0.75* | 0.72* | 0.70* | 0.72* | 0.67* | 0.64* | 0.67* | 0.67* | 0.63* | 0.62* | 0.63* | 0.63* | 0.63* |
| Concepción | 14 | 0.74* | 0.69* | 0.69* | 0.67* | 0.67* | 0.63* | 0.62* | 0.62* | 0.63* | 0.62* | 0.61* | 0.58* | 0.56* | 0.53* |
| Rosario | 12 | 0.75 | 0.75* | 0.73* | 0.73* | 0.71* | 0.68* | 0.67* | 0.67* | 0.66* | 0.65* | 0.64* | 0.63* | 0.61* | 0.61* |
| Villeta | 14 | 0.76 | 0.75 | 0.73* | 0.73* | 0.72* | 0.73* | 0.72* | 0.69* | 0.68* | 0.70* | 0.69* | 0.68* | 0.67* | 0.66* |
| Asunción | 14 | 0.80 | 0.79 | 0.78 | 0.75 | 0.74* | 0.74* | 0.72* | 0.71* | 0.71* | 0.71* | 0.72* | 0.73* | 0.72* | 0.72* |
<!-- END GENERATED: operational-coverage -->

New automatic checks (`pipelines/tests/test_forecast_operational.py`): conformal ranges by hand, coverage on marked
synthetic data, `test_eleccion_de_modelo_no_mira_el_test`, lag cap in the grids, level invariance of the difference variants,
each safeguard (a–d and MASE per horizon), uncalibrated-interval label, archiving and verification of past forecasts, strict contract.
