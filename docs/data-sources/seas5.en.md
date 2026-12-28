# SEAS5: rainfall forecast for the coming months (S35)

**Idioma / Language:** [Español](seas5.md) · [English](seas5.en.md)

> Experimental, unofficial, for reference only, may be wrong. Nothing from this source feeds the published forecast today.

**What it is.** ECMWF **modelled** seasonal forecast (system 51): rainfall anomaly for the next 1–3 months over the upper basin, relative to its own 1993–2016 mean. Hindcasts since 1981.

**How we get it.** CDS dataset `seasonal-monthly-single-levels` with `CDS_API_KEY`. Published in `external/seas5.json`. Command: `python -m pronostica_pipelines external run --only seas5`. Licence CC BY 4.0.

**Limits.** Rain months ahead has little skill.

**To plug in after S34.** Feature `seas5_anom` (`external/evaluate.py::seas5_feature`), only if it wins.

**Status (2026-12-28): no data yet.** The portal answers “required licences not accepted”: the account owner must accept the licence at the bottom of https://cds.climate.copernicus.eu/datasets/seasonal-monthly-single-levels?tab=download while logged in. The daily run then fills it in.
