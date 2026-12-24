# Lugares y límites administrativos de Paraguay (S27)

Para la búsqueda nacional (departamento, distrito, ciudad, barrio, localidad) de `LocationPicker` se publica un **índice estático** `data/published/v1/places/index.json`
(contrato `places-index`). Se busca en el navegador, sin enviar el texto a ningún servidor; la búsqueda de direcciones exactas (calle y número) sigue usando Nominatim, solo si la persona lo pide.

## Fuente elegida: OpenStreetMap (Overpass), ODbL 1.0

| Campo | Valor |
|---|---|
| Fuente | OpenStreetMap vía Overpass API (`pronostica_pipelines/places.py`, `python -m pronostica_pipelines places build`, manual) |
| Licencia | ODbL 1.0 (datos © colaboradores de OpenStreetMap) |
| Atribución | © OpenStreetMap contributors (ODbL), visible en la búsqueda y en `docs/` |
| Consulta | una por departamento (`admin_level=4`, 18 + Capital): relaciones `admin_level` 6–10 con nombre y nodos `place=city|town|village|hamlet|suburb|neighbourhood|quarter` con nombre |
| Qué se publica | nombre, tipo, departamento, centro (4 decimales ≈ 10 m) y, solo para departamentos y distritos, la caja `[sur, oeste, norte, este]`. **Sin polígonos**. |
| Derivado | el índice es una base derivada de OSM: se redistribuye bajo ODbL con atribución |

## Resultado de la corrida (2026-12-23, datos OSM del 2026-12-23 17:25 UTC)

`places build`: **2 581 lugares** — 18 departamentos, 138 distritos, 235 ciudades/pueblos, 1 023 barrios y 1 167 localidades — en **118 KB** (36 KB comprimido). Una consulta por departamento, ≈ 1 min en total;
el servidor principal de Overpass estuvo saturado (502/429) durante la sesión, así que el script rota entre `overpass.openstreetmap.fr` y `overpass-api.de` con reintentos y guarda cada respuesta en `data/raw/places/` (ignorado por git) para poder reanudar.
Hay 138 distritos con caja de los ~260 oficiales: **faltan más de 100**. Cuando un distrito no está mapeado como relación, su cabecera aparece igual como «ciudad» (punto).

## Por qué no el INE

El INE (Paraguay) publica cartografía censal (departamentos, distritos, barrios y localidades del Censo 2022) pero **no pudimos verificar una licencia abierta**: ya figura en `DATA_LICENSES.md`
(§ INE) como «licencia desconocida — pendiente de verificación» y la descarga la genera JavaScript. Sin una licencia explícita no se redistribuye. Si el INE confirma por escrito una licencia
abierta, se puede reemplazar o complementar la fuente (los límites oficiales de distritos son ~260; OSM tiene menos mapeados).

## Limitaciones

- Cobertura según OSM: faltan distritos y localidades (los barrios de ciudades chicas están menos mapeados que los de Asunción). **No es un límite oficial** ni sirve para trámites.
- El «centro» de una relación es el que calcula Overpass (centro de su caja), no el casco urbano: para un distrito grande el punto puede caer en el campo. Por eso se publican también las ciudades como puntos.
- Duplicados (mismo nombre y tipo a < 2 km en el mismo departamento) se unifican; homónimos en distintos departamentos se conservan y la lista muestra el departamento.
- Nombres tal como están en OSM (algunos en guaraní o con variantes); la búsqueda ignora acentos y mayúsculas y tolera una letra mal escrita.
