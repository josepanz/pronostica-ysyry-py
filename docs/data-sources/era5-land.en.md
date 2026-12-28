# ERA5-Land: soil moisture, runoff and rain in the upper basin (S35)

**Idioma / Language:** [Español](era5-land.md) · [English](era5-land.en.md)

> Experimental, unofficial, for reference only, may be wrong. Nothing from this source feeds the published forecast today.

**What it is.** Monthly **modelled** reanalysis since 1950: 0–100 cm soil moisture, runoff and precipitation averaged over the upper Paraguay/Pantanal box (−59.5…−54.5 / −19…−14).

**How we get it.** CDS dataset `reanalysis-era5-land-monthly-means` with `CDS_API_KEY`. Published in `external/era5land.json`. Command: `python -m pronostica_pipelines external run --only era5-land`.

**Licence.** CC BY 4.0; “contains modified Copernicus Climate Change Service information”.

**How it is evaluated.** Anomalies against 1981–2010 of the last complete month (assumed available from day 8). Variables: moisture (`sm`), 3-month runoff (`ro3`), 6-month rain (`tp6`).

**To plug in after S34.** Features `era5_sm`, `era5_ro3`, `era5_tp6` (`external/evaluate.py::era5_feature`), only the winners.

**Status (2026-12-28): no data yet.** The portal answers “required licences not accepted”: the account owner must accept the licence at the bottom of https://cds.climate.copernicus.eu/datasets/reanalysis-era5-land-monthly-means?tab=download while logged in. The daily run then fills it in.
