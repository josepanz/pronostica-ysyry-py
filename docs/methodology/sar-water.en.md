# Methodology — water observed by radar (S15)

**Idioma / Language:** [Español](sar-water.md) · [English](sar-water.en.md)

> **Observed by satellite (radar), automatic estimate, it may fail.** Informative estimate; it is not an official alert
> and does not replace instructions from the authorities.

## What it answers and what it does not
It complements the gauge levels (only ~15 days from the DMH plus the 2021–2025 yearbooks) with **evidence observed from
space**: what surface of the pilot area (Greater Asunción–Limpio, 40×35 km) showed water on each Sentinel-1 pass since
2015. It serves to contrast with the DSM *screening* ([flood-simulation.en.md](flood-simulation.en.md)), which is a
hypothetical scenario. It does **not** measure depth, it is **not** an official map and it does **not** change the 🟢🟡🔴 rule of "¿Me llega el agua?" (Will the water reach me?).

## Processing chain (`pipelines/pronostica_pipelines/sar/`)
1. **Search** (`stac.py`): `sentinel-1-rtc` collection, pilot bbox, IW passes with `vv`. The "slices" of the same date
   and orbit are mosaicked (first valid value).
2. **Reading**: `vv` (linear γ⁰) by window, resampled with `average` (power averaging, multilook) to the **DEM grid**
   (1″ ≈ 30 m, EPSG:4326): the masks overlay the DSM and the map pixel by pixel.
3. **Coverage**: `ok` ≥ 95 % of the area with data; `partial` between 30 % and 95 % (orbit 141 only sees a strip; the
   mask is published with "no data" outside the strip but that pass does **not** enter the comparable series or the
   correlations); `low_coverage` < 30 % (no mask).
4. **Per-pass threshold** (`water.py`): `dB = 10·log10(VV)`. Otsu (1979) on the histogram of the **floodplain zone**
   (cells with DSM connection level ≤ 62 m, ≈ 20 % of the area: it mixes water and land in less unbalanced proportions
   than the full area, where Otsu was unstable: −8,4 to −12,5 dB between passes, because land dominates), **bounded to [−17, −14] dB**.
5. **Water** = VV < threshold **and** DSM connection level ≤ 70 m (top of the scenario range). It discards radar shadows
   and smooth surfaces in high areas, where river water cannot reach.
6. **Permanent channel** = JRC GSW occurrence ≥ 50 % (1984–2021). Observed water is split into class 1 (outside the
   channel: "waterlogging") and class 2 (inside the channel). The area published as `flooded_km2` is class 1 only.
7. **Output**: `uint8` COG mask (0 no water · 1 water outside the channel · 2 water in the channel · 255 no data),
   DEFLATE, ~25–60 KB each, and a record of the pass (threshold, raw Otsu, whether it was bounded, areas, JRC agreement, DMH level).

## Justification of the threshold (and its limits)
- Automatic per-scene threshold methods (Otsu and hierarchical tile-based variants) are the standard in operational
  Sentinel-1 flood mapping chains: Twele, A., Cao, W., Plank, S. & Martinis, S. (2016), *Sentinel-1-based flood
  mapping: a fully automated processing chain*, Int. J. Remote Sensing 37(13), 2990–3004; Chini, M., Hostache, R.,
  Giustarini, L. & Matgen, P. (2017), *A hierarchical split-based approach for parametric thresholding of SAR images*,
  IEEE TGRS 55(12), 6975–6988. Otsu, N. (1979), IEEE Trans. SMC 9(1), 62–66.
- **The [−17, −14] dB bounds do not come from those works: they are a choice of this project**, made by looking at the
  scenes of the area itself: channel water (JRC ≥ 90 %) has a median VV ≈ −19 dB (p5 ≈ −21, p95 ≈ −13 because of
  shoreline pixels), and land with JRC = 0 has a median ≈ −8 dB and p5 ≈ −11 dB. Against JRC occurrence ≥ 50 % on four
  passes of April–May 2023, the per-pixel F1 was highest (0,83–0,86) between −14 and −16 dB, falls to 0,61–0,83 with
  −12/−13 dB due to false positives on wet land, and to 0,68–0,78 with −18 dB due to losing wind-roughened water
  (exploration prior to implementation, 4 passes; it is not the published validation). Without bounds, Otsu on the
  floodplain zone gave −12,1 to −13,9 dB: too permissive.
- Honest consequence: Otsu **almost always lands on the upper bound** (−14 dB) and the method behaves like an almost
  fixed threshold with a small adaptation. The fraction of bounded passes is in `validation.threshold_clamped_fraction`.

## Validation (computed by the pipeline, see `sar/manifest.json → validation`)
1. **Channel at low water**: fraction of the JRC channel (≥ 50 %) that each pass classifies as water; summarised over the
   passes with an Asunción level ≤ P25 of the passes with a level.
2. **Agreement with JRC**: per-pixel precision and F1 of total water against JRC ≥ 50 % (at low water).
3. **Area vs level**: Spearman and Pearson between `flooded_km2` (`ok` passes) and the Asunción daily level of the same
   local day (only 2021–2025 and the last days of 2026). An increasing, not perfect, relationship is expected: the level
   is that of the Paraguay river at Asunción, the area includes tributaries and local rain, and there is one pass every 6–12 days.
The current numbers are in the manifest and are shown on the website (`/escenarios`); they are not copied here so they do not go stale.

## Limitations
- **Urban**: double bounce (flooded ground + walls) makes water between buildings bright; the waterlogged area in
  built-up neighbourhoods is **underestimated** and the radar may "not see" a flooded street.
- **Vegetation**: scrub forest, tall grassland and water hyacinths scatter the signal; water under canopies is not detected.
- **Wind**: it ripples open water and raises its backscatter; the threshold may miss water.
- **Smooth surfaces** (asphalt, runways, metal roofs) may look like water; the DSM plausibility mask only discards those
  in high areas.
- **Resolution**: ≈ 30 m after averaging; shoreline mixing.
- **Cadence and gaps**: one pass every 6–12 days at ~06 h; RTC archive with gaps (few passes 2022–2024). It is not a
  daily series; there is no observation between passes.
- **Anomalous 2020 (unexplained)**: the annual median of the area outside the channel is 72 km² (other years 9–40 km²;
  peaks of 130–244 km² with the river at historic lows) and precision against JRC drops to 0,41. It may be drought +
  wetlands/exposed soil, or a product artefact; it was not investigated further. Those passes are published in the
  series but are **not chosen** as area "peaks" (filter: JRC precision ≥ 0,6).
- **Area vs level**: over all passes with a level (2021–2025 and end of 2026) the Spearman correlation is ≈ 0
  (−0,02; Pearson 0,04; n = 129) and in the upper quarter of levels (≥ 2,13 m, n = 33) Spearman −0,03 and Pearson 0,49
  (pushed by the Dec-2026 peak: 105 km² with 8,07 m). **The expected monotonic relationship** between observed
  waterlogged area and level **was not verified**; variation in area is dominated by local rain, wetlands and false
  positives. No general relationship is claimed: the contrast is valid as point evidence (e.g. December 2026), not as a model.
- **JRC ≤ 2021**: later channels or lagoons are counted as waterlogging.
- **Event start**: `event_window_start` = 2026-10-01 is the start of the *monitoring window*. There is no press record or
  2026 DMH daily series in the repository (only the last 15 days) that justifies a start date for the flood; the area
  series itself shows when it began to grow.
- Historical masks: only those of the 2026 event and the peaks are published (8 by DMH level 2021–2025, 6 by SAR area
  without a level); the `flooded-area.json` series includes all processed passes.

## Day-by-day improvement
Each daily run adds the new passes and recomputes the validation with the accumulated DMH levels: as the level series
grows (the source only exposes 15 days), the basis for contrasting area vs level improves. The threshold is not retrained
with the validation: any change of bounds is recorded in this document.

## S22 — use in retrospect

For a past date, the website looks for a pass **with a published mask within ±3 days** (the closest one; at equal distance, the earlier one) and overlays it ("agua vista por el satélite ese día" (water seen by the satellite that day), 60 % opacity over the simulated water, on by default) with its date and the difference in days; for the chosen place it says whether the radar saw water there (same sentence as S15, naming the pass). Without a nearby mask **none is invented**: the closest pass and its waterlogged area from `flooded-area.json` are reported (or that this project's radar data starts on 2015-05-14). Masks published today: 28 (1,0 MB): the 14 passes of the 2026 event (all `ok` and `partial`, from 2026-10-01), 6 historical peaks by SAR area and 8 peaks by DMH level. The pipeline did not change: extending to all peaks of the reconstructed series would require re-reading passes from Planetary Computer (≈ 35–60 KB each) and remains a future improvement.
