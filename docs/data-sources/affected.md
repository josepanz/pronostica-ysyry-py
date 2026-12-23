# Familias evacuadas y afectadas (S25)

Cifras de **balances oficiales** (Municipalidad de Asunción, Secretaría de Emergencia Nacional, Gobierno) citadas por la prensa o por un organismo, curadas a mano en [`pipelines/curated/affected.yml`](../../pipelines/curated/affected.yml) y publicadas en `data/published/v1/affected/latest.json` (contrato [`affected`](../../contracts/affected.schema.json)).

## Reglas

- Cada registro lleva: métrica, valor, **calificativo** (`exact` / `approx` «unas» / `at_least` «más de»), `as_of` (día de la cifra; `as_of_inferred` si se dedujo del texto, p. ej. «este lunes» o «al cierre de ayer, viernes»), **oración textual**, URL, medio, fecha de publicación y notas.
- No se extrapola, no se interpola, no se suma entre instituciones. Si falta una fecha, falta.
- `python -m pronostica_pipelines ingest affected [--verify]`: valida el YAML (métrica conocida, URL https, `as_of` ≤ publicación) y, con `--verify`, descarga cada URL (1 solicitud por URL, 2 s de pausa, User-Agent del proyecto) y marca `quote_verified` (la cita aparece textual, tolerando enlaces y espacios). `null` = la página no se pudo bajar.
- Definiciones: «evacuadas/desplazadas» = salieron de su casa; «afectadas» (SEN) incluye también familias rodeadas de agua que siguen en su casa (lo aclaró el ministro de la SEN el 21/12).

## Cifras publicadas (compiladas 2026-12-23)

| Métrica | Valor | Día | Quién informa | Fuente |
|---|---|---|---|---|
| Evacuadas en Asunción | más de 1.000 | 2026-12-07 (inferido) | Municipalidad de Asunción (Dir. de Riesgos) | [Infobae/EFE, 8-12](https://www.infobae.com/america/america-latina/2026/12/08/mas-de-1000-familias-fueron-evacuadas-en-asuncion-por-la-crecida-del-rio-paraguay/) |
| Evacuadas en Asunción | 4.356 | 2026-12-11 (inferido) | Municipalidad de Asunción | [ABC Color, 12-12](https://www.abc.com.py/nacionales/2026/12/12/crecida-del-rio-paraguay-suman-4356-familias-evacuadas-en-asuncion/) |
| Evacuadas en Asunción | 11.271 (56.355 personas, 154 refugios) | 2026-12-21 (fecha de publicación) | Municipalidad de Asunción | [swissinfo/EFE, 21-12](https://www.swissinfo.ch/spa/m%c3%a1s-de-la-mitad-de-los-evacuados-en-asunci%c3%b3n-por-las-inundaciones-son-menores-de-edad/92579056) |
| Afectadas en el país | 40.769 | 2026-12-20 | Gobierno / SEN | [La Nación, 22-12](https://www.lanacion.com.py/politica/2026/12/22/inundaciones-afectan-a-41919-familias-mientras-el-rio-paraguay-sube-a-868-metros-en-asuncion/) |
| Afectadas en el país | 41.919 | 2026-12-21 | Gobierno (presidente Alliana, «recuento oficial») | idem |
| Afectadas en el país | unas 41.000 (~160.000 personas) | 2026-12-21 | SEN (conferencia de prensa) | [La Nación, 21-12](https://www.lanacion.com.py/politica/2026/12/21/inundaciones-afectan-a-160000-personas-y-ponen-en-alerta-a-varias-ciudades/) |
| Afectadas en Capital | 11.845 → 12.771 | 20 → 21-12 | Recuento oficial | [Diario Hoy, 22-12](https://www.hoy.com.py/nacionales/2026/12/22/la-cifra-de-familias-afectadas-por-inundaciones-sube-a-41919) |
| Albergadas en el país | 11.788 | 2026-12-20 | SEN, vía OPS/OMS | [OPS/OMS, 22-12](https://www.paho.org/es/noticias/22-12-2026-paraguay-emergencia-por-inundaciones-plantea-importantes-desafios-para-salud) |

Citas verificadas textuales en la página: 9 de 10. La de la OPS queda en `null`: el sitio responde 403 al cliente automatizado; se leyó a mano con `curl`.

## Dejado afuera a propósito

- «Unas 12.000 familias» en Asunción (La Nación y swissinfo, 21-12): la nota no atribuye la cifra a una institución.
- «40.769 familias desplazadas» (swissinfo/EFE, 21-12, «según la SEN»): contradice la definición del ministro (40.769 son afectadas, no solo desplazadas).
- Cifras de otras fechas sin cita textual localizada.

## Teléfonos de emergencia (bloque de la portada)

Solo los verificados en fuente oficial: **911** (Ley N° 4739/2012, art. 4: número único de tres cifras para todo el país, llamadas gratuitas; texto en [bacn.gov.py](https://www.bacn.gov.py/leyes-paraguayas/3143/crea-el-sistema-911-de-atencion-despacho-y-seguimiento-de-comunicaciones-de-emergencias), leído desde web.archive.org porque el sitio respondía 522) y los teléfonos de contacto de la **SEN** ((0986) 111-001, (0983) 235-331; [sen.gov.py/contacto](https://www.sen.gov.py/contacto), consultado 2026-12-23). No se incluyen otros números (bomberos, ambulancia, Cruz Roja) porque no se pudieron comprobar en una fuente oficial.
