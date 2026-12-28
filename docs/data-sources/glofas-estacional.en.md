# Seasonal GloFAS (EWDS, S35)

**Idioma / Language:** [Español](glofas-estacional.md) · [English](glofas-estacional.en.md)

> Experimental, unofficial, for reference only, may be wrong. Nothing from this source feeds the published forecast today.

**What it is.** **Modelled** river discharge for the next ~7 months (ensemble) at the points in `config/glofas_points.yml`. Dataset `cems-glofas-seasonal` (system 5.0) and its past `cems-glofas-seasonal-reforecast` (system 4.0, 1981–2023, Asunción only).

**How we get it.** EWDS API with `cdsapi` and the free personal key (`EWDS_API_KEY`), after accepting the dataset licence. Monthly p10/p50/p90 published in `external/glofas-seasonal.json`. Command: `python -m pronostica_pipelines external run --only glofas-seasonal`.

**Attribution.** Copernicus Emergency Management Service (GloFAS), JRC/ECMWF.

**How it is evaluated.** “Forecast change” = ln(discharge forecast at origin+h / first-day discharge) from the latest reforecast, against the observed change at Asunción; see `external/evaluation.json`. Reforecast (v4.0) and current forecast (v5.0) are different versions.

**To plug in after S34.** Feature `gf_seasonal_h` (`external/evaluate.py::glofas_feature`) as an extra column in `outlook/models.py`, only if it wins.

**Status (2026-12-28): no data yet.** The portal answers “required licences not accepted”: the account owner must accept the licence at the bottom of https://ewds.climate.copernicus.eu/datasets/cems-glofas-seasonal?tab=download while logged in. The daily run then fills it in.

The `cems-glofas-seasonal-reforecast` dataset is **retired** (403 “deprecated”): the past is requested from `cems-glofas-seasonal` version 4.0, one year per request (150-unit limit), October to March initialisations, in batches of up to one hour per run.
