# GloFAS estacional (EWDS, S35)

**Idioma / Language:** [Español](glofas-estacional.md) · [English](glofas-estacional.en.md)

> Experimental, no oficial, solo de referencia, puede fallar. Nada de esta fuente entra hoy al pronóstico publicado.

**Qué es.** Caudal **modelado** del río para los próximos ~7 meses (ensamble), en los puntos de `config/glofas_points.yml`. Dataset `cems-glofas-seasonal` (sistema 5.0) y su pasado `cems-glofas-seasonal-reforecast` (sistema 4.0, 1981–2023, solo Asunción).

**Cómo se obtiene.** API de EWDS con `cdsapi` y la clave personal gratuita (`EWDS_API_KEY`), aceptando la licencia del dataset. Se publica p10/p50/p90 por mes en `external/glofas-seasonal.json`. Comando: `python -m pronostica_pipelines external run --only glofas-seasonal`.

**Atribución.** Copernicus Emergency Management Service (GloFAS), JRC/ECMWF.

**Cómo se evalúa.** «Cambio previsto» = ln(caudal previsto a origen+h / caudal del primer día) del último reforecast, contra el cambio observado de Asunción; ver `external/evaluation.json`. El reforecast (v4.0) y el pronóstico actual (v5.0) no son la misma versión.

**Para enchufar después de S34.** Rasgo `gf_seasonal_h` (`external/evaluate.py::glofas_feature`) como columna extra en `outlook/models.py`, solo si gana.

**Estado (2026-12-28): todavía sin datos.** El portal responde «required licences not accepted»: falta que el dueño de la cuenta acepte, con su sesión, la licencia al pie de https://ewds.climate.copernicus.eu/datasets/cems-glofas-seasonal?tab=download. Después, la corrida diaria lo completa sola.

El conjunto `cems-glofas-seasonal-reforecast` está **retirado** (403 «deprecated»): el pasado se pide a `cems-glofas-seasonal` con la versión 4.0, un año por pedido (límite de 150 unidades), inicios de octubre a marzo, por tandas de hasta una hora por corrida.
