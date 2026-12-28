# Escenarios hipotéticos de nivel del agua (screening topográfico)

**Idioma / Language:** [Español](flood-simulation.md) · [English](flood-simulation.en.md)

> **S31 (2026-12-24):** Concepción, Alberdi y Pilar se activaron y hay un corredor de 90 m: ver la sección «S31» al final (reemplaza las retiradas de S28).
>
> **S24 (2026-12-23):** el terreno, el perfil del río, la calibración y las calles cambiaron; leé primero la sección «S24» al final. El resto del documento describe el método base (priority-flood) y los supuestos de S11–S22.
>
> Estado: **Fase 0/1** del spec §10.4. Es un ejercicio de *screening* con relieve, no un mapa de inundación, un
> pronóstico ni un mapa de riesgo. Cualquier salida lleva el aviso fijo:
>
> «Escenario hipotético calculado solo con el relieve (DSM 30 m). No considera caudal, duración, diques,
> desagües ni edificios. No es una predicción ni una alerta.»
>
> Y, cuando el nivel viene de una proyección: «Estimación no oficial para orientarte y prepararte. No es una alerta
> ni un pronóstico oficial. Seguí a la DMH, la SEN y tu municipalidad.»

## 1. Qué calcula

Para cada celda del DEM (Copernicus GLO-30, DSM 30 m, EGM2008, recorte Gran Asunción–Limpio, 1440×1260 celdas)
se calcula **`connect_level`**: el nivel mínimo de superficie de agua (m s.n.m., EGM2008) al que esa celda queda
conectada al río Paraguay por un camino de 8 vecinos cuyo punto más alto no supera ese nivel. Formalmente, el mínimo
sobre los caminos semilla→celda del máximo de elevación del camino (criterio *minimax*, «bañera conectada»).

Con eso, «¿está esta celda conectada al río cuando el agua está a `h`?» es solo `connect_level ≤ h`. Una celda
baja detrás de un borde alto (una cubeta aislada) **no** se considera conectada hasta que `h` supera el borde.

Implementación: Priority-Flood (Barnes et al., 2014) con cola de prioridad (`heapq`), cada celda se encola una vez,
O(N log N). Las celdas sin dato son barreras. Código: `pipelines/pronostica_pipelines/scenarios/connect.py`. Se
verifica contra una relajación por fuerza bruta en un DEM aleatorio pequeño (`tests/test_scenarios.py`).

### Semillas (celdas de agua del río)

Líneas OSM `kind=river` de la capa piloto (`hydro/osm-pilot.geojson`) cuyo nombre contiene «Paraguay» (32 ways,
3 638 celdas rasterizadas con `all_touched`). Solo el cauce principal: los afluentes (arroyos Itay, Yukyry, Salado,
riacho Pilcomayo, etc.) **no** son semillas; se inundan por conectividad cuando el nivel los alcanza.

- Probamos agregar los espejos de agua OSM (`natural=water`) que tocan el cauce: elevaban el p95 de la elevación de
  las semillas de 55 m a 61,6 m (lagunas en cota alta tratadas como si fueran río) y falseaban los niveles bajos. Se
  descartaron. Los espejos aislados nunca son semillas.
- Copernicus Water Body Mask (WBM): no se usó (no se evaluó su acceso en esta fase). `seeds.wbm = null`.
- En el DSM, el cauce del Paraguay está aplanado a 54–55 m: la semilla toma esa elevación (no un nivel de agua real).

Resultado publicado: `data/published/v1/scenarios/connect-level-gran-asuncion-limpio.tif` (COG Float32, DEFLATE +
predictor 3, valores redondeados al cm, nodata −9999, **3,65 MB**) y `scenarios/manifest.json`
(contrato `contracts/scenario-manifest.schema.json`). Se regenera con `python -m pronostica_pipelines scenarios build`
(manual; ~3 s de cómputo del algoritmo, ~4 s en total sin contar el arranque de Python).

### Agregados por cota

Cada 0,25 m, en el rango útil sugerido: área (km²) y nº de celdas con `connect_level ≤ cota` (el área de celda varía con
la latitud). **Incluye el propio cauce** y es área de relieve conectado, no área inundada. Rango útil =
p5 de la elevación de las semillas (54,0 m) hasta p95 + 15 m (70,0 m).

## 2. Dos formas de elegir el nivel

### a) Cota hipotética (m s.n.m., EGM2008)

El usuario elige una cota; no se deriva de ninguna lectura, pronóstico ni pico histórico. Se muestran **clases anchas
de profundidad** (0–0,5 / 0,5–1,5 / >1,5 m sobre el DSM), con patrón además de color. Decisión: se muestran porque el
usuario eligió el nivel (no hay incertidumbre de datum en juego); aun así son indicativas, porque el DSM incluye
edificios y vegetación y tiene ±varios metros de error vertical. No se muestra una profundidad numérica.

### b) Nivel en la escala de Asunción → cota del agua

> **Cambio de alcance (2026-12-20).** La versión inicial del slice prohibía convertir lecturas del río en cotas porque
> el cero de la escala no era público. Apareció evidencia: el cero de la escala del Puerto de Asunción es
> **54,04 m s.n.m.** y CEMIT-UNA lo verificó en 2024 midiendo **54,1073 m** (diferencia ~7 cm), con DMH-DINAC y FIUNA.
> Fuente: <https://cemit.una.py/verificaron-valor-de-la-cota-cero-del-rio-paraguay/> (publicada el 2024-10-16;
> consultada el 2026-12-20). Datos curados en `pipelines/curated/gauge_datum.yml`.

```
cota_agua(punto) = cero + nivel + pendiente · distancia_norte
banda baja  = cero + nivel_bajo − U + min(s·d)      («seguro conectado»: connect_level ≤ banda baja)
banda alta  = cero + nivel_alto + U + max(s·d)      («posible»: entre banda baja y banda alta)
```

Supuestos (todos declarados, ninguno medido):

| Supuesto | Valor | Por qué |
|---|---|---|
| Cero de la escala | 54,04 m s.n.m. | CEMIT-UNA 2024 (medido 54,1073) |
| Datum | la fuente dice «sobre el nivel del mar» sin nombrar el datum; se lo trata como «m s.n.m. local (SGM)». El DEM usa EGM2008. **Diferencia no cuantificada** | — |
| Incertidumbre de datum | ±1 m | supuesto |
| Incertidumbre vertical del DEM | ±2 m | supuesto; el DSM incluye construido y vegetación |
| Combinación | cuadratura √(1²+2²)=2,24 → se redondea a **U = ±2,5 m** | simple y conservador |
| Pendiente del agua aguas arriba | banda de 0 a 3 cm/km | supuesto, sin medición |
| Distancia | línea recta al norte desde el puerto (`Δlat·111,19 km`) | aproxima la distancia por el río; al sur de Asunción la banda baja *desciende* (≤0,4 m a 13 km) |
| Nivel bajo/alto | el rango de la fuente (DMH 8,39–9,12; banda p10/p90 de la tendencia); sin rango, igual al central | — |

Resultado en **tres clases**, no una línea exacta: *seguro conectado* (sólido), *posible* (rayado) y *no conectado según
el relieve*. En la ficha del punto: margen = `connect_level − cota_agua`, con su rango, y clasificación «conectado /
zona de incertidumbre / sin conexión probable». La zona de incertidumbre equivale a «|margen| ≤ 2,5 m», ampliada por la
banda de pendiente (por eso se clasifica contra la banda y no solo contra el central).

### Fuentes del nivel (`/escenarios` y ficha)

1. **Último observado**: `stations.json`/serie publicada (DMH, ventana de 15 días acumulada).
2. **Pronóstico oficial DMH**: preset curado (`pipelines/curated/level_presets.yml`): 8,75 m para el 24-12-2026
   (proyección DMH del 17-12-2026 14:25, vía La Nación). Solo cubre esa fecha; para otra fecha la web dice que no hay
   pronóstico oficial. **El rango 8,39–9,12 m lo informó la coordinación del proyecto y no figura en el texto de la nota
   consultada**: el preset lo marca `range_verified: false` y la web lo avisa.
3. **Tendencia observada** (extrapolación): regresión lineal sobre los últimos 3 o 7 días, extrapolada a la fecha
   objetivo (hoy…+14 días desde la última observación). Banda = extrapolación + cuantiles empíricos p10/p90 del error
   a *h* días, calculados por backtest sobre toda la serie 2021–2025 (`scenarios/trend-error-dmh-2000086218.json`,
   contrato `trend-error.schema.json`, módulo `scenarios/trend.py`). El ancho p10–p90 se fuerza no decreciente con *h*
   (a 14 días ≈ ±0,78 m con ventana de 7 días). **Rotulado como «extrapolación de tendencia: el río puede frenar o
   acelerar; no es un modelo hidrológico»**. Limitaciones: el entrenamiento llega a 5,35 m y el nivel actual es 8,26 m
   (la banda puede subestimar); el error no distingue estación del año ni si el río sube o baja.
4. **Nivel manual** (−2 a 15 m).

**Proyección de la vista ciudadana (`/me-llega-el-agua`)**: la recta de 7 días exagera a 2 semanas (con los datos del
20-12-2026 daba 10,8–12,4 m), así que la vista usa una regla más prudente, solo en `apps/web/lib/citizen/`
(`/escenarios` conserva las fuentes de arriba sin cambios):
hoy = observado; hasta la fecha del pronóstico DMH = interpolación lineal observado → DMH, con banda que nace en 0 y crece
con los cuantiles p10/p90 del backtest sin superar el rango de la DMH; después de esa fecha, el último valor DMH se
mantiene y la banda parte del rango DMH y se ensancha con p10/p90 a *h* = días desde esa fecha; sin DMH vigente, tendencia
de 7 días **amortiguada** (nivel_h = último + pendiente · Σ φ^i, φ ∈ {0,5; 0,7; 0,8; 0,9; 1,0} elegido por menor MAE a 7 días
en el backtest 2021–2025: φ = 0,9; bloque `damped` de `trend-error`). El «peor caso» (recta sin freno) es un interruptor
secundario y nunca alimenta el verde/amarillo/rojo.
5. **Referencias históricas**: pico de 1983 (9,01 m, DMH/ANNP), máximos anuales 1992 (8,55), 2015 (7,88), 2019 (7,58)
   de ANNP (transcripción manual de un gráfico, sin segundo lector).

## 3. Web

Página `/escenarios`. El raster `connect_level` y el DEM se suben a la GPU como texturas `R32F` (WebGL2) y se dibujan
en una `CustomLayerInterface` de MapLibre con un fragment shader: el píxel es agua si `connect_level ≤ umbral`; el
umbral es un *uniform* (animar el nivel no recalcula nada en CPU). Si las texturas float fallan, se codifica a RGBA8
(24 bits, nodata = alfa 0) en el navegador y el shader lo decodifica (`?tex=rgba8` fuerza ese modo para pruebas).
La decisión de codificar en el navegador y no en el pipeline evita publicar un segundo raster de ~7 MB.

- La animación va del nivel del cauce (nivel de escala equivalente a la elevación mediana de las semillas) al nivel
  elegido; velocidad ajustable, pausa, paso a paso (0,25 m), barra de posición.
- Estado en la URL: `?fuente=cota&h=62.5` o `?fuente=dmh|ultimo|tendencia|manual|preset&fecha=YYYY-MM-DD&ventana=3|7&nivel=8.9&preset=pico-1983`.
- Exportación: PNG del mapa con el aviso y los parámetros incrustados, y JSON de parámetros (método, versión, hashes
  del raster y del DEM, cota/nivel, banda, supuestos, fecha) — RF-007/008.
- Accesible: controles nativos operables por teclado, leyenda con patrón (no solo color; azul/ámbar apto para
  daltonismo), tabla alternativa con el área por cota (cada 1 m) y gráfico de área vs cota con la posición actual.
- **Vista 3D omitida.** Existe una fuente de elevación gratuita sin clave (Terrarium en AWS Open Data), pero una capa
  personalizada se dibujaría plana sobre el terreno 3D y no se pudo verificar el dibujado sobre relieve; no se usaron
  teselas comerciales.

## 4. Limitaciones (leelas antes de usar un resultado)

- **DSM, no terreno.** Incluye edificios y vegetación; con 30 m no ve calles, muros, terraplenes ni desagües. Un
  terraplén de 1 m puede no existir en el modelo; una copa de árbol puede parecer un cerro.
- **Sin hidráulica.** No hay caudal, duración, tránsito de crecida, remanso, lluvia local, napa, drenaje urbano, diques
  ni bombeo. «Conectado» significa *camino de celdas por debajo del nivel*, no «se inunda».
- **Datum y cero**: ±1 m asumido entre «m s.n.m. local» y EGM2008; DEM ±2 m. Con U = 2,5 m, en terrenos llanos (el
  Chaco bajo, el Bañado Sur) la zona «posible» abarca cientos de km²: es la incertidumbre real, no un defecto del dibujo.
- **Pendiente del río** asumida (0–3 cm/km) y distancia en línea recta.
- **Semillas OSM**: pueden estar incompletas o desalineadas; el cauce en el DSM está aplanado.
- **Un solo nivel para toda el área**, aplicado simultáneamente (régimen permanente); en la realidad el agua tarda
  horas o días en llegar.
- La proyección DMH es de otro organismo; la tendencia lineal es un ejercicio de orientación.

## 5. Qué faltaría para una Fase 2

1. **Cota del cero de escala con datum explícito** y su relación con EGM2008/SGM (hoy: supuesto ±1 m), idealmente
   publicada por la DMH (solicitud en curso) y con perfil de pendiente real del río (secciones, aforos).
2. **DTM / LiDAR / fotogrametría** (terreno sin edificios ni vegetación, ≤5 m) y obras (diques, terraplenes, canales).
3. **Motor hidráulico** (p. ej. 2D de aguas someras o inercial tipo LISFLOOD-FP) con hidrogramas, remanso del
   Paraguay en los afluentes y drenaje urbano.
4. **Calibración y validación** contra eventos observados (1983, 1992, 2014–2019, 2026) con mapas de extensión (SAR
   Sentinel-1, imágenes) y marcas de crecida; métricas de acierto espacial.
5. Pronóstico hidrológico validado del nivel del río (hoy solo hay una proyección oficial puntual y una extrapolación).

## 6. Reproducir

```bash
python -m pronostica_pipelines flood build          # (S24, vigente) FABDEM + cauces + perfil + calibración + calles → scenarios/*, roads/*, optical/*
python -m pronostica_pipelines scenarios build      # (heredado) solo DSM sin calibrar: pisa connect-level y el manifest; no usar sin volver a correr `flood build`
cd pipelines && python -m pytest tests/test_scenarios.py
cd apps/web && npm run lint && npm run typecheck && npm test && npm run build
```

## S20 — qué se dibuja en el mapa (azul = lo más probable)

Antes (S11–S16) el azul era la banda **baja** (`nivel_bajo − U`) y el ámbar la **alta**. Con la perspectiva a meses el azul casi
desaparecía y el ámbar no cambiaba de una fecha a otra, así que el mapa no respondía «¿llega o no llega?». Desde S20:

```
cota central (azul)  = cero + nivel_central + pendiente_media · distancia_norte        (pendiente_media = (min+max)/2)
cota peor caso (ámbar rayado) = cero + nivel_alto + U + pendiente_máx · distancia_norte  (visible por defecto, se puede ocultar)
línea «hoy»          = cero + último nivel observado + pendiente_media · distancia_norte
```

- **Cómo entra la incertidumbre vertical (U = ±2,5 m de datum y DEM):** NO desplaza el azul. Es un error desconocido y simétrico:
  restarla (el «seguro» anterior) borraba el agua; sumarla afirmaría agua que no es lo más probable. Entra en (a) el rayado ámbar
  «podría llegar» (nivel alto + U) y (b) la regla 🟢🟡🔴 (margen de 1 m sobre ese peor caso). El nivel central es la mediana de la
  perspectiva, el central de la DMH o la tendencia amortiguada; el nivel alto, el p90 o el extremo del rango.
- **Regla 🟢🟡🔴 (`classifyPlain`, con tests):** 🔴 si `connect_level ≤ cota central` (llega con lo más probable); 🟡 si no llega con
  lo más probable pero `connect_level ≤ cota peor caso + 1 m` (llega solo en el peor caso o el margen es menor de 1 m); 🟢 si queda
  más de 1 m sobre el peor caso. En la perspectiva (> 14 días) el 🟢 exige 0,5 m más.
- **Texto, color y mapa salen de la misma banda** (`waterBand` / `mapWaterParams` en `apps/web/lib/scenarios/`; `paintClassAt` es el
  espejo en TypeScript del shader y se prueba contra `answerForPlace`). Cada lugar dice primero sí/no para lo más probable, con la
  altura del agua sobre el relieve del DSM en cm (redondeada a propósito: el DSM incluye edificios y árboles), y aparte el peor caso.
- `/escenarios` usa el mismo azul y el mismo rayado ámbar opcional; el modo «cota hipotética» sigue con clases de profundidad.
- Rango «desde / hasta» y ▶: ver `apps/web/lib/citizen/range.ts` (diario hasta 21 días, semanal después; el enlace lleva `desde`, `hasta`, `fecha`).

## S22 — retrospectiva (fechas pasadas)

**Rango.** «Desde» y «hasta» pueden ir hacia atrás hasta la primera fecha con nivel usable de la estación que maneja la simulación (Asunción): `min = history.start` = **1910-01-02** (serie reconstruida `outlook/dmh-2000086218.reconstructed.json`; la DMH publicada empieza el 2021-01-01). El resto de las estaciones no maneja la simulación (el modelo usa solo Asunción). Los rangos pueden cruzar de pasado a futuro (p. ej. 1 dic → fin de enero). Sin serie reconstruida, el mínimo vuelve a ser hoy (comportamiento anterior). El enlace (`desde`, `hasta`, `fecha`) se acota a `[min, hoy + 1 año]`; un `fecha` suelto del pasado equivale a ese solo día.

**Atajos del pasado** (`pastQuickRanges`, solo los que caen en `[min, hoy]`):

| Botón | Regla |
|---|---|
| Hace 1 semana / Hace 1 mes | de hoy − 7 (o − 30) días hasta hoy |
| Inicio de la crecida (1 oct) | desde `event_window_start` del radar (2026-10-01) hasta hoy: **convención del proyecto**, no un umbral hidrológico |
| Pico 1983 / 1992 / 2014 / 2019 | ±10 días alrededor del máximo diario de ese año en la serie (medida o reconstruida), solo si la serie tiene ese año. Nota: el máximo reconstruido de 1983 es 8,83 m (29-05, meseta hasta el 31-05) vs. 9,01 m documentado (ANNP/DMH); `/eventos/1983` muestra ambos por separado (S19: diferencia −0,18 m = offset de época −0,39 m aplicado vs −0,21 m que implicaría el máximo de ese año) |

El botón se marca solo si «desde» y «hasta» coinciden exactamente con la regla (también al elegir en el calendario).

**Nivel de una fecha pasada** (`lib/history/level.ts → pastLevel`, usado por `riverForDate` —texto, color, mapa— y por `/escenarios`):
1. lectura de la DMH → «medido por la DMH», sin banda;
2. serie reconstruida `p` → «reconstruido a partir de Puerto Pilcomayo (INA), ±σ m»; banda = valor ± σ (0,11 m desde 1980; 0,186 m antes);
3. `i` (hueco ≤ 5 días interpolado) con su σ; `r` (prensa) se contempla pero hoy no hay filas;
4. sin dato → no se dibuja agua. Antes de 1980: aviso de que no hay verificación independiente. La DMH siempre pisa al proxy del mismo día. La lógica de futuro (hoy en adelante) no cambió.
La respuesta se redacta en pasado («ese día el río estaba en… / el agua llegó / no llegó a este lugar, según el relieve»); el rayado ámbar se lee «podría haber llegado (contando la incertidumbre)»; el «peor caso» de tendencia solo existe hacia adelante.

**▶.** Hasta 21 días: de a 1 día; hasta 366 días: semanal; más: mensual; más de ~10 años: trimestral. Cada cuadro muestra su fuente (medido / reconstruido / pronóstico oficial / estimación propia / perspectiva) y si hay imagen del satélite. La cámara del mapa no se mueve durante ▶.

**`/escenarios`.** Fuente nueva «Histórico (medido o reconstruido, fechas pasadas)» (hoy o antes). «Tendencia» y «Perspectiva» con una fecha pasada se resuelven con el mismo histórico para que ▶ cruce del pasado al futuro. La capa del satélite propone sola la pasada con máscara a ±3 días de la fecha.

**Límites.** Antes de 2021 todo nivel es una reconstrucción con un offset ajustado (no lecturas); sin validar la forma del agua en eventos pasados; el DSM actual no refleja cambios de relieve ni defensas de épocas pasadas.

**Cabecera y fuente combinada (S22).** Ambas pantallas muestran sobre el mapa una cabecera siempre visible: «Simulación del 1 de diciembre de 2026 al 31 de enero de 2027 · mostrando: martes 24 de diciembre de 2026 — río en Asunción 8,75 m (fuente)», con barra de avance y los extremos del rango, que cambia en cada cuadro de ▶. `/escenarios` abre por defecto con la fuente **Combinada (recomendada)**, que llama al mismo `riverForDate` de la vista ciudadana (`lib/scenarios/combined.ts`): misma fecha ⇒ mismo nivel, misma banda y mismo azul/ámbar; en la ficha del punto repite el veredicto de «¿Me llega el agua?». Las demás fuentes quedan en el grupo «Avanzado», con una línea de explicación y el aviso «Esta fuente puede diferir de ¿Me llega el agua?». Durante ▶ el mapa se puede alejar/mover: solo se reencuadra cuando el usuario elige un lugar (`focus.n`), nunca por cuadro.

## S24 — simulación más realista (terreno sin edificios, perfil del río, calibración, calles)

> Caso que lo motivó: en un lugar real de Limpio el mapa decía «el agua no llegó» y, esos mismos días, las calles de al lado estaban
> anegadas. Esta sección documenta qué se probó, con qué números, y qué NO se pudo mejorar. Todo lo de abajo sale de
> `scenarios/flood-calibration.json` (reproducible con `python -m pronostica_pipelines flood build`).

### 1. Terreno: FABDEM en vez del DSM

Copernicus GLO-30 es un **modelo de superficie**: las copas y los techos quedan como «cerros» y cortan el camino del agua. FABDEM V1-2
(Hawker et al. 2022, ERL 17 024016; Univ. de Bristol) es Copernicus con edificios y bosques removidos por aprendizaje automático.
- **Licencia:** CC BY-NC-SA 4.0 (verificada en el `readme.txt` oficial y en `license.txt` del espejo, 2026-12-23): uso **no comercial**, **compartir igual**
  y atribución. El proyecto es ciudadano y sin fines de lucro; el recorte publicado (`dem/fabdem-gran-asuncion-limpio.tif`) y lo derivado de él
  (`scenarios/connect-level-*.tif`, `roads/pilot-roads.json`) se redistribuyen bajo CC BY-NC-SA 4.0 (ver `DATA_LICENSES.md`). El código sigue AGPL-3.0.
  Uso comercial de esos datos: no permitido (contacto de Bristol/Fathom para licencias comerciales).
- **Acceso:** teselas COG de 1° en el espejo público `links-ads/fabdem` (Hugging Face), sin credenciales; los valores son los de Bristol.
  Se lee la ventana del piloto alineada celda a celda con el GLO-30 (1440×1260). 3,4 MB.
- **Diferencia con el DSM** en el piloto: mediana −0,39 m, p5 −4,4 m, p95 +0,5 m; 39 % de las celdas fuera del cauce tienen DSM − FABDEM ≥ 1 m (construido/arbolado).
- **Comparación con el agua observada** (10 observaciones: Sentinel-1 abr-2016, feb-2018, abr-2018, abr-2019, mar-2023, 7/12/19-dic-2026 y Sentinel-2
  13/18-dic-2026; solo pasadas con el río fuera de su cauce, ≥ 5 m en Asunción). Mediana entre pasadas, desvío 0 (sin calibrar), celdas fuera del cauce permanente:

| Dominio | Terreno | IoU | Acierto | Falsa alarma |
|---|---|---|---|---|
| Todo | DSM (modelo anterior) | 0,204 | 0,81 | 0,79 |
| Todo | FABDEM | 0,164 | 0,83 | 0,83 |
| Abierto (DSM−FABDEM < 1 m) | DSM / FABDEM | 0,214 / 0,198 | 0,82 / 0,83 | 0,78 / 0,79 |
| **Construido o arbolado** (≥ 1 m) | DSM | 0,046 | **0,60** | 0,95 |
| **Construido o arbolado** (≥ 1 m) | FABDEM | 0,018 | **0,76** | 0,98 |

  Lectura honesta: en terreno abierto ambos coinciden (FABDEM, incluso un poco peor en IoU); donde se nota la diferencia es **donde hay edificios y árboles**: el DSM
  deja sin conectar el 40 % del agua que el satélite sí vio ahí, FABDEM el 24 %. La «falsa alarma» de esa zona (≈ 98 %) no es un error medible: el radar y el óptico no
  ven agua bajo techos y copas. Por eso se adopta FABDEM por razón física y por el acierto en lo construido, **no** porque mejore el IoU global (no lo mejora).

### 2. Calibración con agua observada de este evento

Para cada pasada se simula `connect_level ≤ cota del agua + desvío` con el nivel diario de Asunción (medido DMH o reconstruido) y se busca el desvío vertical que
maximiza **F2** (acierto ×2): el radar y el óptico no ven agua bajo edificios, copas ni vegetación inundada, así que la precisión está inflada de forma desconocida.
- **Desvío ajustado por pasada:** −1,25 a −2,5 m (mediana **−1,62 m**, dispersión robusta ±0,56 m, n = 10) con FABDEM + perfil + cauces quemados. Es muy estable: radar 2016–2026 y óptico 2026 coinciden.
  Sin perfil ni FABDEM (DSM + modelo anterior) el desvío es −1,12 m: el agua simulada sin calibrar es sistemáticamente MÁS ALTA que la observada.
- **Qué absorbe el desvío:** el datum (la escala usa «m s.n.m. local», el DEM EGM2008), el error vertical del relieve y la superficie real del agua en la orilla. No se pueden separar con estos datos.
- **Antes / después** (mediana de 10 pasadas, desvío dejando una pasada afuera, es decir fuera de muestra):

| Dominio | | IoU | Acierto | Falsa alarma | F2 |
|---|---|---|---|---|---|
| Todo | antes (DSM, modelo anterior, desvío 0) | 0,204 | 0,81 | 0,79 | 0,52 |
| Todo | después (FABDEM + perfil + cauces + desvío) | 0,227 | 0,77 | 0,76 | 0,52 |
| Abierto | antes | 0,214 | 0,82 | 0,78 | 0,54 |
| Abierto | después | 0,260 | 0,77 | 0,72 | 0,57 |
| Construido/arbolado | antes | 0,046 | 0,60 | 0,95 | 0,16 |
| Construido/arbolado | después | 0,034 | 0,68 | 0,96 | 0,12 |
| Cerca de arroyos (≤ 3 celdas) | antes | 0,185 | 0,90 | 0,81 | 0,51 |
| Cerca de arroyos (≤ 3 celdas) | después | 0,195 | 0,81 | 0,80 | 0,52 |

  La mejora es **modesta** (IoU +0,02 global, +0,05 en terreno abierto): la simulación sigue lejos de coincidir con el satélite, que además ve poco. Con el desvío se pierde
  algo de acierto (se dibuja menos agua) a cambio de menos falsa alarma.
- **Seguridad primero: la calibración solo baja el AZUL («más probable»), nunca el ÁMBAR («podría llegar», peor caso razonable).** El radar y el óptico no ven agua bajo techos ni copas ni vegetación
  inundada, así que el desvío negativo está sesgado hacia dibujar menos agua; además el dueño reporta calles anegadas que el mapa no mostraba. Regla (`waterBand` en `lib/scenarios/model.ts`, un solo ayudante que alimenta
  el mapa, el texto de cada lugar y la regla 🟢🟡🔴):
  `azul = superficie(nivel central) + desvío` · `ámbar = superficie(nivel alto) + máx(desvío, 0) + U` con `U = 2,5 m` (`gauge.vertical_uncertainty_m`, la incertidumbre de siempre: datum ±1 m y DEM ±2 m en cuadratura; el dueño validó el alcance del ámbar anterior), es decir, el nivel alto SIN calibrar + U
  (= máx(azul calibrado + U, sin calibrar + U), porque el nivel alto ≥ central). 🟢 exige que el terreno quede más de 1 m sobre ESE ámbar. Con el río a 8,68 m el ámbar queda ≈ 4,2 m sobre el azul. Es la misma U que antes de S24; como la calibración ya no lo baja, el ámbar queda igual o algo más alto que el de S11–S23 (el perfil del río sube un poco el agua al norte de Asunción). Solo el azul se calibra.
- **Limitación central:** 10 observaciones de 5 años; 5 de diciembre de 2026. No es una validación independiente (el desvío se ajusta con las mismas pasadas; la columna «después» deja una afuera para estimar el error).

### 3. Superficie del agua a lo largo del río (varias estaciones)

Antes: una escala (Asunción) + pendiente supuesta de 0–3 cm/km. Ahora (`scenarios/water-profile.json`, `flood/gauges.py`, `lib/scenarios/surface.ts`):
cota del agua en cada estación = cero + nivel, interpolada por latitud; entre estaciones la caída se reparte con el perfil del agua aplanada en el DEM (si el DEM distingue el tramo) o linealmente.
- **Solo el cero de Asunción es público** (54,04 m, CEMIT-UNA 2024). Los demás se **estiman**: el DEM aplana el agua del río (mínimo en ±600 m de la estación) → «cero_i = z_DEM_i − (a_i + b_i · L_A0)», con `L_i = a_i + b_i · L_A` de las series diarias 2021–2026 y `L_A0 = z_DEM(Asunción) − 54,04 = −0,04 m`.
  Supuesto no verificable: el DEM de cada tramo se tomó con un caudal distinto → `σ_época = 1 m`. Incertidumbre resultante ±1,1 a ±1,4 m por estación.
- **Ceros estimados:** Bahía Negra 75,38 (±1,27) · Fuerte Olimpo 69,32 (±1,37) · Isla Margarita 70,25 (±1,28) · Vallemí 68,30 (±1,25) · **Concepción 65,35 (±1,21)** · **Rosario 59,39 (±1,16)** · **Asunción 54,04 (medido)** · **Villeta 53,26 (±1,15)** · **Alberdi 49,51 (±1,36)** · **Pilar 47,59 (±1,40)** m s.n.m.
  Puerto Antequera e Itá Enramada solo tienen 18 días y sin coordenadas: no entran. Humaitá, idem.
- **Cuando hay lectura del día** (últimos meses, `recent`) se usa la lectura medida de cada estación; si no, la regresión con Asunción.
- **Validación con el satélite: NO la mejora en el piloto.** Con desvío 0 y FABDEM, el perfil baja un poco el IoU (0,164 → 0,150 mediana) porque sube el agua al norte de Asunción; en esa franja el DEM
  indica ≈ 3 cm/km a aguas bajas. El perfil se mantiene por coherencia física y porque es lo único que cubre otros tramos, pero **no hay evidencia satelital de que mejore Limpio**. SWOT (PO.DAAC/Earthdata),
  Hydroweb y DAHITI requieren una cuenta de la persona: sin credenciales del dueño no se usaron y no se pudo contrastar el perfil con alturas del agua independientes.
- **Cobertura hoy:** el perfil y los ceros cubren de Concepción a Pilar (y 4 estaciones más al norte). **El ráster de inundación sigue siendo el piloto Gran Asunción–Limpio**: extender las celdas a todo el
  tramo (teselas por tramo con su propio conectividad y semillas) no se hizo; ver «Qué falta».

### 4. Cauces angostos y remanso

Se «queman» los cauces de OSM (arroyos, ríos menores, canales, alcantarillas `tunnel=culvert`; **no** zanjas ni drenes, demasiado angostos y poco confiables) bajando su elevación `D` m para que el agua entre por cauces
más angostos que 30 m y por debajo de puentes y terraplenes. `D` se eligió entre 0, 1, 2 y 3 m: la mayor profundidad cuyo F2 medio no baja más de 0,005 respecto de no quemar → **D = 2 m**.

| D (m) | F2 medio (con desvío) | Acierto cerca de arroyos |
|---|---|---|
| 0 | 0,5037 | 0,794 |
| 1 | 0,5032 | 0,814 |
| **2** | 0,5008 | **0,825** |
| 3 | 0,4986 | 0,827 |

Efecto: +3,1 puntos de acierto cerca de arroyos con −0,003 de F2. Es chico y se dice así: a 30 m la mayor parte del agua que el satélite ve y el modelo no conecta no entra por un arroyo
(es lluvia local o humedal). **Diques y costaneras:** no se modelan. Se citan como referencia, no como cota medida, la «cota 64» («referencia de seguridad»; 1983 = 9,01 m ≈ cota 63) del arq. N. Morales Saravia,
*Asunción entre inundaciones, árboles caídos y una infraestructura que no resiste*, Arquitectos del Paraguay, 14-12-2026 (<https://arquitectos.com.py/2026/12/asuncion-entre-inundaciones-arboles-caidos-y-una-infraestructura-que-no-resiste/>).
No encontré una fuente que publique la cota de la cresta de la Costanera; no se inventa: las costaneras aparecen anegadas cuando el terreno de FABDEM queda bajo el agua, lo que coincide con la prensa del 20-12-2026 («el río va tomando la Costanera»), pero es una coincidencia, no una validación.

### 5. Calles y rutas

`roads/pilot-roads.json` (2,8 MB): calles y rutas de OSM (ODbL; `highway=motorway…living_street`) del piloto con el nivel de conexión del terreno en cada vértice (cada ≤ 60 m); los tramos que el río alguna vez puede mojar (≤ 66 m) y los que tocan hondonadas (ver 5b). Un vértice está con agua si
su nivel ≤ la cota del agua a su latitud (la misma tabla que dibuja el mapa); un tramo, si sus dos extremos lo están. Puentes y túneles no se marcan.
- Mapa: línea roja = probablemente anegada (nivel más probable); naranja discontinua = solo en el peor caso. Respuesta de cada lugar: «Calles cerca con agua (probable): … (a unos 300 m)» a ≤ 800 m, con las que el radar también vio con agua (última pasada o la de la fecha pasada).
- Es orientación, no transitabilidad: 30 m no resuelven cordones ni desagües y OSM puede faltar.

### 5b. Calles con posible anegamiento por LLUVIA (no es el río)

Muchas calles se anegan por lluvia aunque el río no llegue (en Limpio, el terreno conecta al río recién a ~75 m y el agua está en ~62 m). Para eso `roads/pilot-roads.json` incluye además los tramos que tocan hondonadas del relieve (S20, ±2 celdas ≈ 60 m):
8 090 tramos, 2,8 MB (5 248 con algún segmento en hondonada, 22 416 segmentos en total).
- **Regla (`lib/roads/pluvial.ts`, helper compartido por mapa, texto y tests):** un segmento de calle está «con posible anegamiento por lluvia» si sus dos extremos caen en hondonada Y para la fecha elegida hay lluvia fuerte:
  **observada** (S23): hoy o ayer, la estación automática de la DMH más cercana (≤ 25 km) que transmita al día midió ≥ 20 mm (R20mm, `RAIN_THRESHOLDS.heavyDayMm`); o **pronosticada** (Open-Meteo, `classifyRainDay` existente):
  día «fuerte» (≥ 20 mm o ≥ 7,6 mm/h, con probabilidad ≥ 50 %) o «muy fuerte» (≥ 50 mm). Lo observado tiene prioridad. Sin dato no se marca nada.
- **Mapa:** línea violeta punteada con leyenda «posible anegamiento por LLUVIA (no es el río)», distinta de la roja (río, probable) y la naranja (río, peor caso). Se ancla al lugar activo (o al centro del piloto).
- **Respuesta de cada lugar:** «Calles cerca con posible anegamiento por lluvia (no es el río): … (a unos 300 m). Es terreno bajo del relieve y <fuente de la lluvia>. No sabemos si hay desagüe.» a ≤ 800 m.
- **Alcance:** es susceptibilidad del relieve (FABDEM/DSM, 30 m, sin la red pluvial, que no es pública) + lluvia fuerte; no mide agua en la calle. Cerca del centro de Limpio hay 49 segmentos en hondonada a ≤ 800 m (p. ej. «14 de Mayo», «Circunvalación de Limpio»), 26 en Limpio sur y 3 al oeste; ninguno por el río.

### 6. Colores por profundidad

Casilla «Colorear el agua por profundidad»: <0,5 m (celeste con trama), 0,5–1,5 m (azul medio), >1,5 m (azul oscuro) sobre el terreno. Es una sola definición (`depthBucket` en `lib/scenarios/model.ts`, los mismos umbrales en el shader).
Mantiene azul = nivel más probable y ámbar = podría llegar. Apagada por defecto.

### Efecto en puntos genéricos (río a 8,68 m, 22-12-2026; antes → ahora; terreno = nivel de conexión)

| Punto | Antes (azul / ámbar) | Ahora (azul / ámbar, U = 2,5 m) | Semáforo |
|---|---|---|---|
| Centro de Limpio (terreno 75,2 m) | 62,9 / 65,6 | 62,0 / 66,2 | 🟢 → 🟢 |
| 4 km al oeste (terreno 65,9 m) | 62,9 / 65,6 | 62,0 / 66,2 | 🟡 → 🟡 (queda bajo el ámbar: «podría llegar») |
| Limpio sur (terreno 77,3 m) | 62,9 / 65,5 | 61,7 / 65,8 | 🟢 → 🟢 |
| Mariano Roque Alonso (terreno 55 m) | 63,0 / 65,7 | 62,0 / 66,2 | 🔴 → 🔴 |

Lo que aparece en Limpio no es el río: son las calles en hondonada (5b).

### Qué falta / límites
- Cobertura del ráster: solo Gran Asunción–Limpio (los ceros y el perfil sí van de Concepción a Pilar).
- Calibración con 10 observaciones; el desvío (−1,62 m) puede variar con otras crecidas y no separa datum de error del relieve.
- No hay hidráulica: ni caudal, ni duración, ni rezago entre estaciones (en una crecida el agua tarda días en bajar), ni remanso real; los diques y costaneras no están.
- La lluvia local (anegamiento pluvial) es aparte (S20): muchas calles anegadas lo están por lluvia, no por el río.

## S27 — nivel por lugar con las perspectivas de cada estación, y lugares fuera del mapa

### Regla del nivel del río en cada estación del perfil (fechas de perspectiva, más de 14 días)

El mapa, el texto y la regla 🟢🟡🔴 siguen pasando por `waterBand` → `surfaceAt` (`lib/scenarios/model.ts`, `surface.ts`): un solo lugar. Lo nuevo es de dónde sale el nivel de cada nudo del perfil.
Prioridad por estación del perfil (distinta de Asunción, que es el ancla y lleva el nivel de la fecha):

1. **Lectura medida ese día** de esa estación (`recent`, solo hoy y el pasado reciente);
2. **la perspectiva propia de esa estación** (`outlook/{estación}.json`: mediana para el nivel «probable», p10/p90 para la banda y p90 para el caso pesimista) si está publicada, vigente (≤ 7 días) y cubre la fecha (`stationLevelsOn` en `lib/outlook/shared.ts`);
3. **la regresión con Asunción** de 2021–2026 (`a + b·nivel_Asunción`), como antes.

El nivel por lugar sigue siendo `superficie(lat, niveles de los nudos) + desvío calibrado`; la banda ámbar usa los p90 de cada estación y el azul sus medianas. La regla aplica solo a la fuente
«perspectiva» (o «combinada» más allá de 14 días) y respeta el escenario elegido (S26): «pesimista» usa el p90 de cada estación; «al ritmo de la última semana» no usa perspectivas (solo llega a 14 días, anclado en Asunción): hasta 14 días el nivel es el de siempre (observado → pronóstico oficial DMH → tendencia amortiguada, anclado en Asunción) y las demás estaciones salen de la regresión;
**no** se usan los pronósticos a 7 días por estación (`forecasts/`) porque solo 5 estaciones los publican y su horizonte no llega a la perspectiva. Ayuda sobre todo al tramo de Limpio hacia el norte y a Villeta–Pilar
al sur, que antes seguían a Asunción con una regresión fija aunque el río de Concepción o de Pilar evolucionara distinto (p. ej. en la corrida del 23-12-2026, Pilar a 31-01: 8,84 m según su perspectiva; la regresión desde el nivel de Asunción de esa fecha, 6,75 m, daba 7,85 m).
El **ráster de inundación sigue siendo el piloto Gran Asunción–Limpio**: la regla cambia el nivel del agua allí, no extiende el mapa.

### Lugares fuera del piloto (`/me-llega-el-agua`)

Un lugar fuera de la caja del ráster ya no queda con «fuera del área». Se muestra (`components/OutsideRiver.tsx`, `lib/places/outside.ts`):

- **Siempre:** «El mapa de inundación por el río todavía no cubre esta zona (hoy solo Gran Asunción y Limpio)»; la lluvia pronosticada (Open-Meteo) y la observada por las estaciones automáticas DMH cercanas (`PlaceRain` + `EmasNearby`).
- **Sobre el río Paraguay (≤ 120 km de una estación del río):** la estación DMH más cercana con su último nivel y, si hay perspectiva vigente, sus fechas clave (con el aviso de que es el nivel del río allí, no la altura del agua en el lugar).
- **Paraná (S29):** estación DMH más cercana con nivel y tendencia de ≈ 7 días, la escala argentina vecina (≤ 40 km) con sus niveles de alerta y evacuación oficiales (válidos solo en esa escala) y, si está publicada, la perspectiva corta; aviso de que el río está regulado por represas y que no hay mapa de inundación.
- **Chaco:** lugar al oeste del río Paraguay (más de 0,12° de longitud al oeste de la línea interpolada entre las estaciones del río; aproximación) → si la estación del Pilcomayo (Pozo Hondo) está a ≤ 150 km, se muestra esa; si no, se dice que no hay estaciones de río cerca y se muestran como referencias lejanas la más cercana y la del Pilcomayo. Para Cerrito, Paso de Patria, Panchito López, San Cosme y Damián y Pozo Hondo, sin coordenadas publicadas por la DMH, se usa la ubicación aproximada de la localidad (OSM), rotulada como tal (`lib/places/rivers.ts`).
- **Lejos (> 120 km de toda estación) u otro río:** se dice y se muestra solo la lluvia.

No se inventa ningún veredicto 🟢🟡🔴 ni profundidad para esos lugares.

## S28 — corredor Concepción–Pilar y defensas contra el río

**Zona activa: Villeta (2026-12-24, decisión del dueño), con aviso «estimación más incierta».** Su falsa alarma frente a
Sentinel-2 (0,73 / 0,46) es comparable o mejor que la del piloto (0,57–0,89), que también está inflada porque el satélite no ve
agua bajo techos ni árboles; la regla de nivel de Villeta sigue a Asunción (r = 0,997). No tiene calibración local, calles,
hondonadas ni radar; Overpass no devolvió defensas en su recorte. El aviso va en la respuesta, el mapa, `/escenarios`, la ficha
de `/mapa`, el mensaje de compartir y las imágenes/videos. Con el nivel del 2026-12-24 (8,75 m en Asunción, pronóstico DMH) el
recorte queda 60,0 % azul (incluye el cauce y la margen de enfrente) y 9,1 % solo ámbar. Concepción, Alberdi y Pilar siguen retiradas.

**Historial de la prueba.** Se calcularon Concepción, Villeta, Alberdi y Pilar (FABDEM, semillas
del río de OSM, cauces quemados 2 m, perfil entre estaciones, desvío del piloto −1,62 m). Contraste con Sentinel-2 (13 y
18-12-2026, agua fuera del cauce permanente JRC), falsa alarma por fecha: Concepción 0,79 / 0,63; Villeta 0,73 / 0,46 (0,61
sumando celdas); Alberdi 0,89 / 0,80; Pilar 0,80 / 0,78. Alberdi y Pilar además dibujaban azul en el 81 % y 29 % del recorte,
probablemente por el cero estimado (±1,4 m). Se aplicó el umbral de publicación ≤ 0,6 y quedaron fuera (`withdrawn` en
`curated/flood_zones.yml`). Ojo: el umbral es más exigente que el acuerdo del propio piloto (falsa alarma 0,57–0,89 según la
pasada; las máscaras no ven agua bajo techos ni árboles, lo que la infla). El código (`flood zones`) sigue para reactivar una
zona cuando haya observación local.

**Defensas.** De OSM: `man_made=dyke|embankment`, `embankment=dyke`, `barrier=retaining_wall` (≥ 300 m y a ≤ 900 m del río) y
avenidas «Costanera» (sin puentes, proyectos ni ciclovías), a ≤ 1,5 km del río. Cota = percentil 75 de FABDEM a lo largo de la
línea (no el máximo: cae en barrancas, hasta 81 m s.n.m. en Asunción). En el modelo, la línea queda a `cota − 1 m`; el río entra
detrás cuando supera eso o rodea los extremos. El ámbar (nivel alto + 2,5 m) la sigue mostrando como «podría llegar».

**Límite principal.** Las cotas **no son oficiales ni medidas**. FABDEM deriva de datos de 2011–2015: no ve obras posteriores
(partes de las costaneras de Asunción) y con celdas de 30 m suaviza terraplenes angostos. Varias cotas estimadas quedan por
debajo del nivel actual del río, así que el mapa puede dibujar agua donde en realidad hay defensa. No se consideran bombeo,
filtración ni roturas. No se encontró fuente abierta y sin cuenta con cotas de coronamiento.

## S31 — ciudades activadas y corredor de los ríos Paraguay y Paraná

Todo lo de esta sección es **experimental, no oficial, solo de referencia, puede fallar**.

### Concepción, Alberdi y Pilar (30 m)

Activadas por decisión del dueño (2026-12-24) aunque la falsa alarma frente a Sentinel-2 (13 y 18-12-2026) es alta: Concepción
0,79 / 0,63; Alberdi 0,89 / 0,80; Pilar 0,80 / 0,78. Llevan el aviso «estimación muy incierta: es probable que el mapa pinte agua de
más» (con la explicación de la cota) en la respuesta, el mapa, `/mapa`, `/escenarios`, la imagen/video y, resumido, al compartir.
Con las lecturas del 23-12-2026 (Asunción 8,82 m), como porcentaje del recorte (azul / solo ámbar): Villeta 58,4 / 9,9;
Concepción 36,8 / 24,2; Alberdi 81,0 / 18,9; Pilar 29,3 / 67,9.

### Corredor (90 m), `flood corridor`

- **Franja:** FABDEM promediado a 3″, 10 km a cada lado del río Paraguay (Vallemí → confluencia) y 8 km del Paraná (confluencia →
  Encarnación), en 10 tramos (`curated/flood_corridor.yml`). Cada celda pertenece al tramo del cauce OSM más cercano; las celdas del
  piloto y de las zonas de 30 m quedan vacías. Semillas: el cauce del propio río. No hay quemado de arroyos ni defensas.
- **Paraguay:** el perfil entre estaciones DMH de S24 (por latitud). Al sur de Pilar la superficie baja hasta la del Paraná en la
  desembocadura.
- **Paraná aguas abajo de Yacyretá (regulado):** ceros de escala **oficiales** (IGN) de escalas argentinas de la orilla de enfrente:
  Corrientes 42,39, Itatí 45,66, Itá Ibaté 52,42 (ficha del INA) e Ituzaingó 57,41 (ICAA Corrientes, res. 095/2018: línea de ribera
  61,13 m IGN a 3,72 m de la escala; el considerando dice 9,72 m, que es incompatible con el resto). Interpolación lineal por longitud.
- **Embalse de Yacyretá:** nivel = agua del embalse en el relieve (80,0 m EGM2008; la cota oficial de operación es 83 m IGN) + 0,5 m de
  redondeo + variación de la escala de Posadas respecto de su mediana desde 2011. σ ≈ 1 m. Lo fija la represa: el mapa no anticipa
  crecidas.
- **Sin pronóstico en el Paraná** (S29): fechas futuras = última lectura, con los percentiles 10/90 del cambio a ese plazo (series
  desde 2011); «pesimista» = percentil 90; «al ritmo de la semana» = recta; más de 14 días: sin respuesta.
- **Colores:** la misma regla que el resto. El ámbar suma 2,5 m al nivel sin calibrar; 🟢 solo si el terreno supera el ámbar en más
  de 1 m.
- **Calibración por tramo:** el desvío (−3 a 0 m, nunca agrega agua) maximiza F2 frente a Sentinel-2 (Planetary Computer) y se usa la
  mediana de las pasadas con ≥ 500 celdas de agua observada. Paraguay: 13, 16 y 18-12-2026. Paraná: 26-10, 06-11 y 16-12-2026 (las de
  diciembre salieron nubladas). Sin observación: el desvío del piloto (Paraguay) o 0 (Paraná). El embalse no se ajusta.

| Tramo | Desvío (m) | Falsa alarma por pasada | Acierto | Azul / ámbar de la franja hoy (%) | MB |
|---|---|---|---|---|---|
| Vallemí – Concepción | 0,00 | 0,50 (18-12) | 0,82 | 30,9 / 18,5 | 1,38 |
| Concepción – Rosario | −1,38 | 0,71 · 0,52 | 0,70 – 0,88 | 51,2 / 33,6 | 0,93 |
| Rosario – Asunción | −1,00 | 0,73 · 0,58 · 0,56 | 0,62 – 0,87 | 64,7 / 29,1 | 0,67 |
| Asunción – Alberdi | −2,50 | 0,80 · 0,57 · 0,65 | 0,88 – 0,91 | 35,1 / 55,8 | 0,87 |
| Alberdi – Pilar | −2,25 | 0,88 · 0,79 · 0,75 | 0,50 – 0,69 | 34,0 / 65,2 | 0,67 |
| Pilar – confluencia | −1,00 | 0,89 · 0,92 | 0,43 – 0,65 | 58,9 / 39,6 | 0,43 |
| Confluencia – Itá Pirú | −1,00 | 0,29 · 0,28 · 0,26 | 0,88 – 0,98 | 46,8 / 13,4 | 0,36 |
| Itá Corá – Itá Ibaté | −1,25 | 0,24 (26-10) | 0,97 | 56,5 / 7,1 | 0,36 |
| Itá Ibaté – Ayolas | 0,00 | 0,26 (26-10) | 0,96 | 50,0 / 8,1 | 0,36 |
| Embalse – Encarnación | 0,00 | 0,54 (26-10) | 0,74 | 9,1 / 39,2 | 0,95 |

Total publicado del corredor: 7,0 MB. La falsa alarma está inflada de forma desconocida (el satélite no ve agua bajo techos,
árboles ni vegetación), pero entre Asunción y la confluencia es muy alta: ahí el azul probablemente exagera.

**Sin mapa:** Alto Paraná (Ciudad del Este, Salto del Guairá, Itaipú): sin cero publicado y con variaciones de decenas de metros;
Paraguay al norte de Vallemí: humedales planos y ceros estimados; Pilcomayo, Chaco y afluentes. Fuera de la franja se dice «sin mapa».

**Reproducir:** `flood zones` y después `flood corridor` (`--only <tramo>` recalcula uno; `--offline` reusa OSM y `data/raw/corridor`).
Las lecturas del Paraná que usa la web son las de `upstream/ina-*.json` (se actualizan a diario).

## S33 — el azul ya no resta el desvío satelital (corrección, 28-12-2026)

**Reemplaza la regla del azul de S24, S28 y S31.** Experimental y no oficial.

**Evidencia de campo** (observación ciudadana en Limpio, 27-12-2026): con el río en Asunción a 9,17 m el agua llegó al terreno, a
nivel del suelo, donde el sitio decía «no llega, faltan unos 1,5 m». El relieve FABDEM del punto es 64,11 m s.n.m. y la superficie del
agua sin desvío ≈ 64,1 m: el error (≈ 1,5–1,6 m) es prácticamente el desvío −1,62 m. Aun sin desvío quedan unos 4 cm: con 9,17 m ese punto
sale en amarillo («queda cerca») y pasa a azul desde ≈ 9,2 m. No se ajustó nada para forzarlo. Causa probable: el radar y el óptico no ven agua
bajo techos ni árboles (38,9 % del área de calibración está construida o arbolada), así que el ajuste contra el satélite empujaba el
agua hacia abajo. Es **un solo caso**: justifica dejar de restar, no calibrar algo nuevo.

**Regla nueva** (un solo ayudante, `appliedOffset` en la web y `applied_offset` en los pipelines): desvío aplicado = máx(medido, 0).

- `azul = superficie(nivel central) + máx(desvío, 0)`
- `ámbar = superficie(nivel alto) + máx(desvío, 0) + 2,5 m` (sin cambios)
- 🟢 sigue exigiendo terreno > ámbar + 1 m.

Vale para el piloto, las zonas de 30 m y todos los tramos del corredor (incluido el Paraná). El desvío **medido** se sigue publicando
como referencia (`calibration.bias_m` en el manifest, `selected.bias_m` en `flood-calibration.json`, `passes[].offset_m` en
`corridor.json`); las métricas satelitales de S24 y S31 con desvío describen el modelo anterior. La observación queda en
`flood-calibration.json` (`field_observations`, sin coordenadas; fuente `curated/field_observations.yml`).

**Costo:** en campo abierto el azul ahora puede marcar agua de más. Falsa alarma de las zonas de 30 m contra Sentinel-2 (13 y 18-12),
antes → ahora: Villeta 73/46 % → 83/49 %; Concepción 79/63 % → 81/68 %; Alberdi 89/80 % → 93/82 %; Pilar 80/78 % → 83/84 %.

Falsa alarma del corredor (mismas pasadas de S31, por pasada), antes → ahora: Concepción–Rosario 71/52 % → 81/67 %; Rosario–Asunción 73/58/56 % → 80/82/72 %; Asunción–Alberdi 80/57/65 % → 88/73/85 %; Alberdi–Pilar 88/79/75 % → 95/89/87 %; Pilar–confluencia 89/92 % → 92/92 %; Confluencia–Itá Pirú 29/28/26 % → 36/36/33 %; Itá Corá–Itá Ibaté 24 % → 35 %.

**Celdas en azul** (% de las celdas con dato de cada ráster; Paraguay con Asunción a 9,17 m del 27-12; Paraná con la última lectura):

| Área / area | Desvío anterior / old offset (m) | Azul antes → ahora / blue before → after |
|---|---|---|
| Piloto (Gran Asunción y Limpio) | −1,62 | 23,1 % → 35,8 % |
| Villeta | −1,62 | 61,1 % → 65,4 % |
| Concepción | −1,62 | 31,3 % → 40,1 % |
| Alberdi | −1,62 | 84,4 % → 96,6 % |
| Pilar | −1,62 | 55,1 % → 92,1 % |
| Vallemí – Concepción | 0,00 | 26,0 % → 26,0 % |
| Concepción – Rosario | −1,38 | 42,2 % → 62,1 % |
| Rosario – Asunción | −1,00 | 67,8 % → 85,1 % |
| Asunción – Alberdi | −2,50 | 47,1 % → 86,0 % |
| Alberdi – Pilar | −2,25 | 50,7 % → 94,6 % |
| Pilar – confluencia | −1,00 | 70,7 % → 87,3 % |
| Confluencia – Itá Pirú (Paraná) | −1,00 | 46,8 % → 53,5 % |
| Itá Corá – Itá Ibaté (Paraná) | −1,25 | 56,8 % → 61,4 % |
| Itá Ibaté – Ayolas | 0,00 | 50,4 % → 50,4 % |
| Embalse – Encarnación | 0,00 | 45,6 % → 45,6 % |

Los rásteres de terreno no cambiaron (no dependen del desvío): se actualizaron los metadatos publicados. No se volvió a correr
`flood build`, porque con los datos nuevos cambiaría además la profundidad de quemado de cauces (2 → 3 m) y el desvío medido
(−1,62 → −1,50 m), algo ajeno a esta corrección.
