# ANA Brasil: reglas del alto Paraguay y el Pantanal (S35)

**Idioma / Language:** [Español](ana-pantanal.md) · [English](ana-pantanal.en.md)

> Experimental, no oficial, solo de referencia, puede fallar. Nada de esta fuente entra hoy al pronóstico publicado.

**Qué es.** Alturas **observadas** de 9 reglas de la ANA: Cáceres, Bela Vista do Norte y São Francisco (río Paraguay), Barão de Melgaço y Porto Jofre (Cuiabá), São Lourenço, Taquari (Coxim), Miranda y Aquidauana. Ladário y Porto Murtinho ya se usaban (ver [upstream-gauges.md](upstream-gauges.md)).

**Cómo se obtiene.** Servicio abierto `telemetriaws1.ana.gov.br/ServiceANA.asmx`, sin cuenta; una estación cada 3 s, con User-Agent identificable. Se publica desde 1995 en `external/ana/*.json`. Comando: `python -m pronostica_pipelines external run --only ana-pantanal`.

**Licencia.** La ANA no declara una licencia específica del servicio: **pendiente de verificación**; se retira si lo piden.

**Límites.** Cero de escala local; algunas reglas no tienen telemetría y llegan con meses de atraso; datos sin consistir.

**Para enchufar después de S34.** Rasgo `ana_<código>_lvl` y `ana_<código>_d30` (nivel con 5 días de latencia y su cambio a 30 días), calculado como en `external/evaluate.py::ana_feature`, para sumar en `outlook/data.py` / `outlook/models.py`. Solo tiene sentido si la evaluación lo acepta.

**Veredicto (2026-12-28, ganancia selección 2010–2017 / confirmación 2018+, base con aguas arriba).** 8 de 9 reglas **no mejoran** (entre −12 % y +3 %, siempre fallando una de las dos condiciones). Solo **Miranda a 30 días** pasa: +2,1 % / +0,7 %. Son 36 pruebas: una ganancia tan chica puede ser casualidad; queda como candidata, no se usa. Correlación del cambio a 30 días con Asunción: débil (0,12 a 0,45).
