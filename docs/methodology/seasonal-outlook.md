# Perspectiva estacional del nivel del río en Asunción (S16) — EXPERIMENTAL

**Idioma / Language:** [Español](seasonal-outlook.md) · [English](seasonal-outlook.en.md)

> **Experimental, no oficial, solo de referencia, puede fallar.** El modelo se reentrena cada día con los datos nuevos y va mejorando.
> Estimación informativa, no constituye una alerta oficial ni sustituye indicaciones de las autoridades.

Responde: «¿hasta dónde puede llegar o bajar el río en Asunción en los próximos meses?». Horizonte objetivo: 31-03-2027 (sujeto a la regla de publicación: ver «la banda tiene que haber sido confiable»);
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
- (S27) Las otras estaciones del río Paraguay tienen su perspectiva con reconstrucción por regresión (ver la sección S27 al final); sus historias son menos firmes que la de Asunción.

## Regla de publicación: hasta dónde y con qué confianza (todas las estaciones, desde 2026-12-24)

Un rango 10–90 % que en la práctica acierta 45 % o 60 % de las veces engaña si no se avisa. Reglas:

1. El margen de calibración (CQR) sale **solo de orígenes 2010–2017** (si no alcanzan, 1990–2017). `confirmacion` (2018+) nunca calibra, y la banda publicada usa ese mismo margen: es la banda que se evaluó.
2. Para cada plazo se mide la cobertura p10–p90 del modelo que **realmente se usa hoy** en `confirmacion` (nov–ene).
3. **Retenida** (con el motivo en lenguaje simple) si el primer plazo (7 días) cubre menos del 70 %, o si ningún plazo es a la vez confiable (≥ 70 %) y mejor que la línea base.
4. Si no, se publica **hasta el último plazo que cumple ambas cosas** (cobertura ≥ 70 % y le gana a la referencia), sin pasar el máximo (200 días; 45 en el Paraná).
5. Los tramos intermedios con cobertura < 70 % se publican **marcados** (`low_confidence_ranges`: `from`, `to`, `coverage`, `low_confidence: true`). Un día entre dos plazos de la grilla se marca si cualquiera de los dos falla. La web muestra: «Menos confiable: en las pruebas con años pasados, el rango acertó X de cada 10 veces (debería ser 8)», con X redondeado hacia abajo, en /me-llega-el-agua (respuesta y cabecera del mapa; la tira de días llega a 14 días, antes de que empiece la perspectiva), /escenarios, /pronostico, la ficha de estación y la imagen/GIF/video exportados.

Decisión del dueño (2026-12-24): Asunción se publica hasta 110 días con el aviso, en vez de cortarse en el primer plazo que falla. `minimum_end` en el artefacto es `min(31-03-2027, target_end)`. Las secciones de resultados anteriores (S16, S27) describen la evaluación de su fecha; el estado vigente es este (corrida con origen 2026-12-23):

| Estación | Publicado | Tramos «menos confiables» (cobertura peor del tramo) |
|---|---|---|
| Asunción | hasta 110 d (2027-04-12) | 22-02 a 22-03 (64.5 %) |
| Bahía Negra | retenida: Hoy faltan datos que necesita el método elegido, y el método de reemplazo no fue confiable en las pruebas con años recientes. | — |
| Fuerte Olimpo | hasta 60 d (2027-02-21) | — |
| Vallemí | hasta 14 d (2027-01-06) | — |
| Concepción | hasta 100 d (2027-04-02) | — |
| Rosario | hasta 100 d (2027-04-02) | — |
| Villeta | hasta 110 d (2027-04-12) | 22-02 a 22-03 (65.2 %) |
| Alberdi | hasta 130 d (2027-05-02) | 07-01 a 21-01 (69.7 %); 23-01 a 22-03 (64.6 %) |
| Pilar | retenida: Hoy faltan datos que necesita el método elegido, y el método de reemplazo no fue confiable en las pruebas con años recientes. | — |
| Ciudad del Este (Paraná) | retenida: El rango de incertidumbre no fue confiable en las pruebas con años recientes: a 7 días ya incluyó lo que pasó menos del 70 % de las veces. | — |
| Ayolas (Paraná) | retenida: En las pruebas con años pasados ningún modelo le gana a la referencia simple (climatología o persistencia) en los plazos con un rango confiable. | — |
| Itá Corá (Paraná) | retenida: En las pruebas con años pasados ningún modelo le gana a la referencia simple (climatología o persistencia) en los plazos con un rango confiable. | — |
| Itá Pirú (Paraná) | retenida: En las pruebas con años pasados ningún modelo le gana a la referencia simple (climatología o persistencia) en los plazos con un rango confiable. | — |
| Encarnación (Paraná) | retenida: Está en el embalse de Yacyretá: el nivel lo fija la represa y casi no varía (cerca de 10 m), así que no hay nada que pronosticar. | — |
| Salto del Guairá (Paraná) | retenida: Está en el embalse de Itaipú: el nivel lo fija la operación de la represa, no el río. | — |

Notas: el corte del 70 % es estricto (un 69,7 % va marcado). Si hoy faltan datos que necesita el modelo elegido, se evalúa la línea base que lo reemplaza; si a 7 días esa no llega al 70 %, la estación queda retenida hasta que lleguen los datos (hoy Bahía Negra y Pilar). Como una línea base no «le gana a la referencia», los plazos atendidos por el reemplazo no extienden el horizonte: hoy varios modelos piden el nivel de hace 90 días y cae en un hueco de Ladário (ANA), lo que acorta Vallemí (14 días) y Fuerte Olimpo (60 días). El horizonte puede cambiar de un día a otro por esto. El perfil del agua usa el nivel de cada estación vecina sin aviso propio: el aviso de la respuesta ciudadana es el de Asunción.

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

## S27 — perspectiva de las otras estaciones del río Paraguay

Además de Asunción se publica la perspectiva de **Bahía Negra, Fuerte Olimpo, Vallemí, Concepción, Rosario, Villeta, Alberdi y Pilar**
(`outlook/{estación}.json` + `.evaluation.json` + `.history.json` + `.reconstructed.json`, mismos contratos; se extendió `outlook` con
`station_name` y `reconstruction`, y `reconstructed-series.method` con `kind`, `intercept_m`, `candidates`, `extension`). Isla Margarita no tiene
punto GloFAS configurado: no se publica. Código: `outlook/stations.py` (configuración, elección del proxy,
reconstrucción) y `outlook/run.py` (`run_station`, `run_all`). `forecast outlook` corre las 9 estaciones (Asunción primero, porque otras la usan
como proxy candidato); si una falla o se retiene, las demás siguen (falla suave por estación). `forecast outlook --station <id>` corre una sola.
Tiempo real medido en una PC de escritorio: **≈ 70–105 s por estación, 10,5–16 min las 9** (la mayor parte es el backtest rolling-origin).

### Cómo se reconstruye la historia de cada estación

Solo Asunción tiene extremos anuales (ANNP 1980–2019) y prensa para fijar el offset de Puerto Pilcomayo; las demás tienen **solo las lecturas DMH de 2021 en adelante**
(Bahía Negra 896 días, Pilar 1113, Alberdi 1473, Fuerte Olimpo 1811, resto ≈ 1840). Entonces:

1. **Candidatos** (series largas publicadas): INA Puerto Pilcomayo (1910+), INA Formosa (2006+), ANA Ladário (1900+), ANA Porto Murtinho (1939+) y la reconstrucción de Asunción (1910+).
2. Para cada candidato y cada rezago de −30 a +60 días se ajusta `DMH(t) ≈ a + b·proxy(t + rezago)` en el solapamiento (mínimo 300 días). Un rezago positivo usa el
   futuro del proxy: es legítimo **solo porque reconstruye el pasado**; el modelo de pronóstico nunca ve ese dato.
3. **Se elige por el error fuera de muestra** (validación cruzada dejando un año afuera, no por r en la muestra). Entre los candidatos a ≤ 10 % del mejor σ se prefiere el de historia más larga.
   Se exige r ≥ 0,90; si no, la perspectiva se retiene con el motivo.
4. **Extensión hacia atrás:** si el proxy elegido empieza tarde (Formosa 2006 para Alberdi y Pilar), el tramo anterior se completa con el mejor candidato de historia más larga con r ≥ 0,85
   (Pilcomayo), con **su propio σ, mayor**. Es peor: el backtest anterior a 2006 de esas dos estaciones mide contra un objetivo más ruidoso.
5. **Incertidumbre** `σ`: la validación cruzada del proxy (`sigma_new`) desde 2021 y, antes de 2021, `√(σ² + 0,20²)`: el 0,20 m es el cambio de época (cero de escala o cauce) que se midió en
   Asunción (≈ 0,18 m) y que aquí **no se puede verificar** (sin extremos anuales independientes). Son supuestos, no mediciones.
6. La serie observada (`d`) siempre tiene prioridad; `DMH` nunca se modifica.

| Estación | Proxy elegido | Rezago (d) | r | σ 2021+ / antes (m) | Historia desde | Extensión previa | Días con dato |
|---|---|---|---|---|---|---|---|
| Asunción (ref.) | INA Puerto Pilcomayo | −1 | 0,998 | 0,11 / 0,11 | 1910 | — | 40 192 |
| Bahía Negra | ANA Ladário | −6 | 0,937 | 0,29 / 0,35 | 1900 | — | 46 276 |
| Fuerte Olimpo | ANA Porto Murtinho | −5 | 0,975 | 0,31 / 0,37 | 1900 | Ladário (r 0,91, σ 0,52) antes de 1939 | 46 283 |
| Vallemí | ANA Porto Murtinho | 0 | 0,977 | 0,30 / 0,36 | 1939 | — | 31 651 |
| Concepción | ANA Porto Murtinho | 0 | 0,946 | 0,38 / 0,43 | 1909 | Asunción (r 0,93, σ 0,53) antes de 1939 | 41 208 |
| Rosario | Reconstrucción de Asunción | +2 | 0,980 | 0,29 / 0,36 | 1909 | — | 40 194 |
| Villeta | Reconstrucción de Asunción | 0 | 0,997 | 0,13 / 0,24 | 1910 | — | 40 192 |
| Alberdi | INA Formosa | 0 | 0,992 | 0,31 / 0,37 | 1910 | Pilcomayo (r 0,93, σ 0,71) antes de 2006 | 40 188 |
| Pilar | INA Formosa | +1 | 0,985 | 0,30 / 0,36 | 1910 | Pilcomayo (r 0,88, σ 0,82) antes de 2006 | 40 175 |

Rezago negativo = el proxy va por delante (aguas arriba): `Bahía Negra(t) ≈ Ladário(t − 6)`. Para Fuerte Olimpo el mejor candidato es Porto Murtinho (aguas abajo) con −5 días:
el río es tan plano y de onda tan lenta que el ajuste de niveles diarios lo prefiere; es un resultado de los datos (σ fuera de muestra 0,31 m contra 0,52 m de Ladário), no una relación causal.
La serie larga de **Villeta es la de Asunción reescalada (pendiente 1,009)**: su habilidad no es independiente de la de Asunción. Rosario también depende de la reconstrucción de Asunción.

### Resultados por estación (backtest rolling-origin, mismos protocolo, selección y calibración CQR que Asunción)

MAE de la mediana en 2018–2026, orígenes nov–ene, en metros: **modelo elegido / si el río se quedara igual (persistencia) / clima típico**; y cobertura de la banda 10–90 % con margen CQR (objetivo 80 %).

| Estación | 7 días | 30 días | 90 días |
|---|---|---|---|
| Asunción | ridge_glofas: 0,32 / 0,35 / 1,78 · 77 % | ridge_loc: 0,81 / 0,91 / 1,62 · 86 % | ridge_loc: 1,36 / 1,57 / 1,78 · 73 % |
| Bahía Negra | ridge_up: 0,08 / 0,12 / 0,90 · **45 %** | ridge_up: 0,22 / 0,37 / 0,85 · **57 %** | ridge_up: 0,48 / 0,95 / 0,86 · 79 % |
| Fuerte Olimpo | ridge_up: 0,10 / 0,14 / 1,25 · 73 % | ridge_up: 0,32 / 0,41 / 1,12 · 91 % | ridge_loc: 0,80 / 1,10 / 1,24 · 84 % |
| Vallemí | ridge_up: 0,14 / 0,15 / 1,17 · 89 % | ridge_loc: 0,41 / 0,40 / 1,08 · 89 % | ridge_loc: 0,85 / 1,07 / 1,24 · 76 % |
| Concepción | analog: 0,20 / 0,20 / 1,23 · 76 % | analog: 0,45 / 0,48 / 1,16 · 74 % | ridge_loc: 0,99 / 1,10 / 1,41 · 81 % |
| Rosario | ridge_glofas: 0,31 / 0,33 / 1,63 · 75 % | ridge_loc: 0,69 / 0,78 / 1,44 · 88 % | ridge_loc: 1,19 / 1,34 / 1,59 · 76 % |
| Villeta | ridge_glofas: 0,32 / 0,35 / 1,78 · 77 % | ridge_loc: 0,82 / 0,93 / 1,63 · 85 % | ridge_loc: 1,39 / 1,61 / 1,79 · 73 % |
| Alberdi | ridge_up: 0,32 / 0,41 / 2,01 · 79 % | ridge_up: 1,06 / 1,28 / 1,84 · 78 % | ridge_loc: 1,53 / 2,12 / 1,72 · 70 % |
| Pilar | ridge_up: 0,31 / 0,40 / 1,83 · 75 % | clim_change: 1,19 / 1,18 / 1,64 · 70 % | ridge_loc: 1,35 / 1,96 / 1,47 · 76 % |

Lectura honesta:

- **Aguas arriba (Bahía Negra, Fuerte Olimpo)** es donde mejor funciona: los niveles de Ladário y Porto Murtinho llegan días antes y bajan el error a 30 y 90 días a menos de la mitad de la persistencia (Bahía Negra 90 d: 0,48 contra 0,95 m). **Pero la banda de Bahía Negra
  a 7 y 30 días cubre solo 45 % y 57 %** (margen calibrado con errores muy chicos que luego no se sostienen en 2018–2026): no confiar en esa banda corta; está en `evaluation.json`.
- **Vallemí y Concepción a 7–30 días: sin ganancia sobre persistir** (el modelo elegido empata con la persistencia; la regla de selección eligió un candidato por ≥ 2 % de pérdida pinball, no por MAE). A 90 días sí mejoran sobre persistencia y clima.
- **Pilar a 30 días:** gana la línea base (cambio climatológico), nada la superó: así se publica.
- **A 90 días todas las estaciones** le ganan a la persistencia y, salvo Bahía Negra/Fuerte Olimpo (mucho), por poco al clima típico; la cobertura de la banda a ese plazo queda entre 70 % y 84 %.
- En todas hoy el estado actual está fuera de lo visto para la época (p99): se ensancha la banda con los años análogos (`extrapolation.flag`).
- Ninguna estación se retuvo por reconstrucción pobre (todas r ≥ 0,93). Si mañana alguna lo hiciera, se publica `status: withheld` con el motivo.
- Tamaño publicado: ≈ 4 MB en `outlook/`. La reconstrucción de Asunción se publica entera (es proxy candidato de otras); las de las demás estaciones solo **desde 2020-01-01** (≈ 90 KB cada una; `method.published_from`): `period` y `coverage` describen la serie completa usada en el backtest, que se reproduce con los proxies publicados y `method`.
- Todas las verificaciones en vivo (`history.verification`) empiezan desde cero para estas 8 estaciones: se archivan desde la primera corrida (2026-12-23).

## S29: río Paraná (experimental, no oficial)

El Paraná está **regulado por las represas de Itaipú y Yacyretá**: su nivel aguas abajo depende de cuánta agua se turbina y se vierte, y eso no se conoce de antemano.

- Proxies propios: escalas argentinas del INA (Puerto Iguazú, Posadas, Ituzaingó, Itá Ibaté, Itatí, Paso de la Patria, Corrientes) **desde 1995** (con las represas en operación; antes es otro régimen).
- Sin GloFAS (el modelo global no representa la operación de las represas) y sin los rasgos de Ladário/Porto Murtinho.
- Horizonte máximo 45 días; requiere r ≥ 0,90 y la regla de publicación de arriba.
- Corre una vez al día (`forecast outlook --river parana --once-a-day`, ≈ 1 min).

**Resultado al 2026-12-24: las 6 estaciones quedan retenidas** (tabla de arriba). Ciudad del Este, Encarnación y Salto del Guairá fallan la cobertura ya a 7 días; en Ayolas, Itá Corá e Itá Pirú ningún plazo es a la vez confiable y mejor que la persistencia. La web muestra el nivel de hoy, la tendencia, la escala argentina vecina y el motivo. Encarnación está en el embalse de Yacyretá (nivel casi constante, ≈ 10 m; la serie DMH además tiene 46 días que difieren más de 0,5 m de Posadas) y Salto del Guairá en el de Itaipú.

## S34 — retadores con estaciones DMH aguas arriba y río Paraná

Se agregaron dos candidatos: `ridge_up_dmh` (Ladário, Porto Murtinho y las dos estaciones DMH inmediatamente aguas
arriba, como series reconstruidas) y `ridge_up_pn` (Ladário, Porto Murtinho, Corrientes e Itá Ibaté: remanso del
Paraná). La regla de selección y la de cobertura no cambian; además, un retador **reemplaza lo elegido solo si su pérdida
pinball es ≥ 2 % menor sobre los mismos orígenes nov–ene en `seleccion` (2010–2017) y en `confirmacion` (2018+)** sin
perder cobertura. Los modelos anteriores y sus métricas no se tocan.

Resultado (origen 2026-12-27): `ridge_up_pn` quedó elegido solo donde muestra la tabla; `ridge_up_dmh` no quedó en ningún
plazo (la reconstrucción DMH aporta poco porque antes de 2021 sale de los mismos proxies de Brasil). Pilar sigue retenida.
MAE (m) / cobertura en `confirmacion`, nov–ene:

| Estación | Plazo (d) | Antes | Después |
|---|---|---|---|
| Asunción | 7 | `ridge_glofas` 0,32 / 0,77 | `ridge_up_pn` 0,31 / 0,78 |
| Villeta | 7 | `ridge_glofas` 0,32 / 0,77 | `ridge_up_pn` 0,30 / 0,78 |
| Alberdi | 14 | `ridge_up` 0,63 / 0,74 | `ridge_up_pn` 0,64 / 0,73 |
| Alberdi | 21 | `clim_change` 1,02 / 0,70 | `ridge_up_pn` 0,89 / 0,74 |
| Pilar | 21 | `clim_change` 0,95 / 0,68 | `ridge_up_pn` 0,82 / 0,73 |
