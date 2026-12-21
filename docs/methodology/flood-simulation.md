# Escenarios hipotéticos de nivel del agua (screening topográfico)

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
python -m pronostica_pipelines scenarios build      # connect-level COG + manifest + trend-error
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
