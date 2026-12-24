# Source: Sentinel-1 RTC (Microsoft Planetary Computer) — water observed by radar

**Idioma / Language:** [Español](sentinel1.md) · [English](sentinel1.en.md)

| Field | Value |
|---|---|
| Product | Sentinel-1 IW GRD with radiometric terrain correction (RTC, γ⁰), STAC collection `sentinel-1-rtc` |
| Service | Microsoft Planetary Computer, STAC `https://planetarycomputer.microsoft.com/api/stac/v1` (anonymous query; COG URLs are signed with `planetary-computer`, without an account) |
| RTC processing | Catalyst, from ESA's GRD (documented in the collection description) |
| Coverage over the pilot area | 2015-05-14 → today; 704 scenes in 2015–2026 (verified 2026-12-20): 2015: 7, 2016: 46, 2017: 89, 2018: 87, 2019: 82, 2020: 90, 2021: 87, 2022: 14, 2023: 29, 2024: 26, 2025: 58, 2026: 89 — **the archive has gaps** (especially 2022–2024) |
| Orbits | descending; 385 scenes of relative orbit 141 (covers only a strip of the pilot area) and 316 of orbit 68 (covers the whole area, sometimes split into two "slices" that are mosaicked); 3 of orbit 134 |
| Pass time | ~09:10–09:20 UTC (≈ 06 h local) |
| Declared license | `CC-BY-4.0` (`license` field of the collection in the STAC, read 2026-12-20) |
| Terms | https://planetarycomputer.microsoft.com/terms (page rendered with JavaScript: **could not be read automatically**; review by hand) |
| Attribution | «Contains modified Copernicus Sentinel data [año] processed by ESA; Sentinel-1 RTC by Catalyst, distributed by Microsoft Planetary Computer.» (`[año]` = year) |
| Data access | Windowed read (HTTP range) of `vv` (COG of ~1,8 GB per scene); only the crop of the pilot area is downloaded, averaged to the DEM grid (≈30 m) |

The collection description says that a Planetary Computer account is required to obtain SAS tokens in some
uses; the anonymous signing this project uses worked in the tests (2026-12-20), with the service's own rate limits.
If the service were to require an account, the CI step fails softly (see `.github/workflows/ingest.yml`) and the web keeps serving what was already published.

## Why RTC and not GRD
The `sentinel-1-grd` collection (σ⁰ without terrain correction) would be plan B. RTC was chosen because it already provides
calibrated γ⁰ corrected for relief (comparable across orbits) and marks areas not illuminated by the radar as
no data. Plan B was not needed.

## Validation reference: JRC Global Surface Water (`jrc-gsw`)
- Planetary Computer's `jrc-gsw` collection (occurrence v1.4, 1984–2021). The STAC declares the license as
  `proprietary`; the JRC offers this data with free access, asking users to cite Pekel, J.-F., Cottam, A., Gorelick, N. &
  Belward, A. S. (2016), *High-resolution mapping of global surface water and its long-term changes*, Nature 540,
  418–422, https://doi.org/10.1038/nature20584. The JRC data policy page was not verified in this run.
- It is only used to (1) define the **channel/permanent water** (occurrence ≥ 50 %) and (2) validate. The only thing published
  is the derived binary mask `sar/permanent-water-gran-asuncion-limpio.tif` (~13 KB), not the JRC raster.

## What is published
`data/published/v1/sar/` — see [contracts/README.en.md](../../contracts/README.en.md) and [the methodology](../methodology/sar-water.en.md).

## Command
`python -m pronostica_pipelines ingest sentinel1 [--since AAAA-MM-DD] [--max-new N] [--workers N]`. Incremental: it looks for the
passes from the 30 days before the last processed one (the RTC archive arrives late) and processes only those that
are not in `flooded-area.json`. Without previous state it starts at 2026-10-01 (event window); the historical archive
(`--since 2015-01-01`) is run by hand (≈ 1 h with 5 reads in parallel). A pass that fails is skipped and retried
in the next run; the run is recorded in `ingestion/runs.json`.
