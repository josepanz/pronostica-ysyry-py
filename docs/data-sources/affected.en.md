# Evacuated and affected families (S25)

**Idioma / Language:** [Español](affected.md) · [English](affected.en.md)

Figures from **official reports** (Municipality of Asunción, National Emergency Secretariat, Government) cited by the press or by an agency, curated by hand in [`pipelines/curated/affected.yml`](../../pipelines/curated/affected.yml) and published in `data/published/v1/affected/latest.json` (contract [`affected`](../../contracts/affected.schema.json)).

## Rules

- Each record carries: metric, value, **qualifier** (`exact` / `approx` «unas» ("some/about") / `at_least` «más de» ("more than")), `as_of` (the day of the figure; `as_of_inferred` if it was deduced from the text, e.g. «este lunes» ("this Monday") or «al cierre de ayer, viernes» ("at the close of yesterday, Friday")), **verbatim sentence**, URL, outlet, publication date and notes.
- Nothing is extrapolated, interpolated or summed across institutions. If a date is missing, it is missing.
- `python -m pronostica_pipelines ingest affected [--verify]`: validates the YAML (known metric, https URL, `as_of` ≤ publication) and, with `--verify`, downloads each URL (1 request per URL, 2 s pause, project User-Agent) and sets `quote_verified` (the quote appears verbatim, tolerating links and spaces). `null` = the page could not be downloaded.
- Definitions: "evacuated/displaced" (`evacuadas/desplazadas`) = they left their home; "affected" (`afectadas`, SEN) also includes families surrounded by water who remain in their home (the SEN minister clarified this on 21/12).

## Published figures (compiled 2026-12-23)

| Metric | Value | Day | Who reports | Source |
|---|---|---|---|---|
| Evacuated in Asunción | more than 1,000 | 2026-12-07 (inferred) | Municipality of Asunción (Risk Directorate) | [Infobae/EFE, 8-12](https://www.infobae.com/america/america-latina/2026/12/08/mas-de-1000-familias-fueron-evacuadas-en-asuncion-por-la-crecida-del-rio-paraguay/) |
| Evacuated in Asunción | 4,356 | 2026-12-11 (inferred) | Municipality of Asunción | [ABC Color, 12-12](https://www.abc.com.py/nacionales/2026/12/12/crecida-del-rio-paraguay-suman-4356-familias-evacuadas-en-asuncion/) |
| Evacuated in Asunción | 11,271 (56,355 people, 154 shelters) | 2026-12-21 (publication date) | Municipality of Asunción | [swissinfo/EFE, 21-12](https://www.swissinfo.ch/spa/m%c3%a1s-de-la-mitad-de-los-evacuados-en-asunci%c3%b3n-por-las-inundaciones-son-menores-de-edad/92579056) |
| Affected in the country | 40,769 | 2026-12-20 | Government / SEN | [La Nación, 22-12](https://www.lanacion.com.py/politica/2026/12/22/inundaciones-afectan-a-41919-familias-mientras-el-rio-paraguay-sube-a-868-metros-en-asuncion/) |
| Affected in the country | 41,919 | 2026-12-21 | Government (president Alliana, «recuento oficial», "official count") | idem |
| Affected in the country | about 41,000 (~160,000 people) | 2026-12-21 | SEN (press conference) | [La Nación, 21-12](https://www.lanacion.com.py/politica/2026/12/21/inundaciones-afectan-a-160000-personas-y-ponen-en-alerta-a-varias-ciudades/) |
| Affected in the Capital | 11,845 → 12,771 | 20 → 21-12 | Official count | [Diario Hoy, 22-12](https://www.hoy.com.py/nacionales/2026/12/22/la-cifra-de-familias-afectadas-por-inundaciones-sube-a-41919) |
| Sheltered in the country | 11,788 | 2026-12-20 | SEN, via PAHO/WHO | [PAHO/WHO, 22-12](https://www.paho.org/es/noticias/22-12-2026-paraguay-emergencia-por-inundaciones-plantea-importantes-desafios-para-salud) |

Quotes verified verbatim on the page: 9 of 10. The PAHO one remains `null`: the site responds 403 to the automated client; it was read manually with `curl`.

## Deliberately left out

- «Unas 12.000 familias» ("About 12,000 families") in Asunción (La Nación and swissinfo, 21-12): the article does not attribute the figure to an institution.
- «40.769 familias desplazadas» ("40,769 displaced families") (swissinfo/EFE, 21-12, «según la SEN», "according to the SEN"): contradicts the minister's definition (40,769 are affected, not only displaced).
- Figures from other dates with no verbatim quote located.

## Emergency phone numbers (home page block)

Only those verified in an official source: **911** (Law No. 4739/2012, art. 4: single three-digit number for the whole country, free calls; text at [bacn.gov.py](https://www.bacn.gov.py/leyes-paraguayas/3143/crea-el-sistema-911-de-atencion-despacho-y-seguimiento-de-comunicaciones-de-emergencias), read from web.archive.org because the site responded 522) and the **SEN** contact numbers ((0986) 111-001, (0983) 235-331; [sen.gov.py/contacto](https://www.sen.gov.py/contacto), consulted 2026-12-23). No other numbers are included (firefighters, ambulance, Red Cross) because they could not be checked in an official source.
