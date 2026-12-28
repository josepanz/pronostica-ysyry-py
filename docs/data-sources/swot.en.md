# SWOT: water height from space (S35)

**Idioma / Language:** [Español](swot.md) · [English](swot.en.md)

> Experimental, unofficial, for reference only, may be wrong. Nothing from this source feeds the published forecast today.

**What it is.** Water height **observed** by the SWOT satellite (NASA/CNES) at the river reach nearest each station (Paraguay and Paraná), above the geoid, since mid-2023.

**How we get it.** PO.DAAC public Hydrocron API, no account; reaches from the SWORD database (`config/external.yml`). Poor-quality passes are dropped. Published in `external/swot.json`. Command: `python -m pronostica_pipelines external run --only swot`.

**Result (2026-12-28).** Against the DMH gauge on the same days (shape only, the zero differs): Concepción r = 0.998 (RMSE 8 cm, n = 73), Pilar 0.999 (n = 11), Alberdi 0.997 (n = 17), Vallemí 0.991 (n = 116), Villeta 0.988, Asunción 0.961 (44 cm). Poor at Rosario (0.31) and Encarnación (0.14): distant reach or dam. Not used for forecasting (under 4 years, one pass every several days); an independent check.
