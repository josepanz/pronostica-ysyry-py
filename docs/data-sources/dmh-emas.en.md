# DMH — automatic weather stations (EMAS) and observed rain (S23)

**Idioma / Language:** [Español](dmh-emas.md) · [English](dmh-emas.en.md)

**Status: `active`.** Verified on **2026-12-21**. Requests with `User-Agent: PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py)`; the site has no `robots.txt` (404).

## What DMH publishes

| URL | What it is |
|---|---|
| `https://www.meteorologia.gov.py/emas/` | «Estaciones meteorológicas automáticas» ("Automatic weather stations") page (table and map; Vue + `emas-api.js`). |
| `https://www.meteorologia.gov.py/emas/data.json` | **Snapshot** of the latest reading of each station (JSON, ~110 kB, `Last-Modified` and `ETag`). «Este archivo se actualiza automáticamente cada 3 minutos» ("This file is updated automatically every 3 minutes", page text). |
| `https://www.meteorologia.gov.py/precipitacion-automatica/` | «Precipitación Acumulada» ("Accumulated Precipitation") page (Vite + DataTables). Requests `data.php?fecha=AAAA-MM-DD` on load. |
| `https://www.meteorologia.gov.py/precipitacion-automatica/data.php?fecha=AAAA-MM-DD` | **Accumulated rain of the day, per station**, with history (see below). |

### `emas/data.json`

Keys: `actualizado.{utc,local}` (generation time), `estados` (delay classes with `min_value`/`max_value` in **hours**: `actualizado` 0–2, `retraso_normal` 3–72, `retraso_persistente` 73–240, `retraso_correctivo` 241–720, `inactivo` ≥ 721) and `estaciones` (97 on 2026-12-21; key = code). Each station: `metadatos` (`id`, `codigo`, `codigo_omm`, `nombre`, `ciudad`, `departamento`, `estado`, `altura`, `latitud`, `longitud`, `tipo_estacion`, `red`, `estado_transmision`), `tiene_datos` and `ultima_observacion` (`fecha.{utc,local}`, `temperatura_aire`, `humedad_relativa`, `presion_qfe/qnh`, `precipitacion {valor, unidad_medida:"mm"}`, `direccion_viento`, `velocidad_viento`, `indice_uv`, `radiacion`).

Findings:
- It is **only the latest reading**: there is no history in that file. Stations that are not transmitting keep an old last reading (e.g. from 2025) and keep showing it as the «última observación» ("latest observation").
- `metadatos.estado_transmision` is `null` in 40 of the 97 stations, all with readings (Itaipú, collaborators and part of DMH): the class is **computed** from the delay between the reading and `actualizado.utc` and the thresholds in `estados`.
- Networks (2026-12-21): Dirección de Meteorología e Hidrología 81, Itaipú Binacional 11, Red de Colaboradores 3, Federación de Cooperativas de Producción 2. One station is listed as `inactivo`. All 97 have coordinates within Paraguay.
- Times are in UTC; the page converts to the browser's local time.

### `data.php?fecha=…` (the history)

The «Precipitación Acumulada» page (bundle `…/precipitacion-automatica/dist/assets/main-7cd6d4bf.js`) calls `GET data.php?fecha=AAAA-MM-DD` and shows the column «**Precipitación Acumulada**». Response: `{"status":"success","data":[{station_id, station_name, dmh_code, department_name, network, first_occurrence, last_occurrence, value, symbol:"mm", last_observed, difference_in_hours, tx_status}], "message":null}`. `dmh_code` = the feed's `metadatos.codigo`.

- **Only stations with rain that day are listed** (in the samples there is no `value` of 0). An absent station = "no rain recorded" **or** "no transmission": they cannot be told apart.
- **There is history**: queried 2010 (empty), 2015-06-10 (with data), 2020-01-10 (33), 2024-12-20 (39), 2025-12-20 (6), 2026-06-15 (10), 2026-12-01 (39), 2026-12-19 (41), 2026-12-20 (16). The `fecha` parameter is the only filter (there is no range).
- `first_occurrence` / `last_occurrence` are the first and last reading **with rain** of the day (UTC); `last_observed` is the station's last reading (UTC).
- **The "day" is Paraguay's local day**: times appear between `fecha 03:00 UTC` and `fecha+1 03:00 UTC` (2026-12-20: from 05:00 to 02:40 of the next day; 2024-12-20: from 03:00 to 01:50; 2015-06-10, with winter UTC−4: readings up to 03:20 of the next day). Observed exception: one station (Cooperativa Unión Curupayty) has readings up to 03:50 UTC of the next day in the previous day's total (2026-06-15); DMH's daily total may include up to ~1 h of the next day at some station.

## Semantics of `precipitacion` (what the number means)

DMH **does not document it** in any text (no legend, header or JS: the table only says «Precipitación» and the popup «Precipitación: x mm»). It was inferred from three independent pieces of evidence (2026-12-21):

1. **It is not accumulated since 00:00.** The daily listing of 2026-12-21 gave Aeropuerto Municipal Vallemi = 0,1 mm with a single reading with rain at 08:00 UTC; the 12:20 and 12:30 UTC snapshots of `data.json` for that same station said `precipitacion = 0`. If it were "since midnight" it would have said 0,1.
2. **It is the increment of one ~10-minute reading.** Readings arrive every 10 min (`ultima_observacion.fecha` advances by 10 min between snapshots: 12:20 → 12:30 UTC in 28 stations between the 12:33 and 12:39 UTC snapshots) and the light rain events in the listing are isolated readings of 0,1 or 0,2 mm (`first_occurrence == last_occurrence`, `value` 0,1/0,2: the resolution of a tipping-bucket rain gauge).
3. **The listing's daily total is the sum of those readings:** stations with `first_occurrence ≠ last_occurrence` accumulate several readings (e.g. Vallemi 2026-12-20: 0,6 mm between 05:50 and 02:40 UTC of the next day).

Therefore:
- **Daily total** (`emas/daily`): **DMH's value** is published (the «Precipitación Acumulada» listing) per local day, not a sum of our own.
- **Rain of the latest reading** (`latest.json › rain_mm`): published with the label «incremento de la última lectura (~10 min, inferido)» ("increment of the latest reading (~10 min, inferred)"); the web does not show it as the main figure.
- **Hourly snapshots are not summed**: each snapshot carries 1 reading out of ~6 per hour, so summing snapshots would underestimate. Totals always come from the daily listing.
- "Last 24 hours" **cannot be derived** from this (the listing is per local day, and there are no intermediate readings): «hoy hasta ahora» ("today so far") and «ayer» ("yesterday") are shown.

What could **not** be checked: the exact formula of the total (DMH does not publish it), whether or not the totals include quality-controlled readings, and the exact behavior of the daily window at its edges. Extreme values are published untouched (e.g. on 2026-12-20 a station in Amambay shows 236,2 mm; it was not validated against another source): the web labels it «sin control de calidad» ("no quality control") and marks values ≥ 150 mm/day as «muy alto» ("very high").

## Reuse terms

- The `emas/` page says: «**Acceso a Datos**: si desea acceder directamente al feed de datos de las Estaciones Meteorológicas, puede consumir directamente el archivo JSON generado por nuestro sistema» ("**Data Access**: if you wish to access the weather station data feed directly, you can consume the JSON file generated by our system directly") (`emas/data.json`). It is an explicit invitation to consume that file automatically.
- **No license, terms of use or reuse conditions** are published (searched on the `emas/` and `precipitacion-automatica/` pages; no `robots.txt`). Same basis as the rest of the project's DMH data: «licencia desconocida — pendiente de verificación» ("unknown license — pending verification"), attribution to DMH and moderate use. `data.php` is the request the page itself makes (without authentication), but it is not announced as a feed: it is consumed with the same moderation and will be removed if DMH asks.

## What is published (`data/published/v1/emas/`)

| File | Contract | Contents |
|---|---|---|
| `stations.json` | `emas-stations` | Catalog (code, WMO code, name, city, department, network, `lat`/`lon`, altitude, type, administrative status). Coordinates **only those from the source**; stations without valid coordinates in Paraguay are discarded and counted (`rejected_stations`). |
| `latest.json` | `emas-latest` | Per station: **computed** transmission class (`actualizado`, `retraso_normal`, `retraso_persistente`, `retraso_correctivo`, `inactivo`, `sin_datos`), UTC time and delay in hours of the latest reading, `rain_mm` of that reading, temperature, humidity and wind, and rain for **today** and **yesterday** (local day) derived from `daily`. Includes `run` (success/failure of the last run). Rewritten on each run (every 3 h). |
| `daily/AAAA.json` | `emas-daily` | Totals per local day and station (`[código, mm, primera lluvia UTC, última lluvia UTC, rev, mm anterior]`, i.e. code, mm, first rain UTC, last rain UTC, rev, previous mm). A day present with an empty list = queried and no rain at any station. **`rev`** counts the times DMH changed an already published total (data arriving late); `prev_mm` is the previous value. |
| `recent.json` | `emas-recent` | 48 h moving window of each station's latest reading **per run** (a sample every 3 h, not the 10-min series). Upsert by (station, UTC time). |

Rules:
- **Up-to-date station** = class `actualizado` (latest reading less than 3 h old); `retraso_normal` = 3–72 h. For «Lluvia medida cerca» ("Rain measured nearby") the web only uses **up-to-date** stations.
- `today_mm`/`yesterday_mm`: DMH's total if the station is listed; **0** only if the day was queried and the station transmitted (today: it is `actualizado`; yesterday: there is a reading after the end of the day); **null** (no data) in any other case. The web writes «sin lluvia registrada» ("no rain recorded"), never «0 mm medidos» ("0 mm measured").
- Values outside the physical range (reading > 100 mm/10 min, day > 600 mm, temperature outside −20…55 °C, humidity outside 0…100 %, wind > 80 m/s) are discarded (null) and counted; they are not corrected.

## Ingestion

`python -m pronostica_pipelines ingest emas [--days N] [--since AAAA-MM-DD]` (module `pronostica_pipelines/emas.py`, adapter `adapters/dmh_emas.py`):

- Per run: **1** request to `emas/data.json` + **1 per re-queried local day** (by default today and yesterday; 2 s pause between `data.php` requests).
- Soft failure: if DMH does not respond, the published files are kept and `latest.json › run` is left as `failed`/`partial` with the error; the command exits with 0.
- Idempotent: rerunning with the same data changes no file (the generation time only changes if the content changes; `latest.json` changes on each run because of the reading time).
- `--since` re-queries the daily listing from a date (historical backfill: ~2 s per day).
- `emas.yml` workflow: cron `7 1-23/3 * * *` (every 3 h, minute 7; includes 07 UTC), its own concurrency group, `--days 8` at 07 UTC (to fill in late data), commit of `data/published/v1/emas` only, with a `git pull --rebase` retry; the daily ingestion also retries the push. `pages.yml` runs again when `emas` finishes.

## Expected growth

Measured with the backfill 2025-01-01 → 2026-12-21 (720 days queried, ~2 s per request): `daily/2025.json` = 773 kB (full year) and `daily/2026.json` = 554 kB up to 21-12; ≈ 0,8 MB per year is to be expected (the size depends on how much it rains). In addition: `stations.json` ≈ 40 kB (stable); `latest.json` ≈ 31 kB and `recent.json` ≈ 10–40 kB, which are rewritten every hour (in the git history, ≈ 24 commits per day of a few kB each).

## Limits the web states

- «Medido por la DMH (estación automática)» ("Measured by DMH (automatic station)"); **no quality control**; a station measures a point.
- Absent from the listing ≠ 0 measured.
- Today and yesterday are by Paraguay's local day; times are shown in Paraguay time.
- Stations not transmitting up to date appear in gray, with no rain value for today; they are not used for "rain measured nearby".
- Observed rain does **not** enter the river level forecast.
