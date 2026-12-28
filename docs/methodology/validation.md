# Validación temporal de los baselines

**Idioma / Language:** [Español](validation.md) · [English](validation.en.md)

Resumen del esquema de validación de `evaluate baselines` (detalle de modelos y resultados en
[`forecasting.md`](forecasting.md)).

## Esquema

```
tiempo ─────────────────────────────────────────────────────────────►
 train expandible (objetivo < inicio del mes M)         │ mes M │
 ├── ajuste (para elegir) ──┤── validación 180 d ──┤     │ origen diario → y(t+1..7)
                            └ elegir candidato y medir residuos p10/p90
 reajuste con todo el train ───────────────────────►     evaluación del mes M
```

- Folds mensuales desde 2022-09-01 (primer mes con ≥ 600 días observados
  antes) hasta 2024-12 (**backtest**) y 2025-01..2025-12 (**test**, reportado aparte).
- Ninguna fila de train usa un objetivo posterior al inicio del mes M; la validación es posterior al ajuste.
- Los backtest no usan verdades de 2025; el test no se usa para elegir hiperparámetros, umbrales ni intervalos.
- Los datos posteriores a 2025-12-31 se descartan (hueco 2026).

## Controles automáticos (`pipelines/tests/test_forecast.py`)

| Control | Qué verifica |
|---|---|
| `test_filas_de_train_cronologicas` | objetivos de ajuste < inicio de validación; validación posterior; todo < inicio del fold |
| `test_scaler_solo_con_train` | la media del `StandardScaler` es la de las filas de train, no la de toda la serie |
| `test_sin_fuga_del_futuro` | alterar datos posteriores a lo visible no cambia ninguna predicción (persistencia, Ridge, AR, HGB) |
| `test_metricas_contra_valores_a_mano` | MAE, RMSE, sesgo, MASE y cobertura contra cálculo manual |
| `test_conteo_de_huecos` | huecos contados por motivo; ningún par usa el día faltante; mismas filas para todos los modelos |
| `test_hgb_determinista`, `test_evaluacion_completa_determinista_y_valida` | misma semilla ⇒ misma salida; la salida valida contra el schema |

## Resultado de la validación en Asunción

Backtest (2022-09 a 2024-12), mejor modelo por horizonte frente a la persistencia:

| h | Mejor modelo (MAE) | MAE (m) | MAE persistencia (m) | MASE | cobertura p10–p90 | n |
|---|---|---|---|---|---|---|
| 1 | AR | 0,026 | 0,044 | 0,58 | 0,77 | 852 |
| 2 | Ridge con rezagos | 0,052 | 0,085 | 0,61 | 0,73 | 851 |
| 3 | Ridge con rezagos | 0,080 | 0,123 | 0,65 | 0,73 | 850 |
| 4 | AR | 0,109 | 0,159 | 0,69 | 0,71 | 849 |
| 5 | AR | 0,138 | 0,194 | 0,71 | 0,70 | 848 |
| 6 | AR | 0,168 | 0,228 | 0,74 | 0,68 | 847 |
| 7 | AR | 0,199 | 0,261 | 0,76 | 0,67 | 846 |

Test (2025): ver [`forecasting.md`](forecasting.md). Omitidos por huecos en Asunción: ninguno por huecos de entrada o
de verdad (la serie es continua); solo los pares cuya verdad cae fuera del período evaluado (fin de cada período).

## Limitaciones de la validación

- Un único año de test; los folds comparten la misma estación y años consecutivos (autocorrelación fuerte): los
  intervalos de confianza de las diferencias entre modelos no se calcularon.
- La elección de hiperparámetros usa 180 días de validación: puede no cubrir una estación completa del año.
- La cobertura de los intervalos se mide solo en test y resultó inferior a la nominal.

## Variante operativa (S10): rezagos limitados y conformal

Mismo esquema (folds mensuales, validación de 180 d, test 2025 intocable), con tres diferencias: rezagos ≤ L, variantes en
diferencias y intervalos por conformal split con corrección de muestra finita (detalle en
[`forecasting.md`](forecasting.md#pronóstico-operativo-experimental-s10)).

<!-- BEGIN GENERATED: operational-coverage -->
Cobertura medida en **test 2025** de la banda p10–p90 (nominal 0,80) del modelo elegido por backtest; `*` = fuera de 0,80 ± 0,05 (se publica como «intervalo no calibrado»).

| Estación | L | h1 | h2 | h3 | h4 | h5 | h6 | h7 | h8 | h9 | h10 | h11 | h12 | h13 | h14 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Fuerte Olimpo | 14 | 0,71* | 0,73* | 0,73* | 0,73* | 0,72* | 0,71* | 0,70* | 0,70* | 0,68* | 0,68* | 0,70* | 0,72* | 0,71* | 0,71* |
| Vallemi | 14 | 0,77 | 0,75* | 0,72* | 0,70* | 0,72* | 0,67* | 0,64* | 0,67* | 0,67* | 0,63* | 0,62* | 0,63* | 0,63* | 0,63* |
| Concepción | 14 | 0,74* | 0,69* | 0,69* | 0,67* | 0,67* | 0,63* | 0,62* | 0,62* | 0,63* | 0,62* | 0,61* | 0,58* | 0,56* | 0,53* |
| Rosario | 12 | 0,75 | 0,75* | 0,73* | 0,73* | 0,71* | 0,68* | 0,67* | 0,67* | 0,66* | 0,65* | 0,64* | 0,63* | 0,61* | 0,61* |
| Villeta | 14 | 0,76 | 0,75 | 0,73* | 0,73* | 0,72* | 0,73* | 0,72* | 0,69* | 0,68* | 0,70* | 0,69* | 0,68* | 0,67* | 0,66* |
| Asunción | 14 | 0,80 | 0,79 | 0,78 | 0,75 | 0,74* | 0,74* | 0,72* | 0,71* | 0,71* | 0,71* | 0,72* | 0,73* | 0,72* | 0,72* |
<!-- END GENERATED: operational-coverage -->

Controles automáticos nuevos (`pipelines/tests/test_forecast_operational.py`): rangos conformal a mano, cobertura en datos
sintéticos marcados, `test_eleccion_de_modelo_no_mira_el_test`, tope de rezagos en las grillas, invariancia al nivel de las variantes en diferencias,
cada salvaguarda (a–d y MASE por horizonte), etiqueta de intervalo no calibrado, archivo y verificación de pronósticos pasados, contrato estricto.

