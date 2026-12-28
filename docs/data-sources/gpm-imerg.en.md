# GPM IMERG: satellite rainfall (S35)

**Idioma / Language:** [Español](gpm-imerg.md) · [English](gpm-imerg.en.md)

> Experimental, unofficial, for reference only, may be wrong. Nothing from this source feeds the published forecast today.

**What it is.** Daily satellite-**estimated** rain (Late run v07) in three boxes: upper Paraguay, Taquari–Miranda and Apa–middle Paraguay. 90 days are kept.

**How we get it.** GES DISC OPeNDAP with a NASA Earthdata account (`EARTHDATA_USERNAME`, `EARTHDATA_PASSWORD`; the “NASA GESDISC DATA ARCHIVE” application must be authorised in the profile). The password is only sent to `urs.earthdata.nasa.gov`. Published in `external/imerg.json`. Command: `python -m pronostica_pipelines external run --only gpm-imerg`.

**Not tested as a predictor**: long rain history is already covered by CHIRPS (S20) and ERA5-Land. Context only.

**Status (2026-12-28):** working on GitHub (90 days). The current file sub-version is V07C.
