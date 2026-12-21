# DMH — estaciones meteorológicas automáticas (EMAS) y lluvia observada (S23)

**Estado: `active`.** Verificado el **2026-12-21**. Pedidos con `User-Agent: PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py)`; el sitio no tiene `robots.txt` (404).

## Qué publica la DMH

| URL | Qué es |
|---|---|
| `https://www.meteorologia.gov.py/emas/` | Página «Estaciones meteorológicas automáticas» (tabla y mapa; Vue + `emas-api.js`). |
| `https://www.meteorologia.gov.py/emas/data.json` | **Foto** de la última lectura de cada estación (JSON, ~110 kB, `Last-Modified` y `ETag`). «Este archivo se actualiza automáticamente cada 3 minutos» (texto de la página). |
| `https://www.meteorologia.gov.py/precipitacion-automatica/` | Página «Precipitación Acumulada» (Vite + DataTables). Pide `data.php?fecha=AAAA-MM-DD` al cargar. |
| `https://www.meteorologia.gov.py/precipitacion-automatica/data.php?fecha=AAAA-MM-DD` | **Lluvia acumulada del día, por estación**, con historial (ver abajo). |

### `emas/data.json`

Claves: `actualizado.{utc,local}` (hora de generación), `estados` (clases de retraso con `min_value`/`max_value` en **horas**: `actualizado` 0–2, `retraso_normal` 3–72, `retraso_persistente` 73–240, `retraso_correctivo` 241–720, `inactivo` ≥ 721) y `estaciones` (97 el 2026-12-21; clave = código). Cada estación: `metadatos` (`id`, `codigo`, `codigo_omm`, `nombre`, `ciudad`, `departamento`, `estado`, `altura`, `latitud`, `longitud`, `tipo_estacion`, `red`, `estado_transmision`), `tiene_datos` y `ultima_observacion` (`fecha.{utc,local}`, `temperatura_aire`, `humedad_relativa`, `presion_qfe/qnh`, `precipitacion {valor, unidad_medida:"mm"}`, `direccion_viento`, `velocidad_viento`, `indice_uv`, `radiacion`).

Hallazgos:
- Es **solo la última lectura**: no hay historial en ese archivo. Estaciones sin transmitir conservan una última lectura antigua (p. ej. de 2025) y la siguen mostrando como «última observación».
- `metadatos.estado_transmision` viene en `null` en 40 de las 97 estaciones, todas con lecturas (Itaipú, colaboradores y parte de la DMH): la clase se **calcula** con el retraso entre la lectura y `actualizado.utc` y los umbrales de `estados`.
- Redes (2026-12-21): Dirección de Meteorología e Hidrología 81, Itaipú Binacional 11, Red de Colaboradores 3, Federación de Cooperativas de Producción 2. Una estación figura `inactivo`. Las 97 tienen coordenadas dentro de Paraguay.
- Las horas están en UTC; la página convierte a hora local del navegador.

### `data.php?fecha=…` (el historial)

La página «Precipitación Acumulada» (bundle `…/precipitacion-automatica/dist/assets/main-7cd6d4bf.js`) llama `GET data.php?fecha=AAAA-MM-DD` y muestra la columna «**Precipitación Acumulada**». Respuesta: `{"status":"success","data":[{station_id, station_name, dmh_code, department_name, network, first_occurrence, last_occurrence, value, symbol:"mm", last_observed, difference_in_hours, tx_status}], "message":null}`. `dmh_code` = `metadatos.codigo` del feed.

- **Solo figuran las estaciones con lluvia ese día** (en las muestras no hay ningún `value` 0). Una estación ausente = «sin lluvia registrada» **o** «sin transmisión»: no se puede distinguir.
- **Hay historial**: se consultó 2010 (vacío), 2015-06-10 (con datos), 2020-01-10 (33), 2024-12-20 (39), 2025-12-20 (6), 2026-06-15 (10), 2026-12-01 (39), 2026-12-19 (41), 2026-12-20 (16). El parámetro `fecha` es el único filtro (no hay rango).
- `first_occurrence` / `last_occurrence` son la primera y la última lectura **con lluvia** del día (UTC); `last_observed` es la última lectura de la estación (UTC).
- **El «día» es el día local de Paraguay**: las horas se ven entre `fecha 03:00 UTC` y `fecha+1 03:00 UTC` (2026-12-20: de 05:00 a 02:40 del día siguiente; 2024-12-20: de 03:00 a 01:50; 2015-06-10, con UTC−4 de invierno: lecturas hasta las 03:20 del día siguiente). Excepción observada: una estación (Cooperativa Unión Curupayty) tiene lecturas hasta las 03:50 UTC del día siguiente en el total del día anterior (2026-06-15); el total diario de la DMH puede incluir hasta ~1 h del día siguiente en alguna estación.

## Semántica de `precipitacion` (qué significa el número)

La DMH **no la documenta** en ningún texto (ni leyenda, ni encabezado, ni JS: la tabla solo dice «Precipitación» y el popup «Precipitación: x mm»). Se infirió con tres evidencias independientes (2026-12-21):

1. **No es acumulado desde las 00:00.** El listado diario del 2026-12-21 daba Aeropuerto Municipal Vallemi = 0,1 mm con una única lectura con lluvia a las 08:00 UTC; las fotos de `data.json` de las 12:20 y las 12:30 UTC de esa misma estación decían `precipitacion = 0`. Si fuera «desde medianoche» habría dicho 0,1.
2. **Es el incremento de una lectura de ~10 minutos.** Las lecturas llegan cada 10 min (`ultima_observacion.fecha` avanza de a 10 min entre fotos: 12:20 → 12:30 UTC en 28 estaciones entre las fotos de las 12:33 y 12:39 UTC) y los eventos de lluvia leves del listado son lecturas sueltas de 0,1 o 0,2 mm (`first_occurrence == last_occurrence`, `value` 0,1/0,2: la resolución de un pluviómetro de balancín).
3. **El total diario del listado es la suma de esas lecturas:** estaciones con `first_occurrence ≠ last_occurrence` acumulan varias lecturas (p. ej. Vallemi 2026-12-20: 0,6 mm entre las 05:50 y las 02:40 UTC del día siguiente).

Por eso:
- **Total del día** (`emas/daily`): se publica **el valor de la DMH** (listado «Precipitación Acumulada») por día local, no una suma propia.
- **Lluvia de la última lectura** (`latest.json › rain_mm`): se publica con el rótulo «incremento de la última lectura (~10 min, inferido)»; en la web no se muestra como cifra principal.
- **No se suman fotos horarias**: cada foto trae 1 lectura de ~6 por hora, así que sumar fotos subestimaría. Los totales salen siempre del listado diario.
- «Últimas 24 horas» **no se puede derivar** con esto (el listado es por día local, y no hay lecturas intermedias): se muestra «hoy hasta ahora» y «ayer».

Lo que **no** se pudo comprobar: la fórmula exacta del total (la DMH no la publica), si los totales incluyen o no lecturas con control de calidad, y el comportamiento exacto de la ventana diaria en los bordes. Valores extremos se publican sin tocar (p. ej. el 2026-12-20 una estación del Amambay figura con 236,2 mm; no se validó contra otra fuente): la web rotula «sin control de calidad» y marca los ≥ 150 mm/día como «muy alto».

## Términos de reuso

- La página `emas/` dice: «**Acceso a Datos**: si desea acceder directamente al feed de datos de las Estaciones Meteorológicas, puede consumir directamente el archivo JSON generado por nuestro sistema» (`emas/data.json`). Es una invitación explícita al consumo automático de ese archivo.
- **No hay licencia, términos de uso ni condiciones de reuso** publicados (buscado en las páginas `emas/` y `precipitacion-automatica/`; sin `robots.txt`). Misma base que el resto de datos de la DMH del proyecto: «licencia desconocida — pendiente de verificación», atribución a la DMH y uso moderado. `data.php` es el pedido que hace la propia página (sin autenticación), pero no está anunciado como feed: se consume con la misma moderación y se retira si la DMH lo pide.

## Qué se publica (`data/published/v1/emas/`)

| Archivo | Contrato | Contenido |
|---|---|---|
| `stations.json` | `emas-stations` | Catálogo (código, código OMM, nombre, ciudad, departamento, red, `lat`/`lon`, altura, tipo, estado administrativo). Coordenadas **solo las de la fuente**; las estaciones sin coordenadas válidas en Paraguay se descartan y se cuentan (`rejected_stations`). |
| `latest.json` | `emas-latest` | Por estación: clase de transmisión **calculada** (`actualizado`, `retraso_normal`, `retraso_persistente`, `retraso_correctivo`, `inactivo`, `sin_datos`), hora UTC y retraso en horas de la última lectura, `rain_mm` de esa lectura, temperatura, humedad y viento, y lluvia de **hoy** y **ayer** (día local) derivada de `daily`. Incluye `run` (éxito/falla de la última corrida). Se reescribe en cada corrida (cada 3 h). |
| `daily/AAAA.json` | `emas-daily` | Totales por día local y estación (`[código, mm, primera lluvia UTC, última lluvia UTC, rev, mm anterior]`). Un día presente con lista vacía = consultado y sin lluvia en ninguna estación. **`rev`** cuenta las veces que la DMH cambió el total ya publicado (datos que llegan tarde); `prev_mm` es el valor anterior. |
| `recent.json` | `emas-recent` | Ventana móvil de 48 h de la última lectura de cada estación **por corrida** (muestra cada 3 h, no la serie de 10 min). Upsert por (estación, hora UTC). |

Reglas:
- **Estación al día** = clase `actualizado` (última lectura de hace menos de 3 h); `retraso_normal` = 3–72 h. Para «Lluvia medida cerca» la web solo usa estaciones **al día**.
- `today_mm`/`yesterday_mm`: el total de la DMH si la estación figura; **0** solo si el día se consultó y la estación transmitió (hoy: está `actualizado`; ayer: hay una lectura posterior al cierre del día); **null** (sin dato) en cualquier otro caso. La web escribe «sin lluvia registrada», nunca «0 mm medidos».
- Valores fuera de rango físico (lectura > 100 mm/10 min, día > 600 mm, temperatura fuera de −20…55 °C, humedad fuera de 0…100 %, viento > 80 m/s) se descartan (null) y se cuentan; no se corrigen.

## Ingesta

`python -m pronostica_pipelines ingest emas [--days N] [--since AAAA-MM-DD]` (módulo `pronostica_pipelines/emas.py`, adaptador `adapters/dmh_emas.py`):

- Por corrida: **1** pedido a `emas/data.json` + **1 por día local reconsultado** (por defecto hoy y ayer; 2 s de pausa entre pedidos de `data.php`).
- Falla suave: si la DMH no responde se conservan los archivos publicados y `latest.json › run` queda en `failed`/`partial` con el error; el comando termina en 0.
- Idempotente: reejecutar con los mismos datos no cambia ningún archivo (la hora de generación solo cambia si cambia el contenido; `latest.json` cambia en cada corrida por la hora de lectura).
- `--since` reconsulta el listado diario desde una fecha (relleno histórico: ~2 s por día).
- Flujo `emas.yml`: cron `7 1-23/3 * * *` (cada 3 h, minuto 7; incluye las 07 UTC), grupo de concurrencia propio, `--days 8` a las 07 UTC (completar datos tardíos), commit solo de `data/published/v1/emas` con reintento `git pull --rebase`; la ingesta diaria también reintenta el push. `pages.yml` se vuelve a ejecutar al terminar `emas`.

## Crecimiento esperado

Medido con el relleno 2025-01-01 → 2026-12-21 (720 días consultados, ~2 s por pedido): `daily/2025.json` = 773 kB (año completo) y `daily/2026.json` = 554 kB hasta el 21-12; esperable ≈ 0,8 MB por año (el tamaño depende de cuánto llueva). Además: `stations.json` ≈ 40 kB (estable); `latest.json` ≈ 31 kB y `recent.json` ≈ 10–40 kB, que se reescriben cada hora (en el historial de git, ≈ 24 commits por día de unos pocos kB cada uno).

## Límites que la web declara

- «Medido por la DMH (estación automática)»; **sin control de calidad**; una estación mide un punto.
- Ausente del listado ≠ 0 medido.
- Hoy y ayer son por día local de Paraguay; las horas se muestran en hora de Paraguay.
- Estaciones sin transmitir al día aparecen en gris, sin valor de lluvia de hoy; no se usan para «lluvia medida cerca».
- La lluvia observada **no** entra en el pronóstico del nivel del río.
