# Data quality (`quality`)

**Idioma / Language:** [Español](quality.md) · [English](quality.en.md)

Each observation in `series/` carries `quality`. The values and the `raw_value` are **never altered** to "fix" an
odd datum: they are published exactly as the source delivers them and, where appropriate, flagged.

| `quality` | Meaning |
|---|---|
| `raw` | Value exactly as the source publishes it. It does not imply that it is free of source errors. |
| `suspect` | Value as is, but outside the historical extremes that DMH itself publishes (rule below). Use with caution; it is neither discarded nor corrected. |
| `estimated` | Documented manual correction (`pipelines/curated/corrections.yml` → `corrections/{station_id}.json`). `raw_value` keeps the source's original text. |

## `suspect` rule (S4)

For each station, DMH publishes in `indexconvencional.php` a **historical minimum and maximum** (with date). They are
stored in `pipelines/config/stations.yml` as `dmh_extremes: {min, max, …, as_of}` (`as_of` is the day the table
was read).

> An observation with `fecha <= as_of` and value `< min` or `> max` is marked `suspect`. Observations after
> `as_of` are not evaluated (a new value may be a legitimate record) and `estimated` ones are not touched.

The rule is deterministic and idempotent (`pipelines/pronostica_pipelines/quality.py`, `apply_suspect_rule`): it is reapplied on every
ingestion of `dmh` and of `anuarios`, and an observation that falls back within the extremes returns to `raw`.
The extremes are updated by regenerating `stations.yml` (`pipelines/scripts/build_stations_yml.py`).

Current result (2026-12-20): see the ingestion report; e.g. Encarnación, 2024-12-10, `0.00` m against a DMH historical
minimum of 3,10 m.

## Observed source anomalies (published `raw`, unaltered)

- **Salto del Guairá, 2026-12-09 = 21,37 m**: `vermas_convencional.php` for Salto del Guairá shows 21,37 m that day
  (versus ~6,2 m on the neighboring days), and that same value is the "historical maximum" DMH shows for the station.
  21,37 m is **exactly** the value of Ciudad del Este that day (`2000086248`, 2026-12-09): it looks like a value from another
  station. The `suspect` rule does not catch it because it matches the maximum DMH publishes; it is left `raw`.
- **Puerto Tigre**: historical maximum 7,91 m on 27-11-2026, outside the 15-day window we ingest.
- **Ciudad del Este**: last datum 17-12-2026 (≥ 3 days behind ⇒ freshness `stale`). **Villa Florida**: last datum
  28-02-2025 (`stale`).
- Historical maximums dated today (Concepción, Rosario, Ita Enramada…): they are records of the day according to DMH.
