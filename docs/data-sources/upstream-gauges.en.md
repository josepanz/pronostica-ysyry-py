# Upstream and neighboring levels: ANA Brazil and INA Argentina (S14)

**Idioma / Language:** [Español](upstream-gauges.md) · [English](upstream-gauges.en.md)

Level stations with **public, programmatic and verified access** (2026-12-20). The levels are **observed**, but each station has its own **local** gauge zero: they are not compared in absolute value with DMH. They are published in `upstream/{id}.json` (contract `upstream-series`) with an index in `upstream/index.json`.

| Station | Source | Since | Last datum | Observations |
|---|---|---|---|---|
| Ladário (Base Naval), Paraguay River (río Paraguai), code 66825000 | ANA | 1900-01 | 2026-12-19 | 46,251 days |
| Porto Murtinho, Paraguay River (río Paraguai), 67100000 | ANA | 1939-01 | 2026-12-20 | 31,515 days |
| Puerto Pilcomayo (Clorinda), Paraguay River, station 55 | INA | 1910-01-02 | 2026-12-20 | 39,809 days |
| Puerto Formosa, Paraguay River, station 57 | INA | 2006-01-01 | 2026-12-20 | 7,554 days |

## ANA Brazil — works, with a licensing doubt

- Public web service `https://telemetriaws1.ana.gov.br/ServiceANA.asmx` (GET calls, XML `DataTable` response), without key or login:
  - `HidroSerieHistorica?codEstacao=…&dataInicio=dd/mm/aaaa&dataFim=…&tipoDados=1&nivelConsistencia=` → one row per month and consistency level with `Cota01..Cota31` (cm). The consistency 2 row (consisted) wins over 1 (raw). For Ladário: consisted up to 2023-12 and raw up to 2026-07.
  - `DadosHidrometeorologicos?codEstacao=…&dataInicio=…&dataFim=…` → telemetry every 15 min (cm), not consisted. It is averaged per complete day (≥ 48 of 96 readings) for what comes after the last historical datum (quality `t`). The response declares no time zone.
  - `ListaEstacoesTelemetricas` → list with coordinates (that is where the stations' coordinates come from).
- Cross-check: DMH republishes Ladário and Porto Murtinho; the last level of the Ladário telemetry (1.51–1.53 m) matches that of DMH (1.54 m) on the same day.
- **License**: ANA's open data page says «Todo o conteúdo deste site está publicado sob a licença Creative Commons Atribuição-SemDerivações 3.0 Não Adaptada» ("All content on this site is published under the Creative Commons Attribution-NoDerivs 3.0 Unported license") (<https://www.gov.br/ana/pt-br/acesso-a-informacao/dados-abertos>) and offers its data for society's use, but there is no specific license text for the web service. The daily values are published **without modifying them** (except the daily telemetry average) and with attribution; the "no derivatives" clause is not clarified: **pending verification**. If ANA objects, it is removed.
- Respectful treatment: 2 requests per station per daily run (the full history, ~10 MB of XML, only the first time; then ~400 days).

## INA Argentina — works, no declared license

- Public, documented REST API (<https://www.argentina.gob.ar/ina/recursos/aplicacionweb-datos-hidrologicos>), without a key: `https://alerta.ina.gob.ar/a5/obs/puntual/estaciones?rio=PARAGUAY` and `https://alerta.ina.gob.ar/a5/obs/puntual/observaciones?series_id=55&timestart=…&timeend=…` (JSON with `valor` in m). `series_id` of observed heights = station id (55 Puerto Pilcomayo, 57 Puerto Formosa; gauge network of the Prefectura Naval).
- The day is Argentina's local day (UTC−3); if there are several readings on the same day, the last one is kept.
- The page declares no license or terms of use: **unknown — pending verification**; it is published with attribution and removed if INA asks. There is no `robots.txt` (404).
- INA also publishes DMH stations (Bahía Negra, Olimpo, Concepción, Rosario, Asunción, Villeta, Alberdi, Pilar) and an alert/evacuation level per station; they are not ingested (they duplicate DMH). Formosa: alert 7.8 m and evacuation 8.3 m according to INA (PNA scale).

## Finding for the seasonal outlook (S16)

Over the overlap with DMH Asunción (2021–2025, ~1660–1830 days), Pearson correlation with the Asunción level (lag with the highest r between 0 and 60–90 days):

| Station | r | lag | mean difference (Asunción − station) |
|---|---|---|---|
| Puerto Pilcomayo (INA) | **0.996** | 0 d | −0.57 m |
| Puerto Formosa (INA) | 0.906 | 0 d | −1.31 m |
| Porto Murtinho (ANA) | 0.827 | 5 d | −1.50 m |
| Ladário (ANA) | 0.679 | 0 d | −0.37 m |

Puerto Pilcomayo (across from Asunción) is practically the same scale and has a daily record since 1910: it serves as a **proxy for Asunción for earlier years** (e.g. 1983: its daily maximum is 9.22 m on 1983-05-30, not verified against DMH or ANNP, whose maximum is 9.01 m; the gauge zeros differ). This is an exploratory finding; it is not published as an Asunción series.

## S29: Paraná and Pilcomayo rivers (verified 2026-12-23)

| Source | Status | Detail |
|---|---|---|
| Conventional DMH (`indexconvencional.php`) | **works** | Already being ingested: 11 Paraná stations (Salto del Guairá, Ciudad del Este, Encarnación, Ayolas, Itá Corá, Itá Pirú with yearbooks 2021–2025; Cerrito, Paso de Patria, Panchito López, Coratei, San Cosme y Damián, Puerto Tigre only since Dec-2026) and Pozo Hondo (Pilcomayo). It does not publish alert levels. |
| INA `alerta.ina.gob.ar/a5`, Paraná River | **works** | Daily PNA gauges: Puerto Iguazú (9), Posadas (14), Ituzaingó (15), Itá Ibaté (16), Itatí (17), Paso de la Patria (18), Corrientes (19), ingested since 1995 with their `nivel_alerta`/`nivel_evacuacion`. |
| INA, Yacyretá discharge (series 936 inflow, 937 outflow) | works, not ingested | Daily m³/s; the station contract is for level. |
| INA, Pilcomayo (La Paz, Puesto Jerez, Puerto Pilcomayo; source SSRH) | **no current datum** | On 2026-12-23 the last reading was from 2026-10-01: not usable as a "today" level. |
| INA, Puerto Maní | no data | Last reading 2024. |
| ANA Brazil, upper Paraná (64617000, 64620000, 64625000) | no | The telemetry responded without readings. |
| EBY (eby.gov.py) | no | No machine-accessible numerical data in the «nivel del embalse» ("reservoir level") section. |
| GloFAS (Open-Meteo Flood) | not used here | Modeled discharge that does not represent the dams; with measurements available it is not needed. |

INA license: not declared (same as in S14); it is published with attribution and removed if requested.

## S31: gauge zeros for the Paraná map

INA publishes `cero_ign` in the station record of Itá Ibaté (52.42), Itatí (45.66) and Corrientes (42.39)
(`/a5/obs/puntual/estaciones/{id}`); not for Posadas, Ituzaingó or Paso de la Patria. The Ituzaingó value (57.41) comes from res. 095/2018
of ICAA Corrientes. No official zero was found without an account for Formosa, Puerto Pilcomayo or the DMH gauges. Not published = not
used (or estimated, and stated as such).
