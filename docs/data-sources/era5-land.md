# ERA5-Land: humedad, escurrimiento y lluvia en la cuenca alta (S35)

**Idioma / Language:** [Español](era5-land.md) · [English](era5-land.en.md)

> Experimental, no oficial, solo de referencia, puede fallar. Nada de esta fuente entra hoy al pronóstico publicado.

**Qué es.** Reanálisis **modelado** mensual desde 1950: humedad del suelo 0–100 cm, escurrimiento y lluvia, promediados sobre la caja del alto Paraguay/Pantanal (−59,5…−54,5 / −19…−14).

**Cómo se obtiene.** CDS, dataset `reanalysis-era5-land-monthly-means` con `CDS_API_KEY`. Publicado en `external/era5land.json`. Comando: `python -m pronostica_pipelines external run --only era5-land`.

**Licencia.** CC BY 4.0; «contiene información modificada del Copernicus Climate Change Service».

**Cómo se evalúa.** Anomalías contra 1981–2010 del último mes completo (se supone disponible desde el día 8). Variables: humedad (`sm`), escurrimiento 3 meses (`ro3`), lluvia 6 meses (`tp6`).

**Para enchufar después de S34.** Rasgos `era5_sm`, `era5_ro3`, `era5_tp6` (`external/evaluate.py::era5_feature`), solo los que ganen.

**Estado (2026-12-28): todavía sin datos.** El portal responde «required licences not accepted»: falta que el dueño de la cuenta acepte, con su sesión, la licencia al pie de https://cds.climate.copernicus.eu/datasets/reanalysis-era5-land-monthly-means?tab=download. Después, la corrida diaria lo completa sola.
