# Metodología — agua observada por radar (S15)

**Idioma / Language:** [Español](sar-water.md) · [English](sar-water.en.md)

> **Observado por satélite (radar), estimación automática, puede fallar.** Estimación informativa, no constituye una
> alerta oficial ni sustituye indicaciones de las autoridades.

## Qué responde y qué no
Complementa los niveles de escala (solo ~15 días de la DMH más los anuarios 2021–2025) con **evidencia observada desde el
espacio**: qué superficie del área piloto (Gran Asunción–Limpio, 40×35 km) mostraba agua en cada pasada de Sentinel-1
desde 2015. Sirve para contrastar con el *screening* del DSM ([flood-simulation.md](flood-simulation.md)), que es un
escenario hipotético. **No** mide profundidad, **no** es un mapa oficial y **no** cambia la regla 🟢🟡🔴 de «¿Me llega el agua?».

## Cadena de proceso (`pipelines/pronostica_pipelines/sar/`)
1. **Búsqueda** (`stac.py`): colección `sentinel-1-rtc`, bbox piloto, pasadas IW con `vv`. Las «rebanadas» de una misma
   fecha y órbita se mosaican (primer dato válido).
2. **Lectura**: `vv` (γ⁰ lineal) por ventana, remuestreado con `average` (promedio de potencia, multilook) a la **grilla del
   DEM** (1″ ≈ 30 m, EPSG:4326): las máscaras se superponen pixel a pixel con el DSM y el mapa.
3. **Cobertura**: `ok` ≥ 95 % del área con dato; `partial` entre 30 % y 95 % (la órbita 141 solo ve una franja; se
   publica la máscara con «sin dato» fuera de la franja pero esa pasada **no** entra en la serie comparable ni en las
   correlaciones); `low_coverage` < 30 % (sin máscara).
4. **Umbral por pasada** (`water.py`): `dB = 10·log10(VV)`. Otsu (1979) sobre el histograma de la **zona de planicie**
   (celdas con nivel de conexión del DSM ≤ 62 m, ≈ 20 % del área: mezcla agua y tierra en proporciones menos
   desbalanceadas que el área completa, donde Otsu fue inestable: −8,4 a −12,5 dB entre pasadas, porque domina la tierra), **acotado a [−17, −14] dB**.
5. **Agua** = VV < umbral **y** nivel de conexión DSM ≤ 70 m (tope del rango de escenarios). Descarta sombras de radar y
   superficies lisas en zonas altas, donde el agua del río no puede llegar.
6. **Cauce permanente** = JRC GSW ocurrencia ≥ 50 % (1984–2021). El agua observada se separa en clase 1 (fuera del cauce:
   «anegamiento») y clase 2 (dentro del cauce). El área publicada como `flooded_km2` es solo la clase 1.
7. **Salida**: máscara COG `uint8` (0 sin agua · 1 agua fuera del cauce · 2 agua en el cauce · 255 sin dato),
   DEFLATE, ~25–60 KB cada una, y registro de la pasada (umbral, Otsu crudo, si se acotó, áreas, concordancia JRC, nivel DMH).

## Justificación del umbral (y sus límites)
- Métodos de umbral automático por escena (Otsu y variantes jerárquicas por mosaicos) son el estándar en cadenas
  operativas de inundación con Sentinel-1: Twele, A., Cao, W., Plank, S. & Martinis, S. (2016), *Sentinel-1-based flood
  mapping: a fully automated processing chain*, Int. J. Remote Sensing 37(13), 2990–3004; Chini, M., Hostache, R.,
  Giustarini, L. & Matgen, P. (2017), *A hierarchical split-based approach for parametric thresholding of SAR images*,
  IEEE TGRS 55(12), 6975–6988. Otsu, N. (1979), IEEE Trans. SMC 9(1), 62–66.
- **Las cotas [−17, −14] dB no salen de esos trabajos: son una elección de este proyecto**, hecha mirando las
  escenas del propio área: el agua del cauce (JRC ≥ 90 %) tiene VV mediana ≈ −19 dB (p5 ≈ −21, p95 ≈ −13 por los píxeles de
  orilla), y la tierra con JRC = 0 tiene mediana ≈ −8 dB y p5 ≈ −11 dB. Contra JRC ocurrencia ≥ 50 % en cuatro pasadas
  de abril–mayo de 2023, la F1 por píxel fue máxima (0,83–0,86) entre −14 y −16 dB, cae a 0,61–0,83 con −12/−13 dB
  por falsos positivos en tierra húmeda y a 0,68–0,78 con −18 dB por perder agua con viento (exploración previa a la
  implementación, 4 pasadas; no es la validación publicada). Sin cota, Otsu en la
  zona de planicie dio −12,1 a −13,9 dB: demasiado permisivo.
- Consecuencia honesta: el Otsu **casi siempre queda en la cota superior** (−14 dB) y el método se comporta como un umbral
  casi fijo con una pequeña adaptación. La fracción de pasadas acotadas está en `validation.threshold_clamped_fraction`.

## Validación (calculada por el pipeline, ver `sar/manifest.json → validation`)
1. **Cauce en aguas bajas**: fracción del cauce JRC (≥ 50 %) que cada pasada clasifica como agua; se resume en las
   pasadas con nivel de Asunción ≤ P25 de las pasadas con nivel.
2. **Concordancia con JRC**: precisión y F1 por píxel del agua total contra JRC ≥ 50 % (en aguas bajas).
3. **Área vs nivel**: Spearman y Pearson entre `flooded_km2` (pasadas `ok`) y el nivel diario de Asunción del mismo día
   local (solo 2021–2025 y últimos días de 2026). Se espera relación creciente, no perfecta: el nivel es del río
   Paraguay en Asunción, el área incluye afluentes y lluvia local, y hay una pasada cada 6–12 días.
Los números vigentes están en el manifiesto y se muestran en la web (`/escenarios`); no se copian acá para no quedar viejos.

## Limitaciones
- **Urbano**: el rebote doble (suelo inundado + paredes) hace brillar el agua entre edificios; el área anegada en barrios
  construidos queda **subestimada** y el radar puede «no ver» una calle inundada.
- **Vegetación**: monte, pastizal alto y camalotes dispersan la señal; no se detecta el agua bajo copas.
- **Viento**: riza el agua abierta y sube su retrodispersión; el umbral puede perder agua.
- **Superficies lisas** (asfalto, pistas, techos metálicos) pueden parecer agua; la máscara de plausibilidad DSM solo
  descarta las que están en zonas altas.
- **Resolución**: ≈ 30 m tras promediar; mezcla de orilla.
- **Cadencia y huecos**: una pasada cada 6–12 días a las ~06 h; archivo RTC con huecos (pocas pasadas 2022–2024). No es
  una serie diaria; entre pasadas no hay observación.
- **2020 anómalo (sin explicar)**: la mediana anual del área fuera del cauce es 72 km² (otros años 9–40 km²; picos de
  130–244 km² con el río en mínimos históricos) y la precisión contra JRC cae a 0,41. Puede ser sequía + humedales/suelo
  expuesto, o un artefacto del producto; no se investigó más. Esas pasadas se publican en la serie pero **no se eligen**
  como «pico» de área (filtro: precisión JRC ≥ 0,6).
- **Área vs nivel**: sobre todas las pasadas con nivel (2021–2025 y fin de 2026) la correlación de Spearman es ≈ 0
  (−0,02; Pearson 0,04; n = 129) y en el cuarto superior de niveles (≥ 2,13 m, n = 33) Spearman −0,03 y Pearson 0,49
  (empujado por el pico de dic-2026: 105 km² con 8,07 m). **No se verificó la relación monótona esperada** entre área
  anegada observada y nivel; la variación del área la dominan lluvia local, humedales y falsos positivos. No se
  afirma una relación general: el contraste vale como evidencia puntual (p. ej. diciembre de 2026), no como modelo.
- **JRC ≤ 2021**: cauces o lagunas posteriores se cuentan como anegamiento.
- **Inicio del evento**: `event_window_start` = 2026-10-01 es el inicio de la *ventana de monitoreo*. No hay registro
  periodístico ni serie DMH diaria de 2026 en el repositorio (solo los últimos 15 días) que justifique una fecha de
  inicio de la crecida; la propia serie de área muestra cuándo empezó a crecer.
- Máscaras históricas: solo se publican las del evento 2026 y los picos (8 por nivel DMH 2021–2025, 6 por área SAR sin
  nivel); la serie `flooded-area.json` incluye todas las pasadas procesadas.

## Mejora día a día
Cada corrida diaria agrega las pasadas nuevas y recalcula la validación con los niveles DMH acumulados: a medida que la
serie de nivel crece (la fuente solo expone 15 días), mejora la base para contrastar área vs nivel. El umbral no se
reentrena con la validación: cualquier cambio de cotas queda registrado en este documento.

## S22 — uso en retrospectiva

Para una fecha pasada, la web busca una pasada **con máscara publicada a ±3 días** (la más cercana; a igual distancia, la anterior) y la superpone («agua vista por el satélite ese día», 60 % de opacidad sobre el agua simulada, encendida por defecto) con su fecha y la diferencia de días; para el lugar elegido dice si el radar vio agua allí (misma frase que S15, nombrando la pasada). Sin máscara cercana **no se inventa ninguna**: se informa la pasada más cercana y su área anegada de `flooded-area.json` (o que el radar de este proyecto empieza el 2015-05-14). Máscaras publicadas hoy: 28 (1,0 MB): las 14 pasadas del evento 2026 (todas las `ok` y `partial`, desde 2026-10-01), 6 picos históricos por área SAR y 8 picos por nivel DMH. El pipeline no cambió: ampliar a todos los picos de la serie reconstruida exigiría releer pasadas desde Planetary Computer (≈ 35–60 KB cada una) y queda como mejora.
