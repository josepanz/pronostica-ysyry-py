# SEAS5: lluvia prevista para los próximos meses (S35)

**Idioma / Language:** [Español](seas5.md) · [English](seas5.en.md)

> Experimental, no oficial, solo de referencia, puede fallar. Nada de esta fuente entra hoy al pronóstico publicado.

**Qué es.** Pronóstico estacional **modelado** del ECMWF (sistema 51): anomalía de lluvia de los próximos 1–3 meses sobre la cuenca alta, respecto de su propio promedio 1993–2016. Hindcasts desde 1981.

**Cómo se obtiene.** CDS, dataset `seasonal-monthly-single-levels` con `CDS_API_KEY`. Publicado en `external/seas5.json`. Comando: `python -m pronostica_pipelines external run --only seas5`. Licencia CC BY 4.0.

**Límites.** A meses de plazo la lluvia se acierta poco.

**Para enchufar después de S34.** Rasgo `seas5_anom` (`external/evaluate.py::seas5_feature`), solo si gana.

**Estado (2026-12-28): todavía sin datos.** El portal responde «required licences not accepted»: falta que el dueño de la cuenta acepte, con su sesión, la licencia al pie de https://cds.climate.copernicus.eu/datasets/seasonal-monthly-single-levels?tab=download. Después, la corrida diaria lo completa sola.
