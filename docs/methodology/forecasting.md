# Pronóstico de nivel: baselines (slice 0.5)

**Idioma / Language:** [Español](forecasting.md) · [English](forecasting.en.md)

> Este documento cubre la **evaluación retrospectiva de baselines** (0.5-a, S7) y, al final, el **pronóstico operativo
> experimental** con salvaguardas (S10, ver [«Pronóstico operativo experimental (S10)»](#pronóstico-operativo-experimental-s10)).
> La evaluación de baselines por sí sola no emite pronósticos: la serie reciente tiene un hueco (2026-01 a 2026-12-05).
> Estimación informativa, no constituye una alerta oficial ni sustituye indicaciones de las autoridades.

## Qué se evalúa

Nivel diario del río (m) de las estaciones convencionales de la DMH con ≥ 3 años continuos de serie diaria y 2025
casi completo (≥ 330 días). Cada estación se evalúa **por separado**, nunca mezcladas. Estaciones evaluadas: Fuerte Olimpo (`dmh-2000086010`), Concepción (`dmh-2000086134`), Rosario (`dmh-2000086183`), Villeta (`dmh-2000086211`), Asunción (`dmh-2000086218`).
Objetivo principal: Asunción (`dmh-2000086218`).

Comando: `python -m pronostica_pipelines evaluate baselines [--station ID]` → `data/published/v1/evaluation/{station_id}.json`
(contrato `contracts/evaluation.schema.json`).

## Modelos (sin redes neuronales)

| id | Descripción | Hiperparámetros candidatos (elegidos por fold en validación) |
|---|---|---|
| `persistence` | `ŷ(t+h) = y(t)` | — |
| `persistence_trend` | `y(t)` + pendiente MCO de los últimos k días × h | k ∈ {3, 5, 7, 14} |
| `moving_average` | media de los últimos w días | w ∈ {2, 3, 5, 7, 14} |
| `ridge_lags` | Ridge sobre `y(t)` y diferencias `y(t)−y(t−l)`, un modelo por horizonte, objetivo = incremento; `StandardScaler` ajustado solo con el train | conjuntos de rezagos ⊂ {1,2,3,7,14,21,28} (4 conjuntos), α ∈ {0,1; 1; 10; 100} |
| `ar` | AR(p) por MCO sobre niveles con intercepto, pronóstico recursivo | p ∈ {1, 2, 3, 5, 7} |
| `hist_gradient_boosting` | HistGradientBoosting con rezagos {1,2,3,7,14,21,28} + día del año cíclico (sen/cos), un modelo por horizonte, objetivo = incremento | fijos: 150 iteraciones, tasa 0,05, profundidad 3, hoja mín. 20, L2 = 1 |

## Protocolo

- **Horizontes** 1..7 días.
- **Rolling-origin con reentrenamiento mensual**: el primer día de cada mes se reajusta todo con un train expandible
  (solo filas cuyo *objetivo* cae antes de ese día) y se evalúa desde **cada origen diario** de ese mes
  (≈30 pares por horizonte y mes). Es una lectura de «orígenes mensuales»: el reentrenamiento es mensual, la
  evaluación es diaria para no quedar con n minúsculo.
- **Hiperparámetros y escaladores solo dentro del train del fold**: los últimos 180 días del train son el bloque de
  validación; se ajusta con lo anterior, se elige el candidato con menor MAE medio (sobre los 7 horizontes) en ese
  bloque y se reajusta con todo el train.
- **Test final intocable**: 2025 completo, reportado aparte. Se evalúa con el mismo procedimiento fold a fold (nada se
  elige mirando 2025). El backtest de desarrollo va de 2022-09-01 a 2024-12-31 y no usa verdades de 2025.
- **Mismas filas para todos los modelos**: un origen es válido si `y(t−l)` existe para `l = 0..28`; un par origen–horizonte
  se usa si existe `y(t+h)` real.
- **Huecos**: no se interpola nada. Los orígenes/pares con huecos se omiten y se cuentan (`skipped_origins`).
- **Métricas** por horizonte y modelo: MAE, RMSE, sesgo (`pronóstico − observado`, m), MASE = MAE del modelo ÷ MAE de
  la persistencia sobre las mismas filas, n. Sin MAPE.
- **Crecida / normal**: crecida si el nivel *en el origen* ≥ P90 de las observaciones del train del fold (se usa el
  nivel de origen y no el del objetivo para no condicionar sobre el resultado).
- **Intervalos**: cuantiles empíricos p10/p90 de los residuos por horizonte, medidos fuera de muestra en el bloque de
  validación del train del fold; cobertura medida en test (nominal 0,80).
- **Reproducibilidad**: semilla 20261220, python 3.13.3, numpy 2.5.5, scikit-learn 1.10.0, `data_sha256` del JSON de la serie en cada salida.
- **Conclusión**: `conclusion_text` se genera con reglas fijas (`forecast/conclusion.py`; MASE < 0,95 mejora, > 1,05
  empeora) y nunca se redacta a mano.

## Resultados de Asunción en test 2025 (copiados de `evaluation/dmh-2000086218.json`)

Generado: 2026-12-20T18:47:43Z; `code_version` 0.1.0; sha256 de datos `bc53fa1f2b1d461ad06b99e629e5424dd8c5dfaeb1610631a0ce65102547129b`.

### Mejor modelo por horizonte frente a la persistencia

| h | Mejor modelo (MAE) | MAE (m) | MAE persistencia (m) | MASE | cobertura p10–p90 | n |
|---|---|---|---|---|---|---|
| 1 | AR | 0,023 | 0,044 | 0,53 | 0,78 | 364 |
| 2 | Ridge con rezagos | 0,047 | 0,084 | 0,56 | 0,77 | 363 |
| 3 | Ridge con rezagos | 0,071 | 0,121 | 0,58 | 0,74 | 362 |
| 4 | Ridge con rezagos | 0,097 | 0,158 | 0,61 | 0,72 | 361 |
| 5 | Ridge con rezagos | 0,122 | 0,194 | 0,63 | 0,70 | 360 |
| 6 | Ridge con rezagos | 0,148 | 0,230 | 0,64 | 0,69 | 359 |
| 7 | Ridge con rezagos | 0,174 | 0,265 | 0,66 | 0,69 | 358 |

### MAE (m), todos los modelos

| Modelo | 1 d | 2 d | 3 d | 4 d | 5 d | 6 d | 7 d |
|---|---|---|---|---|---|---|---|
| persistencia | 0,044 | 0,084 | 0,121 | 0,158 | 0,194 | 0,230 | 0,265 |
| persistencia con tendencia | 0,029 | 0,058 | 0,087 | 0,115 | 0,145 | 0,177 | 0,209 |
| media móvil | 0,063 | 0,102 | 0,139 | 0,175 | 0,211 | 0,247 | 0,281 |
| Ridge con rezagos | 0,023 | 0,047 | 0,071 | 0,097 | 0,122 | 0,148 | 0,174 |
| AR | 0,023 | 0,047 | 0,073 | 0,100 | 0,127 | 0,153 | 0,182 |
| HistGradientBoosting | 0,024 | 0,048 | 0,074 | 0,100 | 0,128 | 0,154 | 0,178 |

### MASE frente a la persistencia

| Modelo | 1 d | 2 d | 3 d | 4 d | 5 d | 6 d | 7 d |
|---|---|---|---|---|---|---|---|
| persistencia | 1,00 | 1,00 | 1,00 | 1,00 | 1,00 | 1,00 | 1,00 |
| persistencia con tendencia | 0,67 | 0,70 | 0,72 | 0,73 | 0,75 | 0,77 | 0,79 |
| media móvil | 1,44 | 1,22 | 1,15 | 1,11 | 1,09 | 1,07 | 1,06 |
| Ridge con rezagos | 0,53 | 0,56 | 0,58 | 0,61 | 0,63 | 0,64 | 0,66 |
| AR | 0,53 | 0,57 | 0,60 | 0,63 | 0,65 | 0,67 | 0,69 |
| HistGradientBoosting | 0,55 | 0,57 | 0,61 | 0,63 | 0,66 | 0,67 | 0,67 |

### Sesgo (m)

| Modelo | 1 d | 2 d | 3 d | 4 d | 5 d | 6 d | 7 d |
|---|---|---|---|---|---|---|---|
| persistencia | -0,0036 | -0,0075 | -0,0117 | -0,0161 | -0,0205 | -0,0248 | -0,0290 |
| persistencia con tendencia | -0,0001 | -0,0008 | -0,0022 | -0,0042 | -0,0068 | -0,0093 | -0,0118 |
| media móvil | -0,0054 | -0,0094 | -0,0136 | -0,0180 | -0,0223 | -0,0265 | -0,0305 |
| Ridge con rezagos | -0,0019 | -0,0051 | -0,0099 | -0,0158 | -0,0229 | -0,0310 | -0,0398 |
| AR | -0,0021 | -0,0060 | -0,0116 | -0,0187 | -0,0272 | -0,0367 | -0,0468 |
| HistGradientBoosting | -0,0018 | -0,0045 | -0,0104 | -0,0191 | -0,0326 | -0,0381 | -0,0393 |

### Cobertura del intervalo p10–p90 (nominal 0,80)

| Modelo | 1 d | 2 d | 3 d | 4 d | 5 d | 6 d | 7 d |
|---|---|---|---|---|---|---|---|
| persistencia | 0,69 | 0,68 | 0,67 | 0,66 | 0,63 | 0,63 | 0,64 |
| persistencia con tendencia | 0,76 | 0,72 | 0,74 | 0,76 | 0,75 | 0,78 | 0,78 |
| media móvil | 0,66 | 0,65 | 0,65 | 0,63 | 0,62 | 0,63 | 0,63 |
| Ridge con rezagos | 0,78 | 0,77 | 0,74 | 0,72 | 0,70 | 0,69 | 0,69 |
| AR | 0,78 | 0,75 | 0,73 | 0,72 | 0,70 | 0,69 | 0,70 |
| HistGradientBoosting | 0,77 | 0,78 | 0,74 | 0,75 | 0,74 | 0,72 | 0,73 |

### Crecida vs normal (mejor modelo de cada horizonte)

| h | MAE crecida (m) | n crecida | MAE normal (m) | n normal |
|---|---|---|---|---|
| 1 | 0,025 | 59 | 0,023 | 305 |
| 2 | 0,045 | 59 | 0,047 | 304 |
| 3 | 0,057 | 59 | 0,073 | 303 |
| 4 | 0,074 | 59 | 0,101 | 302 |
| 5 | 0,086 | 59 | 0,129 | 301 |
| 6 | 0,103 | 59 | 0,156 | 300 |
| 7 | 0,121 | 59 | 0,185 | 299 |

### Omitidos

| Período | Motivo | Unidad | Cantidad |
|---|---|---|---|
| backtest | huecos en los 28 días previos | origin | 0 |
| backtest | sin observación real | origin_horizon | 0 |
| backtest | verdad fuera del período | origin_horizon | 28 |
| test | huecos en los 28 días previos | origin | 0 |
| test | sin observación real | origin_horizon | 0 |
| test | verdad fuera del período | origin_horizon | 28 |

### Conclusión generada

> Evaluación retrospectiva en Asunción sobre 2025, sin pronóstico operativo. Se compara cada modelo con la persistencia (MASE = MAE del modelo ÷ MAE de la persistencia; mejora si < 0,950, empeora si > 1,050, equivalente en el medio). A 1 d el mejor modelo es AR (MAE 0,023 m, MASE 0,525): mejora. A 2 d el mejor modelo es Ridge con rezagos (MAE 0,047 m, MASE 0,560): mejora. A 3 d el mejor modelo es Ridge con rezagos (MAE 0,071 m, MASE 0,585): mejora. A 4 d el mejor modelo es Ridge con rezagos (MAE 0,097 m, MASE 0,613): mejora. A 5 d el mejor modelo es Ridge con rezagos (MAE 0,122 m, MASE 0,630): mejora. A 6 d el mejor modelo es Ridge con rezagos (MAE 0,148 m, MASE 0,642): mejora. A 7 d el mejor modelo es Ridge con rezagos (MAE 0,174 m, MASE 0,658): mejora. Supera a la persistencia a 1, 2, 3, 4, 5, 6, 7 d. La cobertura medida del intervalo p10–p90 (nominal 0,80) varía entre 0,617 y 0,783. En crecida (nivel ≥ P90 del train) hay 413 casos origen–horizonte: leer esas métricas con cautela.

### Todas las estaciones evaluadas (test 2025)

| Estación | h=1 mejor (MASE) | h=3 mejor (MASE) | h=7 mejor (MASE) | Omitidos test (entrada / verdad) |
|---|---|---|---|---|
| Fuerte Olimpo (`dmh-2000086010`) | AR (0,68) | HistGradientBoosting (0,60) | HistGradientBoosting (0,58) | 41 / 28 |
| Concepción (`dmh-2000086134`) | HistGradientBoosting (0,54) | HistGradientBoosting (0,61) | HistGradientBoosting (0,69) | 0 / 0 |
| Rosario (`dmh-2000086183`) | Ridge con rezagos (0,58) | Ridge con rezagos (0,61) | Ridge con rezagos (0,70) | 0 / 0 |
| Villeta (`dmh-2000086211`) | Ridge con rezagos (0,49) | Ridge con rezagos (0,55) | Ridge con rezagos (0,63) | 0 / 0 |
| Asunción (`dmh-2000086218`) | AR (0,53) | Ridge con rezagos (0,58) | Ridge con rezagos (0,66) | 0 / 0 |

Elecciones de Ridge en los folds de test de Asunción (hiperparámetros → nº de folds): `{"{\"alpha\": 0.1, \"lags\": [1, 2, 3, 7, 14, 21, 28]}": 2, "{\"alpha\": 100.0, \"lags\": [1, 2, 3, 7, 14, 21, 28]}": 3, "{\"alpha\": 100.0, \"lags\": [1, 2, 3, 7]}": 3, "{\"alpha\": 100.0, \"lags\": [1, 2, 3]}": 4}`.

## Limitaciones

- Es **evaluación retrospectiva**: no hay pronóstico operativo ni garantía de desempeño futuro.
- Solo 5 años de serie (2021–2025) con 1 año de test: un único año hidrológico, sin eventos extremos como 1983;
  la crecida se define como P90 del train, no como evento de inundación.
- Con pocas crecidas el desempeño en ese subconjunto es incierto (ver n en las tablas).
- Los intervalos subcubren (cobertura medida < 0,80 en todos los modelos): no usarlos como probabilidades.
- Ridge elige a menudo α = 100 (borde de la grilla): la grilla podría ampliarse.
- Una sola variable (nivel de la propia estación): sin lluvia, sin estaciones aguas arriba ni caudal.
- Los datos 2021–2025 provienen de anuarios con una corrección documentada en Asunción 2023 (`quality: estimated`, ver
  `contracts/README.md`); no se excluye de la evaluación.
- No se corrigen sesgos ni se calibran intervalos; no se evalúa significancia estadística de las diferencias.

## Pronóstico operativo experimental (S10)

Desde que hay ≥ 15 días continuos de acumulación diaria DMH (desde 2026-12-06) se emite un pronóstico **experimental**
de nivel a 1–7 días en la escala hidrométrica de cada estación. **No es una alerta oficial ni indica profundidad de agua
en ningún barrio.** Se publica solo si pasan las salvaguardas; si no, se publica `status: withheld` con los motivos y
ninguna cifra.

### Qué cambia respecto de S7

1. **Rezagos limitados a L** = días continuos disponibles al final de la serie − 1, con tope 14
   (`operational_max_lag`; hoy L = 14 en Fuerte Olimpo, Concepción y Asunción, 10 en Villeta, 5 en Rosario). Ningún
   modelo usa rezagos ni ventanas mayores (`build_capped_grids`). El valor de L queda en `protocol.max_lag` de la evaluación.
2. **Variantes en diferencias** (`ridge_diff_capped`, `hgb_diff_capped`): objetivo `y[t+h] − y[t]` y entradas solo
   `y[t] − y[t−l]`, sin nivel absoluto ni estacionalidad. Las variantes `*_capped` conservan el nivel como entrada.
   Un test fija que las de diferencias dan los mismos incrementos aunque la serie se corra +7 m.
3. **Intervalos por conformal split** (`conformal_bounds`): residuos firmados (verdad − pronóstico) del bloque de
   validación (180 d) de cada fold, por horizonte, con corrección de muestra finita (rango `floor((n+1)·0,1)` abajo y
   `ceil((n+1)·0,9)` arriba). La cobertura se mide en test 2025 y el objetivo es 0,80 ± 0,05.
4. **Misma validación**: mismo walk-forward mensual, mismo test 2025 intocable. Comando:
   `python -m pronostica_pipelines evaluate operational [--station ID]` →
   `evaluation/{id}.operational.json` (mismo contrato `evaluation`, con `protocol.max_lag` e `interval.method` opcionales).
   Cuesta ≈ 2 min por estación (se corre a mano al cambiar los datos de evaluación, no en el cron).

### Elección del modelo

Por estación **y horizonte**, el modelo con menor MAE de **backtest** (anterior a 2025; incluye la persistencia como
candidata). El test 2025 solo se lee para *informar* la cobertura (`select_models`; un test fija que cambiar las
métricas de test no altera la elección). Si el elegido tiene MASE de backtest ≥ 0,95 en un horizonte, ese horizonte no se publica.

### Pronóstico diario

`python -m pronostica_pipelines forecast run [--station ID]` (paso del cron `ingest.yml`, después de `ingest dmh` y
antes de `catalog`). Para cada estación con evaluación operativa:

- Entrena con los **tramos continuos de ≥ 365 días** de la serie (hoy 2021–2025; un tramo reciente corto sirve de
  entrada pero no de entrenamiento; cuando cumpla un año se incorpora solo). Elige hiperparámetros con las últimas 180 filas
  válidas como validación y calibra el intervalo con esos residuos. ≈ 2 s por estación: **no se guardan artefactos de
  modelo** (no hace falta `data/models/`); se reentrena en cada corrida.
- Emite h = 1..7 (p10, p50, p90) desde la **última observación**. Salida `forecasts/{id}/latest.json` y, si está
  publicado, `forecasts/{id}/{origin_date}.json` (histórico). Cuando llegan los valores reales, cada corrida agrega
  `verification` (p50 − observado, ¿dentro de p10–p90?) a los archivos viejos.
- Contrato: `contracts/forecast.schema.json` (2020-12, `additionalProperties: false`).

### Salvaguardas (todas obligatorias; no se relajan)

| | Regla | Efecto |
|---|---|---|
| a | Nivel en el origen fuera de [mín, máx] del entrenamiento ± 10 % del rango | `withheld`: «Nivel actual fuera del rango de entrenamiento (máx. entrenado X m)» |
| b | Ventana de entrada con huecos (se necesitan L+1 días seguidos) | `withheld` |
| c | MASE de backtest ≥ 0,95 en un horizonte | ese horizonte no se publica (si son todos, `withheld`) |
| d | Última observación con más de 2 días de antigüedad | `withheld` |
| — | Cobertura de test fuera de 0,80 ± 0,05 | se publica con la etiqueta visible «intervalo no calibrado» |

### Resultados (generados desde `evaluation/*.operational.json` y `forecasts/*/latest.json`)

Regenerar con `python pipelines/scripts/build_forecast_docs.py`.

<!-- BEGIN GENERATED: operational-models -->
#### Fuerte Olimpo (`dmh-2000086010`, rezagos ≤ 14 d)

Evaluación generada 2026-12-20T19:35:19Z; `data_sha256` `274d2d3f6061…`.

| h | Modelo elegido (solo backtest) | MASE backtest | MASE test 2025 | Cobertura test | Intervalo |
|---|---|---|---|---|---|
| 1 | Ridge en diferencias | 0,713 | 0,697 | 0,708 | no calibrado |
| 2 | Ridge en diferencias | 0,628 | 0,627 | 0,728 | no calibrado |
| 3 | Ridge en diferencias | 0,614 | 0,637 | 0,732 | no calibrado |
| 4 | Ridge con rezagos limitados | 0,625 | 0,618 | 0,727 | no calibrado |
| 5 | Ridge con rezagos limitados | 0,629 | 0,623 | 0,716 | no calibrado |
| 6 | Ridge con rezagos limitados | 0,640 | 0,633 | 0,706 | no calibrado |
| 7 | Ridge con rezagos limitados | 0,656 | 0,647 | 0,701 | no calibrado |

Estado al 2026-12-23 (origen): **published**. Motivos: —


#### Concepción (`dmh-2000086134`, rezagos ≤ 14 d)

Evaluación generada 2026-12-20T19:35:20Z; `data_sha256` `abe80703982f…`.

| h | Modelo elegido (solo backtest) | MASE backtest | MASE test 2025 | Cobertura test | Intervalo |
|---|---|---|---|---|---|
| 1 | Ridge en diferencias | 0,697 | 0,588 | 0,739 | no calibrado |
| 2 | Ridge en diferencias | 0,687 | 0,617 | 0,689 | no calibrado |
| 3 | Ridge en diferencias | 0,732 | 0,665 | 0,693 | no calibrado |
| 4 | Ridge en diferencias | 0,781 | 0,716 | 0,673 | no calibrado |
| 5 | Ridge en diferencias | 0,831 | 0,763 | 0,669 | no calibrado |
| 6 | AR con rezagos limitados | 0,865 | 0,712 | 0,632 | no calibrado |
| 7 | AR con rezagos limitados | 0,888 | 0,724 | 0,620 | no calibrado |

Estado al 2026-12-23 (origen): **withheld**. Motivos: Nivel actual fuera del rango de entrenamiento (máx. entrenado 6,52 m; nivel en el origen 9,65 m).


#### Rosario (`dmh-2000086183`, rezagos ≤ 5 d)

Evaluación generada 2026-12-20T19:35:13Z; `data_sha256` `022056aafe41…`.

| h | Modelo elegido (solo backtest) | MASE backtest | MASE test 2025 | Cobertura test | Intervalo |
|---|---|---|---|---|---|
| 1 | Ridge en diferencias | 0,637 | 0,597 | 0,755 | calibrado |
| 2 | Ridge con rezagos limitados | 0,641 | 0,587 | 0,749 | no calibrado |
| 3 | Ridge en diferencias | 0,669 | 0,635 | 0,721 | no calibrado |
| 4 | Ridge con rezagos limitados | 0,708 | 0,647 | 0,720 | no calibrado |
| 5 | Ridge con rezagos limitados | 0,745 | 0,670 | 0,708 | no calibrado |
| 6 | Ridge con rezagos limitados | 0,780 | 0,688 | 0,682 | no calibrado |
| 7 | Ridge en diferencias | 0,799 | 0,743 | 0,662 | no calibrado |

Estado al 2026-12-23 (origen): **withheld**. Motivos: Nivel actual fuera del rango de entrenamiento (máx. entrenado 6,14 m; nivel en el origen 9,06 m).


#### Villeta (`dmh-2000086211`, rezagos ≤ 10 d)

Evaluación generada 2026-12-20T19:35:20Z; `data_sha256` `4371cdafc2a5…`.

| h | Modelo elegido (solo backtest) | MASE backtest | MASE test 2025 | Cobertura test | Intervalo |
|---|---|---|---|---|---|
| 1 | AR con rezagos limitados | 0,532 | 0,485 | 0,761 | calibrado |
| 2 | Ridge con rezagos limitados | 0,548 | 0,512 | 0,758 | calibrado |
| 3 | Ridge en diferencias | 0,585 | 0,556 | 0,740 | no calibrado |
| 4 | Ridge en diferencias | 0,617 | 0,579 | 0,737 | no calibrado |
| 5 | Ridge con rezagos limitados | 0,646 | 0,591 | 0,719 | no calibrado |
| 6 | Ridge con rezagos limitados | 0,669 | 0,609 | 0,724 | no calibrado |
| 7 | Ridge con rezagos limitados | 0,689 | 0,622 | 0,709 | no calibrado |

Estado al 2026-12-23 (origen): **withheld**. Motivos: Nivel actual fuera del rango de entrenamiento (máx. entrenado 5,64 m; nivel en el origen 8,67 m).


#### Asunción (`dmh-2000086218`, rezagos ≤ 14 d)

Evaluación generada 2026-12-20T19:33:53Z; `data_sha256` `bc53fa1f2b1d…`.

| h | Modelo elegido (solo backtest) | MASE backtest | MASE test 2025 | Cobertura test | Intervalo |
|---|---|---|---|---|---|
| 1 | Ridge en diferencias | 0,583 | 0,527 | 0,797 | calibrado |
| 2 | Ridge en diferencias | 0,600 | 0,564 | 0,788 | calibrado |
| 3 | Ridge en diferencias | 0,633 | 0,596 | 0,776 | calibrado |
| 4 | Ridge en diferencias | 0,669 | 0,619 | 0,751 | calibrado |
| 5 | Ridge en diferencias | 0,693 | 0,640 | 0,744 | no calibrado |
| 6 | Ridge en diferencias | 0,719 | 0,654 | 0,738 | no calibrado |
| 7 | Ridge en diferencias | 0,741 | 0,671 | 0,715 | no calibrado |

Estado al 2026-12-23 (origen): **withheld**. Motivos: Nivel actual fuera del rango de entrenamiento (máx. entrenado 5,35 m; nivel en el origen 8,82 m).
<!-- END GENERATED: operational-models -->

### Limitaciones del pronóstico operativo

- El entrenamiento (2021–2025) no contiene niveles como los actuales en Asunción, Concepción, Rosario y Villeta: el
  modelo **no extrapola**, por eso la salvaguarda (a) retiene esas estaciones. Es el comportamiento correcto y no se relaja.
- Fuerte Olimpo se publica porque su nivel actual está dentro del rango de entrenamiento ± 10 %, pero en el borde superior
  y con la banda sin calibrar (cobertura 0,70–0,73 frente a 0,80).
- Los intervalos conformal no son garantía: asumen residuos intercambiables y el año de test no lo es del todo
  (la banda subcubre en casi todos los horizontes: solo Asunción h1–h4 y Villeta/Rosario h1–h2 quedan dentro de 0,80 ± 0,05).
- Una sola variable (nivel de la propia estación): sin lluvia ni estaciones aguas arriba.

