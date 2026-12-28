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
de nivel a 1–14 días (1–7 hasta S34) en la escala hidrométrica de cada estación. **No es una alerta oficial ni indica profundidad de agua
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
- Emite h = 1..14 (p10, p50, p90) desde la **última observación**. Salida `forecasts/{id}/latest.json` y, si está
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

Evaluación generada 2026-12-28T15:23:59Z; `data_sha256` `c7c34acc811f…`.

| h | Modelo elegido (solo backtest) | MASE backtest | MASE test 2025 | Cobertura test | Intervalo |
|---|---|---|---|---|---|
| 1 | Ridge en diferencias | 0,713 | 0,697 | 0,708 | no calibrado |
| 2 | Ridge en diferencias | 0,628 | 0,627 | 0,728 | no calibrado |
| 3 | Ridge en diferencias | 0,614 | 0,637 | 0,732 | no calibrado |
| 4 | Ridge con rezagos limitados | 0,625 | 0,618 | 0,727 | no calibrado |
| 5 | Ridge con rezagos limitados | 0,629 | 0,623 | 0,716 | no calibrado |
| 6 | Ridge con rezagos limitados | 0,640 | 0,633 | 0,706 | no calibrado |
| 7 | Ridge con rezagos limitados | 0,656 | 0,647 | 0,701 | no calibrado |
| 8 | Ridge con rezagos limitados | 0,671 | 0,652 | 0,696 | no calibrado |
| 9 | Ridge con rezagos limitados | 0,688 | 0,661 | 0,678 | no calibrado |
| 10 | Ridge en diferencias | 0,706 | 0,714 | 0,682 | no calibrado |
| 11 | Ridge con rezagos limitados | 0,720 | 0,682 | 0,696 | no calibrado |
| 12 | Ridge en diferencias | 0,736 | 0,743 | 0,717 | no calibrado |
| 13 | Ridge en diferencias | 0,748 | 0,758 | 0,712 | no calibrado |
| 14 | Ridge en diferencias | 0,756 | 0,768 | 0,714 | no calibrado |

Estado al 2026-12-27 (origen): **published**. Motivos: —


#### Vallemi (`dmh-2000086088`, rezagos ≤ 14 d)

Evaluación generada 2026-12-28T15:23:59Z; `data_sha256` `c3cf811639ec…`.

| h | Modelo elegido (solo backtest) | MASE backtest | MASE test 2025 | Cobertura test | Intervalo |
|---|---|---|---|---|---|
| 1 | Ridge en diferencias | 0,783 | 0,623 | 0,766 | calibrado |
| 2 | Ridge en diferencias | 0,745 | 0,620 | 0,749 | no calibrado |
| 3 | Ridge en diferencias | 0,765 | 0,648 | 0,721 | no calibrado |
| 4 | Ridge en diferencias | 0,795 | 0,685 | 0,701 | no calibrado |
| 5 | Ridge con rezagos limitados | 0,816 | 0,686 | 0,717 | no calibrado |
| 6 | Ridge con rezagos limitados | 0,830 | 0,712 | 0,674 | no calibrado |
| 7 | Ridge con rezagos limitados | 0,843 | 0,731 | 0,642 | no calibrado |
| 8 | Ridge en diferencias | 0,851 | 0,816 | 0,672 | no calibrado |
| 9 | Ridge en diferencias | 0,858 | 0,832 | 0,669 | no calibrado |
| 10 | Ridge con rezagos limitados | 0,863 | 0,758 | 0,625 | no calibrado |
| 11 | Ridge con rezagos limitados | 0,869 | 0,762 | 0,621 | no calibrado |
| 12 | Ridge con rezagos limitados | 0,878 | 0,762 | 0,635 | no calibrado |
| 13 | Ridge con rezagos limitados | 0,888 | 0,762 | 0,628 | no calibrado |
| 14 | Ridge con rezagos limitados | 0,898 | 0,767 | 0,627 | no calibrado |

Estado al 2026-12-27 (origen): **withheld**. Motivos: Nivel actual fuera del rango de entrenamiento (máx. entrenado 5,66 m; nivel en el origen 7,50 m).; Ningún horizonte supera las salvaguardas de habilidad y calibración.


#### Concepción (`dmh-2000086134`, rezagos ≤ 14 d)

Evaluación generada 2026-12-28T15:23:59Z; `data_sha256` `ca748f1ee095…`.

| h | Modelo elegido (solo backtest) | MASE backtest | MASE test 2025 | Cobertura test | Intervalo |
|---|---|---|---|---|---|
| 1 | Ridge en diferencias | 0,697 | 0,588 | 0,739 | no calibrado |
| 2 | Ridge en diferencias | 0,687 | 0,617 | 0,689 | no calibrado |
| 3 | Ridge en diferencias | 0,732 | 0,665 | 0,693 | no calibrado |
| 4 | Ridge en diferencias | 0,781 | 0,716 | 0,673 | no calibrado |
| 5 | Ridge en diferencias | 0,831 | 0,763 | 0,669 | no calibrado |
| 6 | AR con rezagos limitados | 0,865 | 0,712 | 0,632 | no calibrado |
| 7 | AR con rezagos limitados | 0,888 | 0,724 | 0,620 | no calibrado |
| 8 | AR con rezagos limitados | 0,899 | 0,725 | 0,625 | no calibrado |
| 9 | AR con rezagos limitados | 0,913 | 0,731 | 0,629 | no calibrado |
| 10 | AR con rezagos limitados | 0,916 | 0,742 | 0,623 | no calibrado |
| 11 | AR con rezagos limitados | 0,920 | 0,750 | 0,613 | no calibrado |
| 12 | AR con rezagos limitados | 0,923 | 0,762 | 0,584 | no calibrado |
| 13 | AR con rezagos limitados | 0,927 | 0,774 | 0,562 | no calibrado |
| 14 | AR con rezagos limitados | 0,929 | 0,783 | 0,533 | no calibrado |

Estado al 2026-12-27 (origen): **withheld**. Motivos: Nivel actual fuera del rango de entrenamiento (máx. entrenado 6,52 m; nivel en el origen 9,62 m).; Ningún horizonte supera las salvaguardas de habilidad y calibración.


#### Rosario (`dmh-2000086183`, rezagos ≤ 12 d)

Evaluación generada 2026-12-28T15:23:59Z; `data_sha256` `be7c89617032…`.

| h | Modelo elegido (solo backtest) | MASE backtest | MASE test 2025 | Cobertura test | Intervalo |
|---|---|---|---|---|---|
| 1 | Ridge en diferencias | 0,638 | 0,597 | 0,753 | calibrado |
| 2 | Ridge con rezagos limitados | 0,641 | 0,587 | 0,747 | no calibrado |
| 3 | Ridge con rezagos limitados | 0,669 | 0,616 | 0,729 | no calibrado |
| 4 | Ridge con rezagos limitados | 0,707 | 0,647 | 0,726 | no calibrado |
| 5 | Ridge con rezagos limitados | 0,744 | 0,668 | 0,708 | no calibrado |
| 6 | Ridge en diferencias | 0,778 | 0,721 | 0,680 | no calibrado |
| 7 | Ridge en diferencias | 0,797 | 0,740 | 0,670 | no calibrado |
| 8 | Ridge en diferencias | 0,813 | 0,758 | 0,667 | no calibrado |
| 9 | Ridge en diferencias | 0,828 | 0,775 | 0,663 | no calibrado |
| 10 | Ridge en diferencias | 0,842 | 0,795 | 0,654 | no calibrado |
| 11 | Ridge en diferencias | 0,850 | 0,821 | 0,638 | no calibrado |
| 12 | Ridge en diferencias | 0,861 | 0,844 | 0,626 | no calibrado |
| 13 | Ridge en diferencias | 0,867 | 0,865 | 0,605 | no calibrado |
| 14 | Ridge en diferencias | 0,875 | 0,882 | 0,613 | no calibrado |

Estado al 2026-12-27 (origen): **withheld**. Motivos: Nivel actual fuera del rango de entrenamiento (máx. entrenado 6,14 m; nivel en el origen 9,21 m).; Ningún horizonte supera las salvaguardas de habilidad y calibración.


#### Villeta (`dmh-2000086211`, rezagos ≤ 14 d)

Evaluación generada 2026-12-28T15:23:59Z; `data_sha256` `21d823d11181…`.

| h | Modelo elegido (solo backtest) | MASE backtest | MASE test 2025 | Cobertura test | Intervalo |
|---|---|---|---|---|---|
| 1 | AR con rezagos limitados | 0,532 | 0,485 | 0,761 | calibrado |
| 2 | Ridge con rezagos limitados | 0,546 | 0,513 | 0,755 | calibrado |
| 3 | Ridge con rezagos limitados | 0,583 | 0,546 | 0,727 | no calibrado |
| 4 | Ridge con rezagos limitados | 0,615 | 0,570 | 0,729 | no calibrado |
| 5 | Ridge con rezagos limitados | 0,643 | 0,590 | 0,717 | no calibrado |
| 6 | Ridge con rezagos limitados | 0,666 | 0,607 | 0,727 | no calibrado |
| 7 | Ridge con rezagos limitados | 0,685 | 0,619 | 0,715 | no calibrado |
| 8 | Ridge con rezagos limitados | 0,711 | 0,636 | 0,689 | no calibrado |
| 9 | Ridge con rezagos limitados | 0,730 | 0,652 | 0,683 | no calibrado |
| 10 | Ridge con rezagos limitados | 0,745 | 0,671 | 0,701 | no calibrado |
| 11 | AR con rezagos limitados | 0,757 | 0,703 | 0,692 | no calibrado |
| 12 | AR con rezagos limitados | 0,763 | 0,724 | 0,683 | no calibrado |
| 13 | AR con rezagos limitados | 0,769 | 0,742 | 0,670 | no calibrado |
| 14 | AR con rezagos limitados | 0,778 | 0,757 | 0,661 | no calibrado |

Estado al 2026-12-27 (origen): **published**. Motivos: Horizonte 1 d: sin modelo con vecinas que gane al actual. Nivel actual fuera del rango de entrenamiento (máx. entrenado 5,64 m; nivel en el origen 9,09 m).; Horizonte 2 d: sin modelo con vecinas que gane al actual. Nivel actual fuera del rango de entrenamiento (máx. entrenado 5,64 m; nivel en el origen 9,09 m).; Horizonte 3 d: sin modelo con vecinas que gane al actual. Nivel actual fuera del rango de entrenamiento (máx. entrenado 5,64 m; nivel en el origen 9,09 m).


#### Asunción (`dmh-2000086218`, rezagos ≤ 14 d)

Evaluación generada 2026-12-28T15:23:59Z; `data_sha256` `de2e1d36eaeb…`.

| h | Modelo elegido (solo backtest) | MASE backtest | MASE test 2025 | Cobertura test | Intervalo |
|---|---|---|---|---|---|
| 1 | Ridge en diferencias | 0,583 | 0,527 | 0,797 | calibrado |
| 2 | Ridge en diferencias | 0,600 | 0,564 | 0,788 | calibrado |
| 3 | Ridge en diferencias | 0,633 | 0,596 | 0,776 | calibrado |
| 4 | Ridge en diferencias | 0,669 | 0,619 | 0,751 | calibrado |
| 5 | Ridge en diferencias | 0,693 | 0,640 | 0,744 | no calibrado |
| 6 | Ridge en diferencias | 0,719 | 0,654 | 0,738 | no calibrado |
| 7 | Ridge en diferencias | 0,741 | 0,671 | 0,715 | no calibrado |
| 8 | Ridge en diferencias | 0,759 | 0,692 | 0,711 | no calibrado |
| 9 | Ridge en diferencias | 0,777 | 0,711 | 0,705 | no calibrado |
| 10 | Ridge en diferencias | 0,791 | 0,734 | 0,710 | no calibrado |
| 11 | Ridge en diferencias | 0,802 | 0,754 | 0,718 | no calibrado |
| 12 | Ridge en diferencias | 0,811 | 0,777 | 0,731 | no calibrado |
| 13 | Ridge en diferencias | 0,820 | 0,797 | 0,719 | no calibrado |
| 14 | Ridge en diferencias | 0,830 | 0,817 | 0,718 | no calibrado |

Estado al 2026-12-27 (origen): **published**. Motivos: Horizonte 1 d: sin modelo con vecinas que gane al actual. Nivel actual fuera del rango de entrenamiento (máx. entrenado 5,35 m; nivel en el origen 9,17 m).; Horizonte 2 d: sin modelo con vecinas que gane al actual. Nivel actual fuera del rango de entrenamiento (máx. entrenado 5,35 m; nivel en el origen 9,17 m).; Horizonte 3 d: sin modelo con vecinas que gane al actual. Nivel actual fuera del rango de entrenamiento (máx. entrenado 5,35 m; nivel en el origen 9,17 m).
<!-- END GENERATED: operational-models -->

### Limitaciones del pronóstico operativo

- El entrenamiento del modelo de solo nivel propio (2021–2025) no contiene niveles como los actuales en Asunción,
  Concepción, Rosario y Villeta: **no extrapola** y la salvaguarda (a) lo retiene. No se relaja. Desde S34, donde un
  modelo con vecinas e historia larga ganó en las pruebas y sí vio niveles así (Asunción y Villeta desde 4 días), se
  publica ese; Concepción y Rosario siguen retenidas. Los errores medidos en 2025 son de un año de aguas bajas: en
  crecida hay que esperar errores bastante mayores (ver el control de diciembre 2026).
- Fuerte Olimpo se publica porque su nivel actual está dentro del rango de entrenamiento ± 10 %, pero en el borde superior
  y con la banda sin calibrar (cobertura 0,70–0,73 frente a 0,80).
- Los intervalos conformal no son garantía: asumen residuos intercambiables y el año de test no lo es del todo
  (la banda subcubre en casi todos los horizontes: solo Asunción h1–h4 y Villeta/Rosario h1–h2 quedan dentro de 0,80 ± 0,05).
- El modelo de solo nivel propio no usa otras variables; las estaciones vecinas entran según la sección S34.

## Río arriba y río abajo en el pronóstico corto (S34)

Antes, el pronóstico de 1–7 días usaba solo el nivel de la propia estación. Ahora llega a **14 días** y, por estación y
plazo, puede usar lo que pasa en las vecinas, **solo donde las pruebas muestran que ayuda**.

Comando: `python -m pronostica_pipelines evaluate exog [--station ID]` → `evaluation-exog/{id}.json` (contrato
`exog-evaluation`). Es manual (≈ 6–10 min por estación), igual que `evaluate operational`; el cron diario solo reajusta
los modelos ya adoptados.

- **Candidatos**: Ridge, Ridge en diferencias y HistGradientBoosting en diferencias, con estos grupos de predictores:
  historia larga del propio río; Ladário + Porto Murtinho (ANA); + caudal GloFAS; + Pilcomayo y Formosa; + Corrientes e
  Itá Ibaté (remanso del Paraná); todo junto; estaciones DMH aguas arriba; DMH + ANA.
- **Rezago físico**: para cada fuente, el desfase de 0 a 30 días que maximiza la correlación de las variaciones de 3 días,
  medido **solo con datos anteriores al backtest** (antes de 2022-09).
- **Historia**: los grupos largos entrenan desde 1975 (incluye las crecidas de 1979, 1983 y 1992). Antes de 2021 el nivel
  DMH es una **reconstrucción** (no medida): Asunción usa la serie reconstruida del proyecto; las demás, una regresión
  sobre el proxy largo ajustada solo con datos anteriores al backtest. Las métricas se miden siempre contra lecturas DMH.
- **Sin mirar el futuro**: ANA y GloFAS entran con 1 día de atraso; los huecos ≤ 3 días se rellenan con el último dato
  anterior; la evaluación es el mismo walk-forward mensual (árboles: reentrenados cada trimestre).
- **Regla de adopción**: se elige por MAE de backtest y se publica solo si gana **≥ 2 %** al modelo actual en backtest **y**
  en test 2025, mejora a la persistencia (MASE < 0,95), no aleja la cobertura de 0,80 más que el modelo actual y puede
  pronosticar ≥ 75 % de los mismos días. El test 2025 actúa así como filtro: sus números son algo optimistas.
- **Si falta un dato**: se usa el siguiente candidato que también pasó; si ninguno, el modelo de solo nivel propio. Cada
  cifra publicada guarda `model_id` e `inputs` (qué usó). Un candidato tampoco se usa si el nivel de hoy (o el de una
  fuente) queda fuera de lo visto hasta 2025 ± 10 % del rango.

### Antes y después (generado desde `evaluation-exog/*.json`)

<!-- BEGIN GENERATED: exog-results -->
#### Fuerte Olimpo (`dmh-2000086010`)

Test 2025, mismos días para ambos. «Antes» = modelo actual (solo nivel propio; persistencia donde no hay). «Después» = modelo adoptado en ese plazo, o el mejor candidato por backtest marcado «no se adopta».

| h | MAE antes (m) | MASE antes | Cobertura antes | Candidato | MAE después (m) | MASE después | Cobertura después | Se adopta |
|---|---|---|---|---|---|---|---|---|
| 1 | 0,019 | 0,70 | 0,71 | `ridge+propio` | 0,019 | 0,69 | 0,75 | no se adopta |
| 3 | 0,049 | 0,64 | 0,73 | `ridge+propio` | 0,047 | 0,61 | 0,74 | no se adopta |
| 7 | 0,108 | 0,65 | 0,70 | `ridge+propio` | 0,105 | 0,63 | 0,72 | sí |
| 14 | 0,246 | 0,77 | 0,71 | `ridge_diff+ana` | 0,232 | 0,72 | 0,74 | sí |

MAE de test 2025 (m) del mejor modelo de cada grupo de predictores (elegido por backtest):

| Grupo | h1 | h3 | h7 | h14 |
|---|---|---|---|---|
| propio | 0,019 | 0,047 | 0,105 | 0,213 |
| ana | 0,022 | 0,050 | 0,126 | 0,188 |
| ana_gf | 0,021 | 0,050 | 0,118 | 0,195 |
| abajo | 0,018 | 0,040 | 0,110 | 0,153 |
| parana | 0,022 | 0,050 | 0,120 | 0,194 |
| todo | 0,019 | 0,041 | 0,108 | 0,156 |
| modelo actual | 0,019 | 0,049 | 0,108 | 0,246 |

Rezago físico hallado por correlación cruzada (solo datos anteriores a 2022-09):

Ladário (Brasil): 14 d (r = 0,99); Porto Murtinho (Brasil): 12 d (r = 0,45); caudal modelado GloFAS: 11 d (r = 0,13); Puerto Pilcomayo (Argentina): 9 d (r = 0,19); Formosa (Argentina): 30 d (r = 0,21); Corrientes (río Paraná): 6 d (r = 0,00); Itá Ibaté (río Paraná): 7 d (r = -0,01).

Control en la crecida actual (diciembre 2026, solo informativo, pocos casos): h7: MAE 0,75 m (persistencia 0,52 m, n = 15); h14: MAE 0,87 m (persistencia 0,93 m, n = 4).

#### Vallemi (`dmh-2000086088`)

Test 2025, mismos días para ambos. «Antes» = modelo actual (solo nivel propio; persistencia donde no hay). «Después» = modelo adoptado en ese plazo, o el mejor candidato por backtest marcado «no se adopta».

| h | MAE antes (m) | MASE antes | Cobertura antes | Candidato | MAE después (m) | MASE después | Cobertura después | Se adopta |
|---|---|---|---|---|---|---|---|---|
| 1 | 0,017 | 0,62 | 0,77 | `hgb_diff+propio` | 0,017 | 0,60 | 0,75 | sí |
| 3 | 0,052 | 0,65 | 0,72 | `hgb_diff+propio` | 0,048 | 0,61 | 0,74 | sí |
| 7 | 0,129 | 0,72 | 0,65 | `ridge+dmh_ana` | 0,122 | 0,69 | 0,71 | sí |
| 14 | 0,240 | 0,75 | 0,64 | `ridge+dmh_ana` | 0,234 | 0,73 | 0,68 | sí |

MAE de test 2025 (m) del mejor modelo de cada grupo de predictores (elegido por backtest):

| Grupo | h1 | h3 | h7 | h14 |
|---|---|---|---|---|
| propio | 0,017 | 0,048 | 0,118 | 0,219 |
| ana | 0,023 | 0,064 | 0,164 | 0,260 |
| ana_gf | 0,021 | 0,063 | 0,161 | 0,257 |
| abajo | 0,022 | 0,057 | 0,137 | 0,233 |
| parana | 0,021 | 0,063 | 0,161 | 0,249 |
| todo | 0,022 | 0,058 | 0,140 | 0,221 |
| dmh | 0,016 | 0,048 | 0,129 | 0,261 |
| dmh_ana | 0,016 | 0,048 | 0,122 | 0,234 |
| modelo actual | 0,017 | 0,052 | 0,129 | 0,240 |

Rezago físico hallado por correlación cruzada (solo datos anteriores a 2022-09):

Ladário (Brasil): 30 d (r = 0,44); Porto Murtinho (Brasil): 29 d (r = 0,97); caudal modelado GloFAS: 30 d (r = 0,28); Puerto Pilcomayo (Argentina): 24 d (r = 0,42); Formosa (Argentina): 23 d (r = 0,28); Corrientes (río Paraná): 25 d (r = 0,09); Itá Ibaté (río Paraná): 29 d (r = 0,06); Fuerte Olimpo: 0 d (r = 0,53).

Control en la crecida actual (diciembre 2026, solo informativo, pocos casos): h1: MAE 0,05 m (persistencia 0,05 m, n = 7); h3: MAE 0,10 m (persistencia 0,10 m, n = 5).

#### Concepción (`dmh-2000086134`)

Test 2025, mismos días para ambos. «Antes» = modelo actual (solo nivel propio; persistencia donde no hay). «Después» = modelo adoptado en ese plazo, o el mejor candidato por backtest marcado «no se adopta».

| h | MAE antes (m) | MASE antes | Cobertura antes | Candidato | MAE después (m) | MASE después | Cobertura después | Se adopta |
|---|---|---|---|---|---|---|---|---|
| 1 | 0,021 | 0,59 | 0,74 | `ridge+propio` | 0,020 | 0,57 | 0,74 | sí |
| 3 | 0,067 | 0,65 | 0,69 | `hgb_diff+dmh` | 0,049 | 0,48 | 0,73 | sí |
| 7 | 0,157 | 0,72 | 0,61 | `hgb_diff+dmh` | 0,128 | 0,59 | 0,74 | sí |
| 14 | 0,295 | 0,77 | 0,54 | `ridge+dmh_ana` | 0,271 | 0,71 | 0,63 | sí |

MAE de test 2025 (m) del mejor modelo de cada grupo de predictores (elegido por backtest):

| Grupo | h1 | h3 | h7 | h14 |
|---|---|---|---|---|
| propio | 0,020 | 0,062 | 0,160 | 0,329 |
| ana | 0,023 | 0,072 | 0,185 | 0,328 |
| ana_gf | 0,022 | 0,070 | 0,179 | 0,329 |
| abajo | 0,023 | 0,068 | 0,154 | 0,255 |
| parana | 0,022 | 0,070 | 0,168 | 0,328 |
| todo | 0,023 | 0,073 | 0,176 | 0,262 |
| dmh | 0,017 | 0,049 | 0,128 | 0,266 |
| dmh_ana | 0,017 | 0,046 | 0,117 | 0,271 |
| modelo actual | 0,021 | 0,067 | 0,157 | 0,295 |

Rezago físico hallado por correlación cruzada (solo datos anteriores a 2022-09):

Ladário (Brasil): 19 d (r = 0,43); Porto Murtinho (Brasil): 17 d (r = 0,93); caudal modelado GloFAS: 18 d (r = 0,26); Puerto Pilcomayo (Argentina): 12 d (r = 0,40); Formosa (Argentina): 11 d (r = 0,23); Corrientes (río Paraná): 12 d (r = 0,08); Itá Ibaté (río Paraná): 17 d (r = 0,05); Fuerte Olimpo: 0 d (r = 0,50); Vallemi: 2 d (r = 0,63).

Control en la crecida actual (diciembre 2026, solo informativo, pocos casos): h1: MAE 0,08 m (persistencia 0,15 m, n = 19).

#### Rosario (`dmh-2000086183`)

Test 2025, mismos días para ambos. «Antes» = modelo actual (solo nivel propio; persistencia donde no hay). «Después» = modelo adoptado en ese plazo, o el mejor candidato por backtest marcado «no se adopta».

| h | MAE antes (m) | MASE antes | Cobertura antes | Candidato | MAE después (m) | MASE después | Cobertura después | Se adopta |
|---|---|---|---|---|---|---|---|---|
| 1 | 0,024 | 0,59 | 0,75 | `ridge_diff+dmh` | 0,021 | 0,51 | 0,80 | sí |
| 3 | 0,070 | 0,60 | 0,73 | `ridge_diff+dmh` | 0,054 | 0,47 | 0,80 | sí |
| 7 | 0,188 | 0,74 | 0,67 | `ridge+ana_gf` | 0,150 | 0,59 | 0,74 | sí |
| 14 | 0,404 | 0,88 | 0,61 | `ridge+ana_gf` | 0,316 | 0,69 | 0,72 | sí |

MAE de test 2025 (m) del mejor modelo de cada grupo de predictores (elegido por backtest):

| Grupo | h1 | h3 | h7 | h14 |
|---|---|---|---|---|
| propio | 0,026 | 0,074 | 0,186 | 0,396 |
| ana | 0,024 | 0,065 | 0,154 | 0,323 |
| ana_gf | 0,024 | 0,063 | 0,150 | 0,316 |
| abajo | 0,026 | 0,073 | 0,164 | 0,328 |
| parana | 0,025 | 0,065 | 0,155 | 0,322 |
| todo | 0,027 | 0,071 | 0,169 | 0,332 |
| dmh | 0,021 | 0,054 | 0,140 | 0,302 |
| dmh_ana | 0,021 | 0,055 | 0,137 | 0,302 |
| modelo actual | 0,024 | 0,070 | 0,188 | 0,404 |

Rezago físico hallado por correlación cruzada (solo datos anteriores a 2022-09):

Ladário (Brasil): 3 d (r = 0,19); Porto Murtinho (Brasil): 3 d (r = 0,44); caudal modelado GloFAS: 4 d (r = 0,20); Puerto Pilcomayo (Argentina): 0 d (r = 0,78); Formosa (Argentina): 0 d (r = 0,54); Corrientes (río Paraná): 0 d (r = 0,20); Itá Ibaté (río Paraná): 4 d (r = 0,11); Fuerte Olimpo: 3 d (r = 0,42); Vallemi: 4 d (r = 0,49); Concepción: 1 d (r = 0,79).

Control en la crecida actual (diciembre 2026, solo informativo, pocos casos): h7: MAE 0,82 m (persistencia 1,03 m, n = 4); h14: MAE 1,71 m (persistencia 2,42 m, n = 4).

#### Villeta (`dmh-2000086211`)

Test 2025, mismos días para ambos. «Antes» = modelo actual (solo nivel propio; persistencia donde no hay). «Después» = modelo adoptado en ese plazo, o el mejor candidato por backtest marcado «no se adopta».

| h | MAE antes (m) | MASE antes | Cobertura antes | Candidato | MAE después (m) | MASE después | Cobertura después | Se adopta |
|---|---|---|---|---|---|---|---|---|
| 1 | 0,020 | 0,47 | 0,77 | `ridge_diff+dmh` | 0,016 | 0,38 | 0,81 | sí |
| 3 | 0,066 | 0,54 | 0,73 | `ridge_diff+dmh` | 0,050 | 0,41 | 0,79 | sí |
| 7 | 0,164 | 0,62 | 0,71 | `ridge+ana_gf` | 0,143 | 0,54 | 0,76 | sí |
| 14 | 0,360 | 0,76 | 0,66 | `ridge+parana` | 0,312 | 0,66 | 0,76 | sí |

MAE de test 2025 (m) del mejor modelo de cada grupo de predictores (elegido por backtest):

| Grupo | h1 | h3 | h7 | h14 |
|---|---|---|---|---|
| propio | 0,023 | 0,067 | 0,162 | 0,356 |
| ana | 0,021 | 0,062 | 0,145 | 0,316 |
| ana_gf | 0,021 | 0,060 | 0,143 | 0,308 |
| abajo | 0,024 | 0,067 | 0,149 | 0,311 |
| parana | 0,021 | 0,060 | 0,144 | 0,312 |
| todo | 0,024 | 0,066 | 0,152 | 0,310 |
| dmh | 0,016 | 0,050 | 0,135 | 0,324 |
| dmh_ana | 0,017 | 0,051 | 0,133 | 0,310 |
| modelo actual | 0,020 | 0,066 | 0,173 | 0,372 |

Rezago físico hallado por correlación cruzada (solo datos anteriores a 2022-09):

Ladário (Brasil): 4 d (r = 0,19); Porto Murtinho (Brasil): 4 d (r = 0,45); caudal modelado GloFAS: 5 d (r = 0,23); Puerto Pilcomayo (Argentina): 0 d (r = 0,90); Formosa (Argentina): 0 d (r = 0,66); Corrientes (río Paraná): 0 d (r = 0,21); Itá Ibaté (río Paraná): 5 d (r = 0,11); Fuerte Olimpo: 4 d (r = 0,44); Vallemi: 6 d (r = 0,49); Concepción: 3 d (r = 0,68); Rosario: 2 d (r = 0,86); Asunción: 0 d (r = 0,98).

Control en la crecida actual (diciembre 2026, solo informativo, pocos casos): h7: MAE 0,57 m (persistencia 1,35 m, n = 7); h14: MAE 1,69 m (persistencia 2,58 m, n = 5).

#### Asunción (`dmh-2000086218`)

Test 2025, mismos días para ambos. «Antes» = modelo actual (solo nivel propio; persistencia donde no hay). «Después» = modelo adoptado en ese plazo, o el mejor candidato por backtest marcado «no se adopta».

| h | MAE antes (m) | MASE antes | Cobertura antes | Candidato | MAE después (m) | MASE después | Cobertura después | Se adopta |
|---|---|---|---|---|---|---|---|---|
| 1 | 0,023 | 0,52 | 0,80 | `ridge_diff+dmh` | 0,019 | 0,44 | 0,80 | sí |
| 3 | 0,072 | 0,59 | 0,79 | `ridge_diff+dmh` | 0,057 | 0,47 | 0,79 | sí |
| 7 | 0,177 | 0,67 | 0,71 | `ridge+ana_gf` | 0,149 | 0,56 | 0,77 | sí |
| 14 | 0,386 | 0,82 | 0,72 | `ridge+ana_gf` | 0,318 | 0,67 | 0,78 | sí |

MAE de test 2025 (m) del mejor modelo de cada grupo de predictores (elegido por backtest):

| Grupo | h1 | h3 | h7 | h14 |
|---|---|---|---|---|
| propio | 0,025 | 0,071 | 0,166 | 0,359 |
| ana | 0,024 | 0,065 | 0,148 | 0,323 |
| ana_gf | 0,024 | 0,064 | 0,149 | 0,318 |
| abajo | 0,027 | 0,073 | 0,171 | 0,312 |
| parana | 0,024 | 0,067 | 0,155 | 0,324 |
| todo | 0,026 | 0,070 | 0,158 | 0,322 |
| dmh | 0,019 | 0,057 | 0,144 | 0,323 |
| dmh_ana | 0,019 | 0,058 | 0,143 | 0,319 |
| modelo actual | 0,023 | 0,072 | 0,189 | 0,411 |

Rezago físico hallado por correlación cruzada (solo datos anteriores a 2022-09):

Ladário (Brasil): 4 d (r = 0,19); Porto Murtinho (Brasil): 4 d (r = 0,45); caudal modelado GloFAS: 5 d (r = 0,23); Puerto Pilcomayo (Argentina): 0 d (r = 0,90); Formosa (Argentina): 0 d (r = 0,65); Corrientes (río Paraná): 0 d (r = 0,21); Itá Ibaté (río Paraná): 5 d (r = 0,11); Fuerte Olimpo: 4 d (r = 0,45); Vallemi: 6 d (r = 0,49); Concepción: 3 d (r = 0,71); Rosario: 1 d (r = 0,88).

Control en la crecida actual (diciembre 2026, solo informativo, pocos casos): h7: MAE 0,62 m (persistencia 1,55 m, n = 6); h14: MAE 1,81 m (persistencia 2,87 m, n = 4).
<!-- END GENERATED: exog-results -->

### Lo que no entró

- **Bahía Negra, Alberdi, Pilar, Isla Margarita**: la serie DMH no tiene lecturas en 2025, así que no hay test con qué
  medir ni como estación a pronosticar ni como predictor (Pilar y Alberdi como remanso tampoco).
- **Remanso del Paraná**: probado con Corrientes e Itá Ibaté; ver la fila `parana` de cada tabla (ayuda respecto de usar
  solo Brasil en algunos plazos, casi nunca más que GloFAS).
- **Lluvia**: probada con CHIRPS diario en la cuenca aportante Concepción–Asunción (bbox −59,0 −25,4 −55,5 −22,5; 2021+, con 6 días de atraso), sumada a DMH + ANA. No mejora de forma consistente: en Asunción el MAE de test pasa de 0,0195 a 0,0195 (1 d), 0,0575 a 0,0568 (3 d), 0,143 a 0,142 (7 d) y 0,319 a 0,327 (14 d), y en backtest empeora a plazos largos. No se publica ni se agrega descarga diaria. Las EMAS observadas no tienen historia suficiente para entrenar.
- **Estaciones automáticas DMH** (Jejuí, Aguaray, Ypané, Tebicuary, Ypacaraí): historia insuficiente. Entran solas a
  `evaluate exog` (grupo `automaticas`) cuando acumulan `eval_min_days` lecturas (365, en
  `pipelines/config/auto_stations.yml`); para publicarse necesitan además datos en el período de test, que habrá que
  actualizar entonces.
- **Ojo con la crecida actual**: la historia reciente (2021–2025) fue de aguas bajas. El control de diciembre 2026 tiene
  muy pocos casos; en Fuerte Olimpo el modelo adoptado viene errando más que la persistencia en esta crecida.
