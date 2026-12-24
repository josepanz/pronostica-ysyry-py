# Return periods of the Paraguay River level at Asunción (S25)

**Idioma / Language:** [Español](return-periods.md) · [English](return-periods.en.md)

> «¿Qué tan seguido llega el río a esta altura?» ("How often does the river reach this height?") Statistics of **past** annual maxima: it is not a forecast, it does not say whether the river is going to rise, and it assumes a climate that does not change. TWO separate calculations are shown, the IDB's and ours, and the difference between them.

## What "1 in 100 years" means

It is a **1 % probability that this level is reached or exceeded in any given year** (1/T). It is not "once every hundred years": it can happen two years in a row, or not once in 300 years. 1 in 2 = 50 % each year; 1 in 10 = 10 %; 1 in 500 = 0.2 %.

## Source 1 — IDB (not recalculated)

Technical Note **IDB-TN-02494**, *Riesgo de inundación en Bañados de Asunción: efectos del cambio climático* ("Flood risk in the Bañados of Asunción: effects of climate change") (IDB, Housing and Urban Development Division, April 2023). Section 4.6 «Análisis extremal» ("Extreme value analysis"), **Table 4**, printed page **74** (page 77 of the PDF). GEV distribution (`genextreme`) chosen for the lowest mean squared error between CDFs; series of levels at the port of Asunción 1904-01-01 → 2019-12-31 (117 years; the IDB truncates the series at 01/01/2020 and warns of a change in trend around 1975). Gauge zero = 54.04 m a.s.l. (section 4.5, p. 71).

| Return period | IDB level (m a.s.l.) | Gauge (m) = m a.s.l. − 54.04 |
|---|---|---|
| 2 years | 59.18 | 5.14 |
| 5 | 60.51 | 6.47 |
| 10 | 61.21 | 7.17 |
| 25 | 61.93 | 7.89 |
| 50 | 62.37 | 8.33 |
| 100 | 62.74 | 8.70 |
| 500 | 63.39 | 9.35 |

Manual transcription from the PDF (`pipelines/curated/return_periods_bid.yml`). The IDB site blocks automated downloads (Cloudflare); the PDF was read on 2026-12-23 from a web.archive.org copy of the same URL. The PDF text comes out jumbled by the layout: it was checked that the 7 elevations are in the order of the 7 periods and increase. The IDB **does not publish confidence intervals** in that PDF; Annex IV with the parameters was not in the document consulted.

## Source 2 — our analysis (`pronostica_pipelines/returnperiods.py`)

- **Data**: annual maxima = highest **daily** reading of the calendar year. Two samples (not independent of each other):
  - `annp-1980-2025`: ANNP annual extremes transcribed from a chart (46 years, no second reader).
  - `reconstruida-1910-2025`: reconstructed series (DMH since 2021; before that, Puerto Pilcomayo + per-era offset) with the rule of **≥ 90 % of days with data** per year (101 years; the others are discarded because a gap could hide the peak).
  - The current year (2026) **does not enter** the fit: the flood has not ended.
- **Models**: GEV and Gumbel by maximum likelihood (SciPy). They are compared by AICc.
- **Intervals**: **parametric** bootstrap (1000 samples simulated from the fitted model, refit and 2.5–97.5 % percentiles), fixed seed `20261223` → reproducible. Degenerate fits are discarded and counted (`n_failed`, 0 in the published run).
- **Headline**: fixed rule (not chosen a posteriori): the longest sample and, within it, the distribution with the lowest AICc → `reconstruida-1910-2025-gev` (ξ = −0.27, bounded tail).

### Results (run 2026-12-23, port gauge, m)

| T (years) | IDB | Ours (headline), 95 % CI | Difference |
|---|---|---|---|
| 2 | 5.14 | 4.97 (4.62–5.30) | −0.17 |
| 5 | 6.47 | 6.33 (5.95–6.66) | −0.14 |
| 10 | 7.17 | 7.03 (6.60–7.37) | −0.14 |
| 25 | 7.89 | 7.73 (7.18–8.13) | −0.16 |
| 50 | 8.33 | 8.15 (7.48–8.66) | −0.18 |
| 100 | 8.70 | 8.49 (7.69–9.11) | −0.21 |
| 500 | 9.35 | 9.08 (7.97–9.98) | −0.27 |

The IDB value falls within our interval at all 7 frequencies. The other three fits (ANNP 1980–2025 GEV/Gumbel and reconstructed Gumbel) are in the JSON and in the «Todos los ajustes propios» ("All our own fits") table on the website: the Gumbel over-extrapolates the tail (11.2 m at 100 years with the long series) and has a worse AICc (392.99 vs 381.39).

### Why they differ (hypotheses, not demonstrated)

Our value is 0.14–0.27 m lower. Possible causes: (1) the IDB uses the DMH's own series since 1904 and we use a reconstruction with an offset that **underestimates the large peaks** (the reconstructed 1983 maximum is 8.83 m against the official 9.01 m, −0.18 m); (2) the sample ends in 2025, with recent low years (2021–2025); (3) different parameter estimation (the IDB does not publish its parameters).

## Where today's level falls

`lib/returnPeriods.ts`: the level is placed between two columns of the table (without interpolating an "exact T": a figure such as "1 in 93 years" would give false precision). With Asunción at 8.68 m (2026-12-22): according to the IDB between 1 in 50 and 1 in 100 years (1–2 % per year); according to our calculation between 1 in 100 and 1 in 500 (0.2–1 %). Home page label (only with the IDB table, fixed rule): < 1 in 2 → «Nivel habitual» ("Usual level"); 2–10 → «Crecida frecuente» ("Frequent flood"); 10–50 → «Crecida grande (poco frecuente)» ("Large flood (infrequent)"); ≥ 50 → «Crecida extraordinaria» ("Extraordinary flood"). **There are no official alert thresholds published in a verifiable way** (press reports mention different marks depending on the outlet), so none are shown; this is not a risk traffic light or an alert.

## Limits

Assumed stationarity (El Niño, climate change and channel changes are not in the model); heavily extrapolated tails (46–101 years to talk about 100–500); reconstructed and ANNP series not independent (the reconstruction offset was set with the ANNP extremes 1980–2019); daily maxima per calendar year (a flood that crosses 31 December is split into two years, e.g. 2015); manual transcription of the IDB and ANNP data.

## Reproducing

`python -m pronostica_pipelines ingest return-periods` → `data/published/v1/return-periods/dmh-2000086218.json` (contract `contracts/return-periods.schema.json`).
