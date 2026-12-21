# Perspectiva estacional del nivel del río en Asunción (S16) — EXPERIMENTAL

> **Experimental, no oficial, solo de referencia, puede fallar.** El modelo se reentrena cada día con los datos nuevos y va mejorando.
> Estimación informativa, no constituye una alerta oficial ni sustituye indicaciones de las autoridades.

Responde: «¿hasta dónde puede llegar o bajar el río en Asunción en los próximos meses?». Horizonte **mínimo** prometido: 31-03-2027;
horizonte **publicado**: hasta 200 días (≈ julio 2027, el alcance del ensamble GloFAS), configurable con `OUTLOOK_MIN_END` y
`OUTLOOK_MAX_DAYS`. A mayor plazo, mayor incertidumbre (ver «Resultados»). **No hay habilidad de pronóstico de lluvia a 3 meses.**

Artefactos (`data/published/v1/outlook/`, contratos en `contracts/`): `dmh-2000086218.json` (`outlook`), `.evaluation.json`
(`outlook-evaluation`), `.history.json` (`outlook-history`), `.reconstructed.json` (`reconstructed-series`). Código:
`pipelines/pronostica_pipelines/outlook/`. Paso diario: `python -m pronostica_pipelines forecast outlook` (en `ingest.yml`, falla suave).

## 1. Serie reconstruida (datos de entrenamiento)

Prioridad por día: **DMH observado** (`d`) → **proxy de Puerto Pilcomayo** (`p`) → prensa de calidad con cita verificada (`r`, solo si no hay nada más)
→ interpolación de huecos ≤ 5 días (`i`). Cada valor conserva su calidad y su incertidumbre (`sigma_m`). Nunca se toca `series/dmh-*.json`.

- Proxy: `Asunción(t) ≈ Pilcomayo(t+1) + offset`. El mejor rezago en el solapamiento 2021–2026 (1675 días) es **+1 día** (r = 0,9974; con rezago 0, r = 0,9965): el INA publica la última lectura del día, la DMH la de la mañana.
- Offset de la época DMH (2021+): **−0,574 m** (deriva −0,013 m/año), error del proxy (σ) **0,11 m**.
- Offset de la época histórica: **−0,386 m**, deducido de los extremos anuales ANNP 1980–2019 (40 años; media de máximo y mínimo). Salto de ≈ 0,19 m entre épocas, **origen desconocido** (cero de escala o cauce). Antes de 1980 se asume el mismo offset con σ = 0,19 m. Los extremos ANNP son una transcripción manual de un gráfico (sin segundo lector): el control contra ellos (error medio absoluto 0,08 m) **no es independiente**, porque fijaron el offset.
- Validación independiente contra prensa verificada (18 datos entre 2026-01 y 2026-12-05, donde el valor es proxy): error medio absoluto **0,14 m**, sesgo +0,12 m (el proxy sobrestima: el offset de 2026 parece más negativo, ≈ −0,67 m), máximo 0,69 m.
- Cobertura: 1910-01-02 → 2026-12-20, 40 189 días con valor de 42 722 (1841 DMH, 38 258 proxy, 90 interpolados, 0 prensa).

## 2. Modelos (cuantiles p10/p50/p90 del nivel a h días)

Todos se entrenan por época del año (origen en el mes M ⇒ filas con ≤ 45 días de diferencia) y **solo con filas cuyo objetivo cae antes del origen** (el test del backtest verifica que modificar el futuro no cambia la predicción).

| Modelo | Qué es |
|---|---|
| `persist` (base) | nivel de hoy; banda con los cambios históricos de cualquier época |
| `clim` (base) | nivel típico de esa fecha, sin mirar el nivel actual |
| `clim_change` (base) | nivel de hoy + cambio típico de la temporada |
| `analog` | 20 años con nivel, subida de 30 días y fecha parecidos (uno por año); cuantiles de lo que pasó después |
| `ridge_loc` | regresión ridge del cambio con nivel y variaciones a 7/30/90 días del propio río; residuos fuera de muestra (validación cruzada por años) |
| `ridge_up` | `ridge_loc` + Ladário y Porto Murtinho (nivel y variaciones; escalas ANA propias) |
| `ridge_glofas` | `ridge_loc` + ln(caudal GloFAS de Asunción **de hoy**), disponible desde 1997 |

Los rasgos se recortan al rango visto en el entrenamiento (sin extrapolar). Si el estado de hoy supera el percentil 99 de esa época del año (hoy ocurre: 8,26 m contra p99 = 6,78 m; subida de 30 días 6,46 m contra 3,1 m), la banda se ensancha con la de los años análogos y se marca `extrapolation.flag`.

**Calibración (CQR):** por modelo y horizonte, margen = cuantil 80 % de `max(p10 − y, y − p90)` en orígenes nov–ene desde 1990; la banda final es `[p10 − δ, p90 + δ]`. El empalme entre horizontes con modelos distintos se suaviza con una media móvil de 15 días.

**GloFAS:** el *cambio futuro* de caudal (ensamble) **no entra en las bandas**: usando incluso el cambio futuro del reanálisis como «bola de cristal», el error no mejora (30 d: 0,798 → 0,786 m; 60 d: 1,087 → 1,098; 90 d: 1,225 → 1,230), y no existe archivo de pronósticos pasados para validar el ensamble. Sí aporta el *estado de hoy* (`ridge_glofas`). Se publica la señal del ensamble solo como información. Nunca se convierte caudal a metros (mapeo pobre, ver `data-sources/glofas.md`).

## 3. Protocolo de backtest

Rolling-origin en bloques de 5 años desde 1945: el entrenamiento de cada bloque usa solo orígenes con objetivo anterior al bloque. Orígenes cada 3 días en oct–mar. Métricas: MAE de la mediana, pérdida *pinball* media sobre p10/p50/p90 (≈ CRPS aproximado), cobertura de p10–p90 (objetivo 80 %). Selección por horizonte con orígenes nov–ene **comunes a todos los modelos**: se elige la mejor línea base, salvo que un candidato la supere ≥ 2 % en 2010–2017 (`seleccion`) y no la empeore en 2018–2026 (`confirmacion`). Los periodos `larga` (1945–2009) excluyen GloFAS (empieza en 1997).

## 4. Resultados (origen nov–ene, MAE de la mediana en m; cobertura con margen CQR)

Período 2018–2026 (`confirmacion`, n = 256 orígenes por horizonte, autocorrelacionados: pocas temporadas independientes) y 1945–2009 (`larga`):

| Horizonte | Modelo elegido | MAE 2018–26 | Persistencia | Clima | Cobertura 10–90 % 2018–26 (cal.) | MAE 1945–2009 (pers. / clima) | Cobertura 1945–2009 |
|---|---|---|---|---|---|---|---|
| 7 d | ridge_glofas | 0,32 | 0,35 | 1,78 | 77 % | — | — |
| 14 d | ridge_glofas | 0,56 | 0,59 | 1,73 | 85 % | — | — |
| 30 d | ridge_loc | 0,82 | 0,92 | 1,62 | 86 % | 0,85 (0,90 / 1,34) | 79 % |
| 60 d | analog | 1,23 | 1,36 | 1,66 | 72 % | 0,99 (1,15 / 1,28) | 79 % |
| 90 d | ridge_loc | 1,36 | 1,57 | 1,78 | 73 % | 1,00 (1,24 / 1,19) | 80 % |
| 100 d | ridge_loc | 1,36 | 1,59 | 1,77 | 75 % | 1,02 (1,26 / 1,19) | 80 % |
| 130 d | ridge_loc | 1,46 | 1,60 | 1,91 | 54 % | 1,09 (1,45 / 1,21) | 80 % |
| 150 d | ridge_loc | 1,47 | 1,61 | 1,96 | 51 % | 1,16 (1,59 / 1,29) | 80 % |
| 175 d | clim (nada la supera) | 1,97 | 1,55 | 1,97 | 41 % | 1,38 (1,69 / 1,38) | 78 % |
| 200 d | clim (nada la supera) | 2,07 | 1,38 | 2,07 | 46 % | 1,47 (1,67 / 1,47) | 79 % |

Lectura honesta:
- Hasta ≈ 100 días los modelos mejoran 10–25 % a la persistencia y a la climatología, en ambos periodos. A 7–21 días el caudal GloFAS de hoy aporta algo en 2018–2026.
- Más allá de ≈ 110 días la ventaja se diluye y en 2018–2026 (años de crecidas extremas) la persistencia o el cambio climatológico **ganan** a los modelos elegidos con 2010–2017, y las bandas cubren solo 40–55 %: son demasiado angostas para el régimen reciente. Por eso a partir de 110 días se rotulan «más incierto». A 175–200 días se publica la banda climatológica (`clim`) porque nada la supera en el periodo largo.
- La cobertura sin calibrar de la banda (columnas `coverage` de la evaluación) es 50–85 % según horizonte y periodo; el margen CQR la lleva a ≈ 80 % en 1945–2009 pero no corrige el cambio de régimen de 2018+ (el margen de `confirmacion` sale de orígenes ≤ 2017, holdout honesto).
- La selección usa pocos años independientes (8 de selección, 9 de confirmación) con muchos modelos: hay sobreajuste de la elección; las diferencias entre modelos vecinos son pequeñas frente al ancho de la banda.

## 5. Perspectiva de hoy (origen 2026-12-20, nivel 8,26 m)

Mediana y banda 10–90 % publicadas (ver `outlook/dmh-2000086218.json`): **31-01-2027: 6,08 m (4,82–8,52)**, **28-02-2027: 6,61 m (5,05–8,38)**, **31-03-2027: 4,82 m (3,36–8,34)**; 30-04: 5,10 (3,47–8,90); 31-05: 4,60 (2,67–9,56); 30-06: 3,80 (1,53–9,13). La banda superior incluye el escenario de que el río siga alto (el máximo histórico es 9,01 m, 1983). Los modelos discrepan hasta ≈ 1,5 m (años análogos más altos; regresiones más bajas).

## 6. Reentrenamiento diario y verificación

`forecast outlook` rehace la reconstrucción, repite el backtest completo y reajusta con todos los datos (≈ 1–2 min). Archiva el pronóstico del día en `outlook/*.history.json` (una corrida por fecha de origen) y lo compara con lo observado por la DMH (`d`) cuando llega cada fecha objetivo: error medio, sesgo y cobertura por horizonte. La web muestra «actualizado hoy con N días de datos» y el error acumulado a 7 días desde el inicio de la verificación (arranca el 2026-12-20; hasta tener pronósticos maduros se cita el MAE del backtest).

## 7. Limitaciones

- Sin pronóstico de lluvia: el modelo no sabe cuánto va a llover; solo sabe en qué estado está el río/cuenca y qué pasó en años parecidos.
- Cambios de régimen (cauce, cero de escala, clima): el offset del proxy cambió ≈ 0,19 m entre épocas; los niveles de décadas distintas no son exactamente comparables (σ del proxy ≥ 0,11 m; 0,19 m antes de 1980).
- Estado actual fuera de lo visto (p99): la incertidumbre real excede la del backtest.
- Diferencias de datum entre estaciones (Ladário y Porto Murtinho usan su cero ANA; solo entran como rasgos).
- La banda no es una probabilidad garantizada; cobertura reportada arriba.
- Solo Asunción (estación DMH con serie larga vía Pilcomayo). Para otras estaciones DMH no hay proxy equivalente: no se publican perspectivas (pendiente: relación con Asunción).

## S20 — lluvia de la cuenca alta como rasgo candidato (evaluado, NO integrado)

**Pregunta:** ¿mejora la perspectiva incorporar la lluvia areal de la cuenca alta del río Paraguay (Pantanal, aguas arriba de Ladário)?

**Rasgo.** CHIRPS v3.0 *mensual* (`monthly/global/tifs/chirps-v3.0.AAAA.MM.tif`, 1981-01 → 2026-11, 551 meses, lectura por ventana HTTP-range), media simple de las
celdas de 0,05° dentro de un **bbox documentado y aproximado** lon −59,5…−54,5, lat −19,0…−14,0 (la Bacia do Alto Paraguai/Pantanal ocupa ~14–23° S y 55–60° O según
Embrapa/ANA; se corta a la latitud de Ladário ≈ 19° S). **No es un polígono hidrográfico** (no se usó HydroBASINS) e incluye algo de terreno fuera de la cuenca.
Rasgos por origen (solo meses completos anteriores al mes del origen, porque el producto final llega ~2 semanas tarde): `rain1` (último mes) y `rain3` (suma de 3 meses).
Se probó mensual y no diario porque el diario 1981–hoy son ~16 000 archivos; el mensual son 551.

**Protocolo.** El mismo backtest rolling-origin (bloques de 5 años, orígenes cada 3 días, entrenamiento solo con objetivos anteriores al bloque), orígenes de nov–ene comunes a los
cinco modelos comparados: `ridge_loc`, `ridge_loc_rain`, `ridge_up`, `ridge_up_rain`, `clim_change`. Los modelos con lluvia entrenan solo desde 1981 (sin lluvia no hay rasgo), los otros desde 1945:
parte de la diferencia puede deberse al período de entrenamiento. Comando: `python -m pronostica_pipelines analyze outlook-rain --out docs/methodology/outlook-rain-backtest.json`.

**Resultados** (pérdida pinball media en m — menor es mejor — / cobertura p10–p90, objetivo 0,80; n = orígenes comunes):

| Periodo | h (días) | n | ridge_up | ridge_up + lluvia | ridge_loc | ridge_loc + lluvia |
|---|---|---|---|---|---|---|
| selección 2010–17 | 30 | 207 | 0,331 | **0,319** | 0,325 | 0,336 |
| selección | 60 | 208 | 0,414 | **0,392** | 0,403 | 0,417 |
| selección | 90 | 208 | 0,409 | 0,409 | **0,392** | 0,407 |
| selección | 100 | 208 | **0,404** | 0,409 | **0,386** | 0,403 |
| confirmación 2018–26 | 30 | 256 | **0,254** | **0,254** | 0,269 | 0,277 |
| confirmación | 60 | 256 | 0,367 | **0,354** | 0,372 | 0,387 |
| confirmación | 90 | 256 | 0,406 | **0,396** | 0,425 | **0,413** |
| confirmación | 100 | 256 | 0,409 | **0,396** | 0,423 | **0,398** |

(En confirmación `ridge_up` y `ridge_up_rain` son los mejores en 30–60 d; ver el JSON completo con MAE y cobertura.)

**Decisión: no se incorpora al pronóstico diario.** La lluvia mejora `ridge_up` a 30–60 días (−3,6 % y −5,3 % en selección; −3,5 % a 60 días en confirmación), no lo mejora a 90 días
en selección y lo empeora a 100 (+1,2 %); con `ridge_loc` empeora en selección en los cuatro horizontes. El mejor modelo de selección a 90–100 días sigue siendo `ridge_loc` sin lluvia.
Con ~200 orígenes de 8 temporadas muy autocorrelacionados (en la práctica, 8 años), las diferencias de 2–5 % no son distinguibles del azar; y la regla del proyecto exige que un candidato supere ≥ 2 % en selección
y no empeore en confirmación frente a la mejor alternativa. El código (`outlook/rainfeat.py`, modelos `ridge_*_rain` en `models.py`) queda como análisis reproducible: **no entra en `MODELS` ni en `forecast outlook`**.
Se reevaluará cuando haya más temporadas. No se agrega pronóstico de lluvia estacional: no hay uno gratuito, documentado y evaluable con histórico comparable.
