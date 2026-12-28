# Sentinel-1 on Copernicus Data Space: water area (S35)

**Idioma / Language:** [Español](sentinel-hub.md) · [English](sentinel-hub.en.md)

> Experimental, unofficial, for reference only, may be wrong. Nothing from this source feeds the published forecast today.

**What it is.** Radar-**estimated** water area (VV < −17 dB threshold) at Limpio, Villeta, Concepción, Alberdi and Pilar, in 12-day intervals.

**How we get it.** Sentinel Hub Statistical API with a free OAuth client (`CDSE_CLIENT_ID`, `CDSE_CLIENT_SECRET`): statistics only, no images. 40 m resolution. The first run requests 2 years, later ones 48 days. Published in `external/water.json` with the estimated processing units of each run (`processing_units_last_run`). Command: `python -m pronostica_pipelines external run --only cdse-sentinel1`.

**Limits.** Fixed uncalibrated threshold; misses water under vegetation or between houses; smooth surfaces fool it. An extent check, not a warning. The site map is unchanged.

**Result (2026-12-28).** Water area against the DMH level of the same interval: Villeta r = 0.75 (n = 31), Concepción 0.68 (n = 22), Limpio 0.44 (n = 31); Alberdi and Pilar lack enough common readings. The first run (2 years, 5 zones) was estimated at ~122 processing units; the free quota is thousands per month, so daily runs (48 days) fit easily. The estimate is ours: actual use is shown in the Copernicus Data Space dashboard.
