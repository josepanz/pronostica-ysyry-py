# DMH — automatic river level stations (S19)

**Idioma / Language:** [Español](dmh-automaticas.md) · [English](dmh-automaticas.en.md)

**Status: `planned (sin datos)`** (planned, no data). Verified again on **2026-12-21**; no adapter or ingestion was implemented because the source does not
publish what is needed (station code, coordinates or series). Nothing was guessed from the names.

## What was consulted (1 request per page, `User-Agent: PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py)`, pause of ≥ 3 s)

| URL | Result |
|---|---|
| `https://www.meteorologia.gov.py/nivel-rio/indexautomatica.php` | HTTP 200, HTML of ~123 kB. One table per river with **11 rows** in 5 groups (Paraguay River 6, Tebicuary River 2, Ypacaraí Lake 1, Yukyrymi River 1, Yhaguy River 1). Columns: `ESTACIÓN` (station), `FECHA` (date), `NIVEL DEL DÍA` (level of the day), `VARIACIÓN DIARIA` (daily change). |
| `…/wp-content/themes/dmh/assets/plugins/productos/nivel-rio-automaticas.js?ver=1.1` | HTTP 200, 461 bytes: only configures DataTables (no data requests). |
| `https://www.meteorologia.gov.py/ysyry/` | HTTP 200. It is the Asunción forecast chart (already covered by the DMH adapter); it has no automatic stations. |
| `https://www.meteorologia.gov.py/emas/` (301 from `http://`) | HTTP 200. These are **automatic weather stations** (temperature, humidity, pressure, rain, wind, UV, radiation), **not river level**. It provides metadata (code, WMO code, latitude, longitude) and declares an open feed `https://www.meteorologia.gov.py/emas/data.json` (updated every 3 min). **It was not downloaded**: it is out of scope for this task (level); see "Lead" below. |

## What exists and what is missing (`indexautomatica.php`)

- **Available** (date 2026-12-21): station name, date of the last datum, level of the day (m) and daily change (cm). Examples: «Río Jejuí - Liberación - Dpto. San Pedro» 0.97 m (21-12-2026), «Alberdi» 9.12 m (21-12-2026), «Pilar» 6.53 m (10-12-2026).
- **Missing**:
  - **Station code**: there is none in the table, in `data-*` attributes or in scripts. The rows have no links (there is no equivalent to `vermas_convencional.php?code=…`; there is no `vermas_*` on the page).
  - **Coordinates**: none (neither in HTML, nor in embedded JSON, nor in JS). There is only a generic Yoast JSON-LD.
  - **Level series**: the page says «actualizados en intervalos de 10 minutos» ("updated at 10-minute intervals"), but **it only shows one value per station** (the last day). There is no linked JSON, CSV or data endpoint; the only script on the page is DataTables.
  - **Uneven status** (anomalies, documented, not corrected): Naranjahai with last datum 24-10-2026 (12.27 m, +543 cm); Pilar 10-12-2026; Arroyos y Esteros–Yhaguy 20-02-2026; Aregua under maintenance (according to the research of 2026-12-20).
- Alberdi also appears among the conventional stations (different values on the same day): they are different sources and are not mixed.

## Decision

- There is no `location` or stable identifier ⇒ **they are not published in `stations.json` or in `/estaciones`** (a free-form name is not an identifier and cannot be georeferenced without guessing).
- One daily value per station without history could be accumulated day by day (like the conventional ones), but without a code the key would be the name text, which DMH can change; this is not done without the owner's confirmation.
- The `dmh-nivel-automatica` row of `catalog.yml` remains `estado: parcial` (status: partial) with this verification.

## Lead for later

1. Ask DMH (DINAC) by email for the list of automatic stations with code, coordinates and access to the 10-minute readings.
2. The `emas/data.json` feed carries code + latitude/longitude for the **weather** stations: it was implemented in S23 (rain observed per station; a different variable): see [dmh-emas.en.md](dmh-emas.en.md). It does not solve the level of the automatic river stations.
