# DMH — automatic river level stations (S19 → S33)

**Idioma / Language:** [Español](dmh-automaticas.md) · [English](dmh-automaticas.en.md)

**Status: `activa` (active) since S33 (28-12-2026).** Experimental and unofficial. They were not ingested in S19 (no code, coordinates
or series); S33 decided to use them by accumulating our own series and using approximate locations.

## Source

`https://www.meteorologia.gov.py/nivel-rio/indexautomatica.php` (no account). HTML table with `ESTACIÓN`, `FECHA`, `NIVEL DEL DÍA` and
`VARIACIÓN DIARIA`; the page says it updates every 10 minutes but only shows the latest reading. It declares UTF-8 but arrives as
latin-1 (both are tried). `MANTENIMIENTO` (maintenance) and `S/D` (no data) carry no number. 1 request every 3 h (`emas.yml`) with
`User-Agent: PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py)`.

Command: `python -m pronostica_pipelines ingest automaticas` → `data/published/v1/automaticas/stations.json` (`auto-stations` contract).
Each station is keyed by its name exactly as shown in the table (`pipelines/config/auto_stations.yml`); if DMH renames it, the row is
reported as unrecognised. Soft failure: with no response or no recognised station nothing is overwritten.

## Stations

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

Locations are **approximate** (town or bridge in OpenStreetMap, © OSM contributors, ODbL), not the sensor's. Naranjahai is listed by
the source under «Río Paraguay»; the source's label is kept.

## How they are used

- `/estaciones`: grouped by river, with a page, chart and table. **No gauge zero or alert levels are published**: they are not compared
  with anything and do not feed any model.
- A reading dated more than 2 days ago is flagged as outdated.
- `/me-llega-el-agua`, outside the map: if a current automatic station of another river or lake is within 100 km and closer than the
  conventional one, its level, daily change and date are shown, with no verdict about water reaching the place. Not used in the Chaco.
- Alberdi and Pilar: if the automatic reading is dated later than the conventional one, it is shown as «lectura más reciente
  (automática)» *("latest reading (automatic)")*. **It does not replace it** nor enter any computation: there is no overlapping history
  to tell whether both gauges agree. On 28-12 the automatic ones read 10.55 m (Alberdi) and 9.51 m (Pilar) with +11 and +9 cm change;
  the conventional ones on 27-12 read 10.37 and 9.37 m (about 5–7 cm from the previous-day value implied by the change).

## Limits

- Our series starts on 28-12-2026 and has no quality control (e.g. Naranjahai publishes a +543 cm change).
- Within a day the last reading seen is kept.
- Pending: ask DMH for the official list with code, coordinates, gauge zero and 10-minute readings.
