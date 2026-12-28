# SWOT: altura del agua desde el espacio (S35)

**Idioma / Language:** [Español](swot.md) · [English](swot.en.md)

> Experimental, no oficial, solo de referencia, puede fallar. Nada de esta fuente entra hoy al pronóstico publicado.

**Qué es.** Altura **observada** por el satélite SWOT (NASA/CNES) en el tramo de río más cercano a cada estación (Paraguay y Paraná), sobre el geoide, desde mediados de 2023.

**Cómo se obtiene.** API pública Hydrocron de PO.DAAC, sin cuenta; tramos de la base SWORD (`config/external.yml`). Se descartan pasadas de mala calidad. Publicado en `external/swot.json`. Comando: `python -m pronostica_pipelines external run --only swot`.

**Resultado (2026-12-28).** Comparado con la regla de la DMH los mismos días (solo la forma, el cero es otro): Concepción r = 0,998 (RMSE 8 cm, n = 73), Pilar 0,999 (n = 11), Alberdi 0,997 (n = 17), Vallemí 0,991 (n = 116), Villeta 0,988, Asunción 0,961 (44 cm). Mal en Rosario (0,31) y Encarnación (0,14): tramo lejano o represa. No se usa para pronosticar (menos de 4 años y una pasada cada varios días); sirve de control independiente.
