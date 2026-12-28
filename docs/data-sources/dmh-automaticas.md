# DMH — estaciones automáticas de nivel del río (S19 → S33)

**Idioma / Language:** [Español](dmh-automaticas.md) · [English](dmh-automaticas.en.md)

**Estado: `activa` desde S33 (28-12-2026).** Experimental y no oficial. En S19 no se ingirieron (sin código, coordenadas ni serie);
en S33 se decidió usarlas acumulando la serie propia y con ubicaciones aproximadas.

## Fuente

`https://www.meteorologia.gov.py/nivel-rio/indexautomatica.php` (sin cuenta). Tabla HTML con `ESTACIÓN`, `FECHA`, `NIVEL DEL DÍA` y
`VARIACIÓN DIARIA`; la página dice actualizarse cada 10 minutos pero muestra solo la última lectura. Declara UTF-8 y llega en latin-1
(se prueban ambas). `MANTENIMIENTO` y `S/D` quedan sin número. 1 pedido cada 3 h (`emas.yml`), con
`User-Agent: PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py)`.

Comando: `python -m pronostica_pipelines ingest automaticas` → `data/published/v1/automaticas/stations.json` (contrato `auto-stations`).
La clave de cada estación es el nombre tal cual figura en la tabla (`pipelines/config/auto_stations.yml`); si la DMH lo cambia, la fila
queda «sin reconocer» y se informa. Falla suave: sin respuesta o sin estaciones reconocidas no se pisa nada.

## Estaciones

| id | Fila de la DMH / DMH row | 28-12-2026 | Ubicación usada / location used |
|---|---|---|---|
| `jejui-liberacion` | Río Jejuí - Liberación - Dpto. San Pedro | 0,96 m (27-12) | localidad de Liberación |
| `aguaray-santa-rosa` | Río Aguaray - Santa Rosa del Aguaray | 2,09 m | puente PY08 sobre el Aguaray Guazú |
| `ypane-azotey` | Puente RN 3 - Río Ypané - Azotey | 1,33 m | puente sobre el Ypané cerca de Azotey |
| `naranjahai` | Naranjahai - Arroyos y Esteros | 12,27 m (**24-10**, vieja) | Puerto Naranjahai |
| `alberdi` | Alberdi | 10,55 m | la de la convencional de Alberdi |
| `pilar` | Pilar | 9,51 m | la de la convencional de Pilar |
| `tebicuary-yuty` | Yuty - Río Tebicuary | 4,40 m | ciudad de Yuty |
| `tebicuary-villa-florida` | Villa Florida - Río Tebicuary | 5,56 m | puente PY01 sobre el Tebicuary |
| `ypacarai-san-bernardino` | CNSB - San Bernardino | 1,36 m | ciudad de San Bernardino |
| `yukyry-aregua` | Aregua - Arroyo Yukyrymi | **mantenimiento** | ciudad de Areguá |
| `yhaguy-arroyos-y-esteros` | Arroyos y Esteros - Rio Yhahuy | 0,04 m (**20-02**, vieja) | puente PY03 sobre el Yhaguy |

Las ubicaciones son **aproximadas** (localidad o puente en OpenStreetMap, © colaboradores de OSM, ODbL), no la del sensor. Naranjahai
figura en la tabla bajo «Río Paraguay»; se respeta el rótulo de la fuente.

## Cómo se usan

- `/estaciones`: agrupadas por río, con página, gráfico y tabla. **No hay cero de escala ni niveles de alerta publicados**: no se
  comparan con nada ni alimentan modelos.
- Lectura con fecha de más de 2 días: «desactualizada».
- `/me-llega-el-agua`, fuera del mapa: si una automática vigente de otro río o lago está a menos de 100 km y más cerca que la
  convencional, se muestra su nivel, variación y fecha, sin decir si el agua llega. No se usa en el Chaco.
- Alberdi y Pilar: si la automática tiene una fecha posterior a la convencional, se muestra como «lectura más reciente
  (automática)». **No la reemplaza** ni entra en los cálculos: no hay historia superpuesta para saber si ambas escalas coinciden. El
  28-12 la automática marcaba 10,55 m (Alberdi) y 9,51 m (Pilar) con +11 y +9 cm de variación; la convencional del 27-12, 10,37 y 9,37 m
  (la diferencia con el valor del día anterior que se deduce de la variación es de unos 5–7 cm).

## Límites

- La serie propia empieza el 28-12-2026 y no tiene control de calidad (p. ej. Naranjahai publica +543 cm de variación).
- Dentro de un mismo día queda la última lectura vista.
- Pendiente: pedir a la DMH el listado oficial con código, coordenadas, cero de escala y lecturas de 10 minutos.
