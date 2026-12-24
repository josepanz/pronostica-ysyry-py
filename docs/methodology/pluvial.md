# Metodología — anegamiento por lluvia (S20)

**Idioma / Language:** [Español](pluvial.md) · [English](pluvial.en.md)

> Indicador **experimental, no oficial**, separado del riesgo del río. No es un mapa de anegamiento ni un pronóstico.

## Qué es
Un lugar tiene «riesgo de anegamiento por lluvia» cuando (a) cae en una **hondonada** del relieve (o a ≤ 2 celdas ≈ 60 m)
**y** (b) se pronostica **lluvia fuerte** en las fechas elegidas. Puede pasar aunque el río no llegue.

## Hondonadas (pipeline `python -m pronostica_pipelines pluvial build`)
- Entrada: DSM Copernicus GLO-30 del piloto (Gran Asunción–Limpio, 1440×1260, ~30 m) y las mismas semillas del río que los escenarios.
- **Priority-Flood con punteros** (Barnes et al. 2014): el agua sale por los bordes de la grilla y por el cauce del río Paraguay.
  `profundidad_de_relleno = nivel_de_relleno − elevación` (cuánta agua cabe antes de rebalsar). Cada celda apunta a la vecina por la
  que fue alcanzada; recorriendo ese árbol al revés se obtiene el **área aportante** (acumulación de flujo, en celdas).
- **Clases** (uint8, banda 1): 0 sin hondonada · 1 somera (profundidad ≥ 0,5 m) · 2 profunda (≥ 1 m); manchas de < 4 celdas conectadas
  (≈ 0,36 ha) se descartan como ruido de un píxel. Banda 2: área aportante en clases (<4, 4–15, 16–63, 64–255, ≥256 celdas).
  Los umbrales 0,5 m / 1 m / 4 celdas son **criterio propio de diseño**, no valores de una fuente (constan en el manifest).
- Resultado en el piloto: 48 498 celdas someras y 43 710 profundas ≈ 79 km² (de ~1 600 km²). Artefacto: `pluvial/ponding-gran-asuncion-limpio.tif`
  (COG, 2 bandas, 0,63 MB) + `pluvial/manifest.json` (contrato `pluvial-manifest`).

## Límites (importantes)
- El DSM incluye **edificios, árboles, puentes y terraplenes**: una «hondonada» puede ser un obstáculo con alcantarilla en la realidad o un
  error del modelo. El error vertical es de metros: la clase indica **susceptibilidad, no profundidad de agua**.
- **La red pluvial oficial (municipalidades, ESSAP, MOPC) no es pública**: la capacidad de desagüe **no se modela**. Los drenes, zanjas y
  alcantarillas de OpenStreetMap (`waterway=drain|ditch`, `tunnel=culvert`; capa `hydro/osm-pilot-drainage`, ODbL) se muestran en `/mapa` solo
  como contexto, con esa advertencia; están muy incompletos.
- Arroyos y canales no son desagües en el cálculo (solo bordes y río Paraguay): sus zonas bajas aparecen como hondonada.
- No hay validación con eventos reales de anegamiento: no se afirma exactitud. Solo existe para el piloto.

## Lluvia fuerte: umbrales (NO oficiales)
La DMH no publica un umbral numérico único (sus avisos recientes hablan de acumulados de 40–150 mm). Se usan referencias generales, rotuladas como tales:

| Umbral | Valor | Origen |
|---|---|---|
| Día de lluvia fuerte | ≥ 20 mm/día | índice R20mm (ETCCDI/OMM), <https://etccdi.pacificclimate.org/list_27_indices.shtml> |
| Lluvia por intensidad | ≥ 7,6 mm/h | clasificación de la AMS (heavy rain), tal como la cita Wikipedia «Rain»; el glosario AMS devolvió 403 al consultarlo |
| Día de lluvia muy fuerte | ≥ 50 mm/día | orden de los acumulados de los avisos recientes de la DMH; **criterio propio** |
| Probabilidad mínima | ≥ 50 % | «más probable que no»; **criterio propio** |

Aviso: `warning` si el lugar está en una hondonada **y** (lluvia muy fuerte o hondonada profunda con lluvia fuerte); `watch` si está en o junto a una
hondonada y hay lluvia fuerte; sin lluvia fuerte no hay aviso. Código: `apps/web/lib/citizen/{rain,pluvial}.ts` (tests `placeRain`, `pluvial`).

## Pronóstico de lluvia por lugar
Se consulta desde el navegador (`api.open-meteo.com/v1/forecast`, `forecast_days=16`, `daily=precipitation_sum,precipitation_probability_max`,
`hourly=precipitation`, zona `America/Asuncion`); atribución «Weather data by Open-Meteo.com (CC BY 4.0)». Cantidad y probabilidad son de un modelo y
fallan más cuanto más lejos. Más allá de 16 días no se muestra lluvia (no hay pronóstico estacional de lluvia gratuito y evaluable incorporado).

## Dónde se ve (S21)
- **Capa del mapa** «Zonas donde se junta el agua de lluvia» (opcional, apagada por defecto) en `/mapa`, `/me-llega-el-agua` y `/escenarios`: el raster publicado
  (`pluvial/ponding-gran-asuncion-limpio.tif`, banda 1) se decodifica en el navegador con geotiff.js y se dibuja como fuente `image` de MapLibre con los límites del manifest
  (mismo enfoque que las máscaras SAR). Dos clases: **somera** (relleno ≥ 0,5 m) y **profunda** (≥ 1,0 m), con los umbrales leídos del manifest; los colores salen de los tokens
  `--color-ponding-shallow` / `--color-ponding-deep` (claro y oscuro). El pie repite los límites: DSM con edificios y árboles, solo área piloto, sin validar con eventos reales, y
  desagüe no modelado porque la red pluvial oficial no es pública. Los drenes y alcantarillas de OSM (solo contexto, línea violeta punteada, desde el zoom 10) se activan desde el mismo panel.
- **Ficha del punto de `/mapa`**: «Anegamiento por lluvia»: dentro de una hondonada somera/profunda, a menos de 60 m de una, o ninguna; «fuera del área piloto» fuera del recorte del manifest.
  Más el aviso (hondonada + lluvia fuerte en los 16 días) con la misma regla de arriba.
- Código: `lib/pluvial/{raster,overlay}.ts` (consulta por coordenadas y dibujo; tests `pluvialRaster`, que además comprueba el raster publicado contra `stats` del manifest), `components/PondingLayerPanel.tsx`.
