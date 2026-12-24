# Períodos de retorno del nivel del río Paraguay en Asunción (S25)

**Idioma / Language:** [Español](return-periods.md) · [English](return-periods.en.md)

> «¿Qué tan seguido llega el río a esta altura?» Estadística de los máximos anuales **del pasado**: no es un pronóstico, no dice si el río va a subir y supone un clima que no cambia. Se muestran DOS cálculos separados, el del BID y el nuestro, y la diferencia entre ambos.

## Qué quiere decir «1 en 100 años»

Es una **probabilidad de 1 % de que ese nivel se alcance o se supere en un año cualquiera** (1/T). No es «una vez cada cien años»: puede ocurrir dos años seguidos, o ninguna vez en 300 años. 1 en 2 = 50 % cada año; 1 en 10 = 10 %; 1 en 500 = 0,2 %.

## Fuente 1 — BID (no recalculada)

Nota Técnica **IDB-TN-02494**, *Riesgo de inundación en Bañados de Asunción: efectos del cambio climático* (BID, División de Vivienda y Desarrollo Urbano, abril 2023). Sección 4.6 «Análisis extremal», **Tabla 4**, página impresa **74** (página 77 del PDF). Distribución GEV (`genextreme`) elegida por menor error cuadrático medio entre CDF; serie de niveles del puerto de Asunción 1904-01-01 → 2019-12-31 (117 años; el BID trunca la serie al 01/01/2020 y avisa de un cambio de tendencia hacia 1975). Cero de la regla = 54,04 m s.n.m. (sección 4.5, p. 71).

| Período de retorno | Nivel BID (m s.n.m.) | Escala (m) = m s.n.m. − 54,04 |
|---|---|---|
| 2 años | 59,18 | 5,14 |
| 5 | 60,51 | 6,47 |
| 10 | 61,21 | 7,17 |
| 25 | 61,93 | 7,89 |
| 50 | 62,37 | 8,33 |
| 100 | 62,74 | 8,70 |
| 500 | 63,39 | 9,35 |

Transcripción manual desde el PDF (`pipelines/curated/return_periods_bid.yml`). El sitio del BID bloquea descargas automáticas (Cloudflare); el PDF se leyó el 2026-12-23 desde una copia de web.archive.org del mismo URL. El texto del PDF viene desordenado por el maquetado: se comprobó que las 7 cotas están en el orden de los 7 períodos y crecen. El BID **no publica intervalos de confianza** en ese PDF; el Anejo IV con los parámetros no estaba en el documento consultado.

## Fuente 2 — nuestro análisis (`pronostica_pipelines/returnperiods.py`)

- **Datos**: máximos anuales = mayor lectura **diaria** del año calendario. Dos muestras (no independientes entre sí):
  - `annp-1980-2025`: extremos anuales ANNP transcriptos de un gráfico (46 años, sin segundo lector).
  - `reconstruida-1910-2025`: serie reconstruida (DMH desde 2021; antes, Puerto Pilcomayo + offset por época) con la regla de **≥ 90 % de días con dato** por año (101 años; los demás se descartan porque un hueco podría esconder el pico).
  - El año en curso (2026) **no entra** al ajuste: la crecida no terminó.
- **Modelos**: GEV y Gumbel por máxima verosimilitud (SciPy). Se comparan por AICc.
- **Intervalos**: bootstrap **paramétrico** (1000 muestras simuladas del modelo ajustado, reajuste y percentiles 2,5–97,5 %), semilla fija `20261223` → reproducible. Los ajustes degenerados se descartan y se cuentan (`n_failed`, 0 en la corrida publicada).
- **Titular**: regla fija (no se elige a posteriori): la muestra más larga y, dentro de ella, la distribución con menor AICc → `reconstruida-1910-2025-gev` (ξ = −0,27, cola acotada).

### Resultados (corrida 2026-12-23, escala del puerto, m)

| T (años) | BID | Propio (titular), IC 95 % | Diferencia |
|---|---|---|---|
| 2 | 5,14 | 4,97 (4,62–5,30) | −0,17 |
| 5 | 6,47 | 6,33 (5,95–6,66) | −0,14 |
| 10 | 7,17 | 7,03 (6,60–7,37) | −0,14 |
| 25 | 7,89 | 7,73 (7,18–8,13) | −0,16 |
| 50 | 8,33 | 8,15 (7,48–8,66) | −0,18 |
| 100 | 8,70 | 8,49 (7,69–9,11) | −0,21 |
| 500 | 9,35 | 9,08 (7,97–9,98) | −0,27 |

El valor del BID cae dentro de nuestro intervalo en las 7 frecuencias. Los otros tres ajustes (ANNP 1980–2025 GEV/Gumbel y reconstruida Gumbel) están en el JSON y en la tabla «Todos los ajustes propios» de la web: el Gumbel sobre-extrapola la cola (11,2 m a 100 años con la serie larga) y tiene peor AICc (392,99 vs 381,39).

### Por qué difieren (hipótesis, no demostradas)

Nuestro valor es 0,14–0,27 m menor. Posibles causas: (1) el BID usa la serie propia de la DMH desde 1904 y nosotros una reconstrucción con offset que **subestima los picos grandes** (el máximo de 1983 reconstruido es 8,83 m frente a 9,01 m oficial, −0,18 m); (2) la muestra termina en 2025, con años bajos recientes (2021–2025); (3) distinta estimación de parámetros (el BID no publica los suyos).

## Dónde cae el nivel de hoy

`lib/returnPeriods.ts`: se ubica el nivel entre dos columnas de la tabla (sin interpolar un «T exacto»: una cifra tipo «1 en 93 años» daría una precisión falsa). Con Asunción a 8,68 m (2026-12-22): según el BID entre 1 en 50 y 1 en 100 años (1–2 % por año); según nuestro cálculo entre 1 en 100 y 1 en 500 (0,2–1 %). Etiqueta de la portada (solo con la tabla del BID, regla fija): < 1 en 2 → «Nivel habitual»; 2–10 → «Crecida frecuente»; 10–50 → «Crecida grande (poco frecuente)»; ≥ 50 → «Crecida extraordinaria». **No hay umbrales de alerta oficiales publicados de forma verificable** (las notas de prensa mencionan marcas distintas según el medio), así que no se muestran; esto no es un semáforo de riesgo ni una alerta.

## Límites

Estacionariedad supuesta (El Niño, cambio climático y cambios de cauce no están en el modelo); colas muy extrapoladas (46–101 años para hablar de 100–500); serie reconstruida y ANNP no independientes (el offset de la reconstrucción se fijó con los extremos ANNP 1980–2019); máximos diarios por año calendario (una crecida que cruza el 31 de diciembre se parte en dos años, p. ej. 2015); transcripción manual del BID y de la ANNP.

## Reproducir

`python -m pronostica_pipelines ingest return-periods` → `data/published/v1/return-periods/dmh-2000086218.json` (contrato `contracts/return-periods.schema.json`).
