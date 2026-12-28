# Data licenses and attribution

**Idioma / Language:** [Español](DATA_LICENSES.md) · [English](DATA_LICENSES.en.md)

Review date: **2026-12-20**. Source of truth: [pipelines/config/sources.yml](pipelines/config/sources.yml).

> **The code's AGPL-3.0-or-later license does not cover the data.** Each source keeps its own license or terms of use. Pronostica Ysyry PY redistributes only what each source's license allows, and the yearbook PDFs are not redistributed in this repository.

The license and attribution texts are copied literally from `sources.yml`. Where there is no verified license, **desconocida — pendiente de verificación** *(unknown — pending verification)* is written.

## Sources

### 1. DMH — River level, conventional stations

| Field | Value |
|---|---|
| Agency | Dirección de Meteorología e Hidrología (DMH), Paraguay |
| URL | https://www.meteorologia.gov.py/nivel-rio/indexconvencional.php |
| Use in the project | Daily reading of the public HTML table of 31 conventional stations (1 request per station, 2 s pause), accumulated day by day. Basis of the Asunción series. |
| License | desconocida — pendiente de verificación *(unknown — pending verification)* |
| Attribution | Dirección de Meteorología e Hidrología (DMH), Paraguay |
| Restrictions | No verified terms of use or license. The page only exposes ~15 days; the historical parameters (`desde/hasta`) do not work. Respectful scraping: 1 request per station per run. |
| Corrections | None on the daily reading. `suspect` rule applied without altering values. Known anomaly: Salto del Guairá, 2026-12-09 = 21.37 m published as `raw` (see [docs/data-sources/quality.en.md](docs/data-sources/quality.en.md)). |

### 2. DMH — Hydrological Yearbooks (2021–2025)

| Field | Value |
|---|---|
| Agency | Dirección de Meteorología e Hidrología (DMH), Paraguay |
| URL | https://www.meteorologia.gov.py/publicaciones/ |
| Use in the project | Daily series of 16 stations 2021–2025 extracted from the PDFs, validated against the yearbook's own summary rows. Only station-years that validate are published. |
| License | desconocida — pendiente de verificación *(unknown — pending verification)* |
| Attribution | Dirección de Meteorología e Hidrología (DMH), Paraguay – Anuarios Hidrológicos *(Hydrological Yearbooks)* |
| Restrictions | The PDFs **are not redistributed** in the repository: URL, size and SHA-256 of each run are stored; the content stays local in `data/raw/` (ignored by git). The 1904–2020 series exists in the DMH database but is not published. |
| Corrections | **03-01-2023, Asunción**: the PDF has `0,25`; it was corrected to **−0.25 m** with documented evidence (project owner's decision, 2026-12-20). Quality `estimated`, `raw_value` = `0,25`. Documented in `corrections/dmh-2000086218.json` and in [docs/data-sources/anuarios.en.md](docs/data-sources/anuarios.en.md). |

### 3. ANNP — Paraguay River level (bulletins)

| Field | Value |
|---|---|
| Agency | Administración Nacional de Navegación y Puertos (ANNP), Paraguay |
| URL | https://annp.gov.py/ |
| Use in the project | **Manual** transcription of the table of annual maxima and minima 1980–2026 for Asunción, from the published chart (`annp_22784_grafico`, evidence kept outside the repo). |
| License | desconocida — pendiente de verificación *(unknown — pending verification)* |
| Attribution | Administración Nacional de Navegación y Puertos (ANNP), Paraguay |
| Restrictions | The page responds with a challenge/block to automated clients; it is not ingested automatically. The transcription has no second reading (`verified_by_second_reader: false`). The dates of the extremes are not stated in the source. 2026 is partial. |
| Corrections | None for now. The 1983 maximum (9.01 m) matches the DMH. |

### 4. Copernicus DEM GLO-30 (AWS Open Data)

| Field | Value |
|---|---|
| Agency | ESA / European Union (Copernicus), distributed on AWS Open Data |
| URL | https://registry.opendata.aws/copernicus-dem/ |
| Terms | https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM |
| Use in the project | Per-region crop of the DSM (~30 m) published as `dem/cop-glo30-<region>.tif` and sampled in the browser (point card). |
| License | GLO-30 Public — uso libre para el público general bajo la licencia Copernicus/ESA (ver terms_url); exige aviso de fuente *(free use for the general public under the Copernicus/ESA license (see terms_url); requires a source notice)* |
| Attribution | Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. |
| Restrictions | It is a DSM: it includes buildings and vegetation; it is not floor elevation. Vertical datum EGM2008, not the stations' gauge zero. Only bboxes within a 1° tile. |
| Corrections | Not applicable. |

### 5. OpenFreeMap (base map)

| Field | Value |
|---|---|
| Agency | OpenFreeMap / OpenStreetMap contributors |
| URL | https://openfreemap.org/ |
| Terms | https://www.openstreetmap.org/copyright |
| Use in the project | Vector tiles of the base map, consumed from the browser. Base map only; no hydrological data is derived from it. |
| License | ODbL 1.0 (datos © OpenStreetMap contributors) *(data © OpenStreetMap contributors)* |
| Attribution | © OpenStreetMap contributors |
| Restrictions | ODbL: visible attribution on the map and, if a derived database is redistributed, share it under ODbL. |

### 6. Nominatim (geocoding)

| Field | Value |
|---|---|
| Agency | OpenStreetMap Foundation |
| URL | https://nominatim.openstreetmap.org/ |
| Terms | https://operations.osmfoundation.org/policies/nominatim/ |
| Use in the project | Occasional manual address search from the browser, when the user asks for it. At most 1 request/s, no autocomplete, with cache. |
| License | ODbL 1.0 (datos © OpenStreetMap contributors) *(data © OpenStreetMap contributors)* |
| Attribution | © OpenStreetMap contributors |
| Restrictions | Public service without guarantees. Coordinates, DMS, Google Maps URLs and Plus Codes are resolved offline. |

### 7. SIAP — INE (Environmental Indicators System of Paraguay)

| Field | Value |
|---|---|
| Agency | Instituto Nacional de Estadística (INE) – SIAP |
| URL | https://siaparaguay.ine.gov.py/indicadors/detalle/43 |
| Use in the project | **Planned, not used in 0.1.** It was used only as a cross-check of 2015–2023 monthly maxima for Asunción (see anuarios.md). |
| License | desconocida — pendiente de verificación *(unknown — pending verification)* |
| Attribution | Instituto Nacional de Estadística (INE), Paraguay |
| Restrictions | Download mechanism (generated by JavaScript) and license unverified. |

### 8. OpenStreetMap — hydrography (Overpass)

| Field | Value |
|---|---|
| Agency | OpenStreetMap contributors |
| URL | https://overpass-api.de/ |
| Terms | https://www.openstreetmap.org/copyright |
| Use in the project | Derived layers `osm-pilot` and `osm-py-rivers` (watercourses and water bodies, simplified) in `data/published/v1/hydro/`, used for the distance to the nearest watercourse. |
| License | ODbL 1.0 (datos © OpenStreetMap contributors) *(data © OpenStreetMap contributors)* |
| Attribution | © OpenStreetMap contributors (ODbL) |
| Restrictions | ODbL: visible attribution, and the derived database is redistributed under ODbL. Data incomplete by nature. |

### 9. SIAGUAPY — MADES (national water inventory)

| Field | Value |
|---|---|
| Agency | Ministerio del Ambiente y Desarrollo Sostenible (MADES) |
| URL | https://siaguapy.mades.gov.py/inventario-nacional-del-agua |
| Use in the project | **Used and redistributed (S18)**: hydrographic units, basins (2012) and water network of the pilot area, as context layers (`siaguapy-*`). The Wetlands file is **not** used. Details in `docs/data-sources/siaguapy.md`. |
| License | **Sin licencia explícita.** La página dice «acceso libre y gratuito» y `robots.txt` dice que «su reutilizacion es bienvenida», pero no declara licencia, términos ni escala. Se usa como información pública (Ley 5282/2014) con atribución, por decisión del dueño del proyecto (2026-12-20). No es una licencia abierta. *(**No explicit license.** The page says "free and open access" and `robots.txt` says that "its reuse is welcome", but it declares no license, terms or scale. It is used as public information (Law 5282/2014) with attribution, by decision of the project owner (2026-12-20). It is not an open license.)* |
| Attribution | Fuente: MADES – SIAGUAPY (Inventario Nacional del Agua). Red hídrica: Servicio Geográfico Militar vía INE, 2022 (preliminar); cuencas: MADES, 2012; unidades: MADES, Res. 376/2012 y 521/2019 *(Source: MADES – SIAGUAPY (National Water Inventory). Water network: Military Geographic Service via INE, 2022 (preliminary); basins: MADES, 2012; units: MADES, Res. 376/2012 and 521/2019)* |
| Restrictions | Scale not declared. The Wetlands metadata states «solo dará uso oficial a la misma y no entregará la información a terceros» *("will only make official use of it and will not hand the information to third parties")*: excluded. If MADES states conditions in writing, they prevail and the layer is withdrawn or adjusted. |

### Press headlines (news RSS and sitemaps, S30)

| Field | Value |
|---|---|
| Agency | ABC Color, Última Hora, La Nación, El Nacional, Megacadena, ADN Digital |
| URL | Feeds listed in [docs/data-sources/noticias.en.md](docs/data-sources/noticias.en.md) |
| Use in the project | «Qué dice la prensa» *("What the press says")*: title, outlet, date, link to the original article and the feed's own summary (≤ 200 characters), in `news/latest.json`. 90-day retention, 200 maximum. |
| License | Sin licencia abierta: los derechos son de cada medio. Se usa como cita y enlace; no se copia el texto de las notas ni imágenes. **No** está cubierto por la licencia del repositorio. *(No open license: the rights belong to each outlet. Used as quotation and link; neither article text nor images are copied. It is **not** covered by the repository license.)* |
| Attribution | Nombre del medio y enlace a la nota en cada titular *(Outlet name and link to the article on each headline)* |
| Restrictions | Unverified headlines. An outlet's headlines are removed at its request. |

## Corrections and evidence

- Every correction of a published value is recorded in `corrections/{station_id}.json` with reason, evidence (title and URL), who decided it and when. The corrected value appears with `quality: "estimated"` and `raw_value` with the original text from the source.
- No correction is made without documented evidence.

## How to report a license problem

If you find that an attribution or license in this list is incorrect, open an issue (without sensitive data) or follow [SECURITY.en.md](SECURITY.en.md) if the matter is sensitive.

### 10. CHIRPS v3.0 — Daily precipitation (Climate Hazards Center, UCSB)

| Field | Value |
|---|---|
| Agency | Climate Hazards Center (CHC), UC Santa Barbara, with USGS |
| URL | https://data.chc.ucsb.edu/products/CHIRPS/v3.0/daily/ (`final/rnl` main series; `prelim/sat` preliminary) |
| Use in the project | Daily areal mean (mm/day) of the pilot bbox, reading by window the strips of each day's GeoTIFF (`ingest chirps`, manual and incremental). Preliminary days are published separately (`rain/*.prelim.json`) and labelled as such. |
| License | Dominio público (CC0) y Creative Commons Attribution 4.0: la página oficial (https://www.chc.ucsb.edu/data/chirps3) dice «CHIRPS3 is in the public domain, as registered with Creative Commons, and is licensed under a Creative Commons Attribution 4.0 International License». Se cumple la más exigente: se atribuye. *(Public domain (CC0) and Creative Commons Attribution 4.0: the official page says the quoted text. The stricter one is complied with: attribution is given.)* |
| Attribution | Funk, C., Peterson, P., Harrison, L., Saldivar, R., Landsfeld, M., Pedreros, D., Shukla, S., Fink, A. H., Davenport, F., Peterson, S., Turner, W., Sonnier, A., Budde, M., Tabor, K., Verdin, J., Hauzaree, N. D., Naim, M., Alaso, D., & Husak, G. (2026). The Climate Hazards Center Infrared Precipitation with Stations, Version 3. *Scientific Data*, 13, 718. https://doi.org/10.1038/s41597-026-07096-4. Datos *(Data)*: CHIRPS3 Data Repository, https://doi.org/10.15780/G2JQ0P (2025), accedidos *(accessed)* 2026-12-20. |
| Restrictions | The daily product is not independent: it distributes each pentad total with ERA5 (`rnl`) or IMERG (`sat`). The preliminary one uses stations without the final quality control and is replaced. CHIRPS v2.0 (used earlier in this project) is retired after December 2026 and is no longer published. |

### 11. Open-Meteo — Weather forecast

| Field | Value |
|---|---|
| Agency | Open-Meteo |
| URL | https://open-meteo.com/en/docs |
| Use in the project | The browser queries the 7-day rain forecast per point; it is not redistributed or stored in the repository. |
| License | Datos bajo CC BY 4.0 (https://open-meteo.com/en/terms). *(Data under CC BY 4.0.)* |
| Attribution | Weather data by Open-Meteo.com (CC BY 4.0) — https://open-meteo.com/ |
| Restrictions | The free API is for non-commercial use only (fewer than 10,000 calls/day, 5,000/hour and 600/minute); sites with advertising or subscriptions require a paid plan. |

### 12. Sentinel-1 RTC (Microsoft Planetary Computer) and JRC Global Surface Water — radar-observed water

| Field | Value |
|---|---|
| Agency | ESA / European Union (Copernicus, Sentinel-1 mission); RTC processed by Catalyst and distributed by Microsoft Planetary Computer; JRC (European Commission) for Global Surface Water |
| URL | https://planetarycomputer.microsoft.com/dataset/sentinel-1-rtc ; STAC https://planetarycomputer.microsoft.com/api/stac/v1 ; https://planetarycomputer.microsoft.com/dataset/jrc-gsw |
| Use in the project | Windowed reading of the pilot-area crop (`ingest sentinel1`), water classification per pass and publication of derived masks (`sar/masks/*.tif`), the area series (`sar/flooded-area.json`) and the permanent channel derived from JRC. Neither the scenes nor the JRC raster are redistributed. |
| License | Sentinel-1 RTC: `CC-BY-4.0` según el campo `license` de la colección STAC (leído 2026-12-20); datos Copernicus Sentinel de acceso libre y gratuito. Términos de Planetary Computer: https://planetarycomputer.microsoft.com/terms (página con JavaScript, no leída automáticamente: pendiente de revisión manual). JRC GSW: el STAC lo declara `proprietary`; el JRC lo ofrece de acceso libre con cita obligatoria (no se verificó su página de política de datos). *(Sentinel-1 RTC: `CC-BY-4.0` according to the `license` field of the STAC collection (read 2026-12-20); Copernicus Sentinel data with free and open access. Planetary Computer terms: JavaScript page, not read automatically: pending manual review. JRC GSW: the STAC declares it `proprietary`; the JRC offers it with free access and mandatory citation (its data policy page was not verified).)* |
| Attribution | «Contains modified Copernicus Sentinel data 2015–2026 processed by ESA»; Sentinel-1 RTC by Catalyst, distributed by Microsoft Planetary Computer. Pekel, J.-F., Cottam, A., Gorelick, N. & Belward, A. S. (2016), High-resolution mapping of global surface water and its long-term changes, *Nature* 540, 418–422, https://doi.org/10.1038/nature20584. |
| Restrictions | Automatically derived product («observado por satélite (radar), estimación automática, puede fallar» *("observed by satellite (radar), automatic estimate, may fail")*): it underestimates water between buildings and under vegetation and may mistake smooth surfaces for water. Planetary Computer requires an account for some uses of SAS tokens; anonymous signing worked as of 2026-12-20, subject to the service's rate limits. |
### 13. GloFAS v4 via Open-Meteo Flood API — Modelled discharge (S14)

| Field | Value |
|---|---|
| Agency | Copernicus Emergency Management Service (GloFAS v4, JRC/ECMWF), served by Open-Meteo |
| URL | https://open-meteo.com/en/docs/flood-api |
| Use in the project | Modelled daily discharge (m³/s) at 10 points on the Paraguay River: `consolidated_v4` reanalysis, `forecast_v4` operational archive and quantiles of the 50-member ensemble to 210 days (`glofas/*.json`, `ingest glofas`, daily). Always labelled «modelado» *("modelled")*. |
| License | Datos bajo CC BY 4.0 (https://open-meteo.com/en/terms). *(Data under CC BY 4.0.)* |
| Attribution | Datos GloFAS v4 (Copernicus Emergency Management Service, JRC/ECMWF) servidos por Open-Meteo.com (CC BY 4.0) — https://open-meteo.com/ — Uso no comercial. *(GloFAS v4 data served by Open-Meteo.com (CC BY 4.0) — Non-commercial use.)* |
| Restrictions | Free API for non-commercial use only (fewer than 10,000 calls/day, 5,000/hour and 600/minute). Discharge modelled on ~5 km cells, not observed. |

### 14. ANA Brazil — Paraguay River levels (Ladário, Porto Murtinho)

| Field | Value |
|---|---|
| Agency | Agência Nacional de Águas e Saneamento Básico (ANA), Brasil — SGB-CPRM |
| URL | https://telemetriaws1.ana.gov.br/ServiceANA.asmx (terms: https://www.gov.br/ana/pt-br/acesso-a-informacao/dados-abertos) |
| Use in the project | Daily levels (cm → m) of Ladário (since 1900) and Porto Murtinho (since 1939) (`upstream/ana-*.json`, `ingest ana`, daily). Recent, not yet consistency-checked data is marked as such. |
| License | Sin licencia explícita para estos datos; el sitio de la ANA declara su contenido bajo CC BY-ND 3.0 y una política de datos abiertos — **pendiente de verificación** *(No explicit license for these data; the ANA site declares its content under CC BY-ND 3.0 and an open data policy — **pending verification**)* |
| Attribution | Agência Nacional de Águas e Saneamento Básico (ANA), Brasil — Rede Hidrometeorológica Nacional / Telemetria (SGB-CPRM) |
| Restrictions | Local gauge zero: not comparable with the DMH. ANA's daily values are published unmodified (except for the daily mean of the 15-min telemetry); the "no derivatives" clause has not been clarified with ANA. |

### 15. INA Argentina — Heights of the Paraguay River (Puerto Pilcomayo, Puerto Formosa) and of the Paraná River (S29: Puerto Iguazú, Posadas, Ituzaingó, Itá Ibaté, Itatí, Paso de la Patria, Corrientes, with alert and evacuation levels)

| Field | Value |
|---|---|
| Agency | Instituto Nacional del Agua (INA), Argentina — Sistema de Alerta Hidrológico (Argentine Naval Prefecture gauges) |
| URL | https://alerta.ina.gob.ar/a5/secciones (API: https://alerta.ina.gob.ar/a5/obs/puntual/observaciones; documentation: https://www.argentina.gob.ar/ina/recursos/aplicacionweb-datos-hidrologicos) |
| Use in the project | Daily height (m) of Puerto Pilcomayo (since 1910) and Puerto Formosa (since 2006) (`upstream/ina-*.json`, `ingest ina`, daily). |
| License | desconocida — pendiente de verificación (API pública documentada, sin licencia ni términos declarados) *(unknown — pending verification (documented public API, with no declared license or terms))* |
| Attribution | Instituto Nacional del Agua (INA), Argentina — Sistema de Alerta Hidrológico |
| Restrictions | Local gauge zero: not comparable with the DMH. If INA requests it, it is withdrawn. |

### 16. Press records of the river level (2026)

| Field | Value |
|---|---|
| Agency | Paraguayan outlets (ABC Color, Hoy, La Nación, RDN, Revista Plus and others) |
| Use in the project | Level figures cited in 2026 articles, with quoted sentence, URL, outlet and publication date (`press/*.json`, curated in `pipelines/curated/press_levels.yml`). Separate series, quality `press`. |
| License | Citas breves con fuente y enlace; el texto de las notas es de cada medio y no se redistribuye completo. *(Short quotations with source and link; article text belongs to each outlet and is not redistributed in full.)* |
| Restrictions | Second hand, irregular sampling; it never replaces DMH observations. See [docs/data-sources/press.en.md](docs/data-sources/press.en.md). |

### 17. OpenStreetMap — drains, ditches and culverts (S20)

| Field | Value |
|---|---|
| What is used | `waterway=drain|ditch` and `tunnel=culvert` of the pilot area (Overpass), layer `hydro/osm-pilot-drainage` |
| License | ODbL 1.0 — © colaboradores de OpenStreetMap *(© OpenStreetMap contributors)* |
| Restrictions | Context only: it is not the official stormwater network (not public) and it is very incomplete; drainage capacity is not modelled. |

Other new uses from S20 already covered above: Open-Meteo (§9, now also 16 days per place) and CHIRPS v3.0 (§8, plus the monthly product for upper-basin areal rain).

### 18. DMH — Automatic weather stations (EMAS) and observed rain (S23)

| Field | Value |
|---|---|
| Agency | Dirección de Meteorología e Hidrología (DMH), Paraguay (includes stations of Itaipú Binacional, collaborators and cooperatives that the DMH publishes in its feed) |
| URL | https://www.meteorologia.gov.py/emas/data.json (feed) and https://www.meteorologia.gov.py/precipitacion-automatica/data.php?fecha=AAAA-MM-DD (accumulated rain per day) |
| Use in the project | Every hour: 1 request to the feed + 1 per re-queried local day (today and yesterday). Published: the catalogue with the source's coordinates, the latest reading, daily totals per station (with revisions) and a 48 h window. Web: «Lluvia observada (estaciones DMH)» *("Observed rain (DMH stations)")* layer, «Lluvia medida cerca» *("Rain measured nearby")* and a line in the Telegram notice. |
| License | desconocida — pendiente de verificación. La página del feed dice «puede consumir directamente el archivo JSON generado por nuestro sistema»; no hay licencia ni términos de uso publicados. *(unknown — pending verification. The feed page says "you can directly consume the JSON file generated by our system"; no license or terms of use are published.)* |
| Attribution | Dirección de Meteorología e Hidrología (DMH), Paraguay — estaciones meteorológicas automáticas *(automatic weather stations)* |
| Restrictions | No quality control (extreme values are published as they are); the semantics of `precipitacion` are not documented and were inferred (see [docs/data-sources/dmh-emas.en.md](docs/data-sources/dmh-emas.en.md)). `data.php` is not announced as a feed (it is the page's own request): moderate use, withdrawn if the DMH asks. |
| Corrections | None: values outside the physical range are discarded (null), not corrected. |

### 19. FABDEM V1-2 — terrain without buildings or trees (S24)

| Field | Value |
|---|---|
| Agency | Univ. of Bristol (Hawker, Uhe, Paulo, Sosa, Savage, Sampson, Neal), derived from Copernicus GLO-30 (ESA / Airbus) |
| URL | https://doi.org/10.5523/bris.s5hqmjcdj8yo2ibzi9b4ew3sn ; COG mirror used: https://huggingface.co/datasets/links-ads/fabdem-v12 |
| Use in the project | Crop of the pilot area (`dem/fabdem-gran-asuncion-limpio.tif`, 3.4 MB) as the terrain for connectivity and depth; derivatives: `scenarios/connect-level-*.tif`, `roads/pilot-roads.json`. |
| License | **CC BY-NC-SA 4.0** (https://creativecommons.org/licenses/by-nc-sa/4.0/): uso no comercial, compartir igual, atribución. Verificada en el `readme.txt` oficial y en `license.txt` del espejo (2026-12-23). La ficha del espejo en Hugging Face dice «other / non-commercial-government-licence-v2»: se toma la del productor. *(Non-commercial use, share alike, attribution. Verified in the official `readme.txt` and in the mirror's `license.txt` (2026-12-23). The mirror's Hugging Face card says «other / non-commercial-government-licence-v2»: the producer's license is taken.)* |
| Attribution | FABDEM V1-2 (Hawker et al., 2022, Environ. Res. Lett. 17, 024016), produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. |
| Restrictions | **Non-commercial.** Anyone reusing the crop or the connection level must publish them under CC BY-NC-SA 4.0 and keep the attribution. Commercial use: ask Bristol/Fathom. |

### 20. Sentinel-2 L2A (Microsoft Planetary Computer) — optical water for calibration (S24)

| Field | Value |
|---|---|
| Agency | ESA / European Union (Copernicus, Sentinel-2); distributed by Microsoft Planetary Computer |
| URL | https://planetarycomputer.microsoft.com/dataset/sentinel-2-l2a (STAC https://planetarycomputer.microsoft.com/api/stac/v1, collection `sentinel-2-l2a`) |
| Use in the project | Water masks (MNDWI > 0, clouds and shadows discarded with SCL) of 13 and 18 December 2026 (`optical/masks/*.tif`, ~40–66 KB) only to calibrate the simulation. |
| License | Datos Copernicus Sentinel de acceso libre y gratuito (términos Copernicus); la colección STAC declara `proprietary` con acceso abierto. Se cita la fuente. *(Copernicus Sentinel data with free and open access (Copernicus terms); the STAC collection declares `proprietary` with open access. The source is cited.)* |
| Attribution | «Contains modified Copernicus Sentinel data 2026 processed by ESA»; distributed by Microsoft Planetary Computer. |
| Restrictions | Automatically derived product: it does not see water under clouds, canopies or buildings. |

### 21. OpenStreetMap — streets and roads (S24)

| Field | Value |
|---|---|
| Agency | OpenStreetMap contributors |
| URL | https://www.openstreetmap.org/copyright ; Overpass https://overpass-api.de |
| Use in the project | `roads/pilot-roads.json`: streets and roads (`highway=motorway…living_street`) of the pilot with their name and the terrain connection level, to mark probably flooded streets. Manual `flood build` command. |
| License | ODbL 1.0 |
| Attribution | © OpenStreetMap contributors (ODbL) |
| Restrictions | Share alike for derived databases; the published file keeps the attribution and license. Collaborative data: streets or names may be missing. |

### 22. OpenStreetMap — reference places, defenses and watercourses of the corridor (S28)

| Field | Value |
|---|---|
| Agency | OpenStreetMap contributors |
| URL | https://www.openstreetmap.org/copyright ; Overpass https://overpass-api.de |
| Use in the project | `poi/places.json` (shops, fuel stations, health, schools, churches, etc.; `ingest poi`, weekly), `scenarios/defenses.geojson` (`flood zones`). One query per run. |
| License | ODbL 1.0 |
| Attribution | © OpenStreetMap contributors (ODbL), visible on the map |

The defense elevations and `protection-*` derive from FABDEM (CC BY-NC-SA 4.0), the same as the FABDEM entry.

### Not used (S24)
SWOT (NASA/CNES, PO.DAAC), Hydroweb and DAHITI: they were not used because they require a personal account (Earthdata / registration); without the project owner's credentials, no independent water heights were obtained for the gauge zeros.

### 23. OpenStreetMap — index of places in Paraguay (S27)

| Field | Value |
|---|---|
| Agency | OpenStreetMap contributors |
| URL | https://overpass-api.de/ |
| Terms | https://www.openstreetmap.org/copyright |
| Use in the project | `places/index.json` search index (name, type, department, centre and bounding box of departments and districts). Details and reason for not using INE in `docs/data-sources/admin-boundaries.md`. |
| License | ODbL 1.0 (datos © OpenStreetMap contributors) *(data © OpenStreetMap contributors)* |
| Attribution | © OpenStreetMap contributors (ODbL) |
| Restrictions | ODbL: visible attribution, and the derived database is redistributed under ODbL. Uneven coverage; it is not an official boundary. |

### Long series of other stations (S27)

The outlooks for Bahía Negra, Fuerte Olimpo, Vallemí, Concepción, Rosario, Villeta, Alberdi and Pilar reuse the series already listed (§ DMH, § 12 INA Argentina and the ANA Brazil series of S14) as proxies by regression; they do not
incorporate new sources. Each `outlook/{estación}.reconstructed.json` declares the proxy used, and non-observed values carry quality `p`/`i` (never `d`).

### 24. Gauge zeros of the Paraná and level of the Yacyretá reservoir (S31)

| Field | Value |
|---|---|
| Agencies | INA Argentina (station records, `cero_ign`); ICAA Corrientes (res. 095/2018, based on a report by Entidad Binacional Yacyretá); 83 m operating level as reported by the press (ABC Color) |
| URL | https://alerta.ina.gob.ar/a5/obs/puntual/estaciones/19 (and 16, 17); https://icaa.gov.ar/wp-content/uploads/2025/10/Res095_18_Lin_Rib_Ituz.pdf |
| Use in the project | Single values (metres) in `scenarios/corridor.json` to compute the water height of the Paraná; each with its link. No documents are redistributed. |
| License | unknown — pending verification (public data with no declared license) |
| Attribution | Instituto Nacional del Agua (INA), Argentina; Instituto Correntino del Agua y del Ambiente (ICAA) |

The corridor (`scenarios/corridor*`, `dem/corridor-*`) derives from FABDEM (**CC BY-NC-SA 4.0**, § 19), OpenStreetMap watercourses
(ODbL, Overpass query of `flood corridor`), INA series (§ 15) and Sentinel-2 / JRC GSW for calibration (§ 12 and § 20).

### S35 — External sources

ANA Brazil (service licence pending verification), Copernicus GloFAS/CEMS, ERA5-Land and SEAS5 (Copernicus attribution; CC BY 4.0 on the CDS), NASA GPM IMERG and SWOT (open data with citation) and Copernicus Sentinel-1 (free use with attribution). Details and exact attribution in `pipelines/config/sources.yml` and `docs/data-sources/`.
