import { z } from 'zod';
import type { AutoStationsFile } from './contracts';
import type {
  Affected,
  ReturnPeriods,
  AnnualExtremes,
  Evaluation,
  Forecast,
  GlofasFit,
  Outlook,
  OutlookHistory,
  PlacesIndex,
  UpstreamIndex,
  ReconstructedSeries,
  GlofasForecast,
  GlofasSeries,
  PressLevels,
  News,
  CorrectionsFile,
  DemManifest,
  EmasDaily,
  EmasLatest,
  EmasRecent,
  EmasStations,
  ExternalSummary,
  HydroManifest,
  HydroEvent,
  RainSeries,
  RunsFile,
  SarFloodedArea,
  SarManifest,
  PluvialManifest,
  ScenarioManifest,
  WaterProfile,
  FloodZones,
  FloodCorridor,
  UpstreamSeriesData,
  PoiData,
  PilotRoads,
  Series,
  SourcesFile,
  StationsFile,
  TrendError,
} from './contracts';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'fecha YYYY-MM-DD');
const dateTime = z.iso.datetime({ offset: true });

const source = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    organization: z.string(),
    name: z.string(),
    url: z.url(),
    terms_url: z.string().nullable().optional(),
    license: z.string(),
    attribution: z.string(),
    variables: z.array(z.string()).optional(),
    status: z.enum(['active', 'degraded', 'manual', 'experimental', 'planned']),
    kind: z.enum(['observado', 'modelado', 'estimado']).optional(),
    frequency: z.string().optional(),
    requires_account: z.boolean().optional(),
    ingestion_method: z.string().optional(),
    last_verified_at: dateTime.nullable(),
    limitations: z.array(z.string()),
  })
  .strict();

export const sourcesSchema: z.ZodType<SourcesFile> = z
  .object({ generated_at: dateTime, sources: z.array(source) })
  .strict();

const station = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    source_id: z.string(),
    source_station_code: z.string(),
    name: z.string(),
    river: z.string().nullable(),
    location: z
      .object({
        lat: z.number().min(-90).max(90),
        lon: z.number().min(-180).max(180),
        precision: z.enum(['surveyed', 'source', 'approximate']),
        note: z.string(),
      })
      .strict()
      .nullable(),
    department: z.string().nullable().optional(),
    municipality: z.string().nullable().optional(),
    unit: z.literal('m'),
    gauge_zero_elevation: z.number().nullable(),
    vertical_datum: z.string().nullable(),
    latest: z.object({ date, value: z.number() }).strict().nullable(),
    freshness: z
      .object({
        status: z.enum(['fresh', 'stale', 'failing', 'never']),
        last_success_at: z.string().nullable(),
        last_attempt_at: z.string().nullable(),
      })
      .strict(),
  })
  .strict();

export const stationsSchema: z.ZodType<StationsFile> = z
  .object({ generated_at: dateTime, stations: z.array(station) })
  .strict();

export const seriesSchema: z.ZodType<Series> = z
  .object({
    station_id: z.string(),
    unit: z.literal('m'),
    time_resolution: z.literal('P1D'),
    timezone_original: z.literal('America/Asuncion'),
    observations: z.array(
      z
        .object({
          date,
          value: z.number(),
          quality: z.enum(['raw', 'suspect', 'estimated']),
          source_dataset: z.string(),
          raw_value: z.string(),
          first_seen_at: dateTime,
        })
        .strict(),
    ),
    gaps: z.array(z.object({ from: date, to: date }).strict()),
    revisions: z.array(
      z
        .object({
          date,
          previous_value: z.number(),
          new_value: z.number(),
          detected_at: dateTime,
        })
        .strict(),
    ),
  })
  .strict();

export const runsSchema: z.ZodType<RunsFile> = z
  .object({
    runs: z
      .array(
        z
          .object({
            id: z.string(),
            source_id: z.string(),
            dataset: z.string(),
            started_at: dateTime,
            finished_at: dateTime.nullable(),
            status: z.enum(['success', 'partial', 'failed']),
            records_read: z.number().int(),
            records_written: z.number().int(),
            records_rejected: z.number().int(),
            source_sha256: z.string().nullable(),
            error_message: z.string().nullable(),
            code_version: z.string(),
          })
          .strict(),
      )
      .max(200),
  })
  .strict();

export const eventSchema: z.ZodType<HydroEvent> = z
  .object({
    code: z.string(),
    name: z.string(),
    reference_station_id: z.string(),
    period: z.object({ start: z.string().nullable(), end: z.string().nullable() }),
    peak: z
      .object({
        value: z.number(),
        unit: z.literal('m'),
        date: z.string().nullable(),
        verification: z.enum(['verified', 'documented_pending_verification']),
        source_url: z.string(),
        note: z.string(),
      })
      .strict()
      .nullable(),
    series_available: z.boolean(),
    evidence: z.array(
      z.object({
        title: z.string(),
        url: z.string(),
        accessed_on: date,
        kind: z.enum(['official_table', 'official_report', 'press', 'academic', 'other']),
      }),
    ),
    limitations: z.array(z.string()),
  })
  .strict();

export const hydroManifestSchema: z.ZodType<HydroManifest> = z
  .object({
    layer_id: z.string(),
    source_id: z.string(),
    extracted_at: dateTime,
    query: z.string(),
    license: z.string(),
    attribution: z.string(),
    feature_count: z.number().int().min(0),
    bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    simplification_m: z.number().min(0),
    files: z.array(z.object({ path: z.string(), sha256: z.string(), bytes: z.number().int().min(0) }).strict()).min(1),
    limitations: z.array(z.string()),
  })
  .strict();

export const demManifestSchema: z.ZodType<DemManifest> = z
  .object({
    dataset: z.literal('copernicus-dem-glo30'),
    product_type: z.literal('DSM'),
    resolution_arcsec: z.literal(1),
    approx_resolution_m: z.literal(30),
    horizontal_crs: z.literal('EPSG:4326'),
    vertical_datum: z.literal('EGM2008'),
    nodata: z.number().nullable(),
    files: z.array(
      z
        .object({
          path: z.string(),
          bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
          source_tiles: z.array(z.string()),
          sha256: z.string(),
          width: z.number().int(),
          height: z.number().int(),
        })
        .strict(),
    ),
    license: z.string(),
    attribution: z.string(),
    source_url: z.string(),
    generated_at: dateTime,
    warnings: z.array(z.string()),
  })
  .strict();

export const annualExtremesSchema: z.ZodType<AnnualExtremes> = z
  .object({
    station_id: z.string(),
    source_id: z.string(),
    unit: z.literal('m'),
    transcription: z
      .object({ method: z.string(), transcribed_on: date, verified_by_second_reader: z.boolean() })
      .strict(),
    source_url: z.string(),
    source_image_url: z.string(),
    evidence_sha256: z.string().regex(/^[0-9a-f]{64}$/),
    notes: z.array(z.string()),
    years: z.array(
      z
        .object({
          year: z.number().int(),
          max: z.number(),
          min: z.number(),
          partial_until: date.nullable(),
        })
        .strict(),
    ),
  })
  .strict();

export const correctionsSchema: z.ZodType<CorrectionsFile> = z
  .object({
    station_id: z.string(),
    unit: z.literal('m'),
    notes: z.array(z.string()),
    corrections: z
      .array(
        z
          .object({
            date,
            source_dataset: z.string(),
            original_raw: z.string(),
            corrected_value: z.number(),
            quality: z.literal('estimated'),
            reason: z.string().min(1),
            evidence: z.array(z.object({ title: z.string(), url: z.string() }).strict()).min(1),
            decided_by: z.string(),
            decided_on: date,
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

const evalPeriod = z.object({ start: date, end: date }).strict();

export const evaluationSchema: z.ZodType<Evaluation> = z
  .object({
    station_id: z.string(),
    generated_at: dateTime,
    code_version: z.string(),
    data_sha256: z.string().regex(/^[0-9a-f]{64}$/),
    protocol: z
      .object({
        horizons_days: z.array(z.number().int().min(1)).min(1),
        origin_scheme: z.string(),
        backtest_period: evalPeriod,
        min_train_days: z.number().int().min(1),
        validation_days: z.number().int().min(1),
        interval: z
          .object({
            lower_quantile: z.number(),
            upper_quantile: z.number(),
            nominal_coverage: z.number(),
            residual_source: z.string(),
            method: z.string().optional(),
          })
          .strict(),
        flood_threshold: z.object({ quantile: z.number(), computed_on: z.string(), applied_to: z.string() }).strict(),
        skill_reference: z.string(),
        bias_sign: z.string(),
        seed: z.number().int(),
        libraries: z.record(z.string(), z.string()),
        data_cutoff: date,
        max_lag: z.number().int().min(1).optional(),
        notes: z.array(z.string()),
      })
      .strict(),
    models: z.array(z.object({ id: z.string(), params: z.record(z.string(), z.unknown()) }).strict()).min(1),
    metrics: z.array(
      z
        .object({
          period: z.enum(['backtest', 'test']),
          model: z.string(),
          horizon: z.number().int().min(1),
          subset: z.enum(['all', 'crecida', 'normal']),
          mae: z.number(),
          rmse: z.number(),
          bias: z.number(),
          mase: z.number().nullable(),
          n: z.number().int().min(1),
          coverage_p10_p90: z.number().min(0).max(1).nullable(),
        })
        .strict(),
    ),
    test_period: evalPeriod,
    skipped_origins: z.array(
      z
        .object({
          period: z.enum(['backtest', 'test']),
          reason: z.enum(['missing_input', 'missing_truth', 'beyond_period_end']),
          unit: z.enum(['origin', 'origin_horizon']),
          count: z.number().int().min(0),
        })
        .strict(),
    ),
    conclusion_text: z.string(),
  })
  .strict();

export const rainSeriesSchema: z.ZodType<RainSeries> = z
  .object({
    area_id: z.string().regex(/^[a-z0-9-]+$/),
    source_id: z.string(),
    dataset_version: z.string(),
    unit: z.literal('mm'),
    aggregation: z.literal('areal_mean'),
    time_resolution: z.literal('P1D'),
    bbox: z.array(z.number()).length(4),
    observations: z.array(
      z.object({ date, value: z.number().min(0), cells_used: z.number().int().min(1) }).strict(),
    ),
    gaps: z.array(z.object({ from: date, to: date }).strict()),
    limitations: z.array(z.string()),
  })
  .strict();

const nullableNum = z.number().nullable();

export const forecastSchema: z.ZodType<Forecast> = z
  .object({
    station_id: z.string(),
    issued_at: dateTime,
    origin_date: date,
    model_id: z.string().nullable(),
    model_version: z.string(),
    code_version: z.string(),
    training_period: evalPeriod.nullable(),
    max_lag: z.number().int().min(1),
    lags_used: z.array(z.number().int().min(1)),
    status: z.enum(['published', 'withheld']),
    withheld_reasons: z.array(z.string()),
    guards: z
      .object({
        level_in_range: z
          .object({
            ok: z.boolean(),
            origin_level: nullableNum,
            train_min: nullableNum,
            train_max: nullableNum,
            margin_fraction: z.number(),
          })
          .strict(),
        window_continuous: z
          .object({ ok: z.boolean(), required_days: z.number().int(), observed_days: z.number().int() })
          .strict(),
        last_observation_age_days: z
          .object({ ok: z.boolean(), value: z.number().int(), max_allowed: z.number().int() })
          .strict(),
        horizons_withheld: z.array(z.object({ lead_days: z.number().int().min(1), reason: z.string() }).strict()),
      })
      .strict(),
    values: z.array(
      z
        .object({
          valid_date: date,
          lead_days: z.number().int().min(1),
          model_id: z.string(),
          p10: z.number(),
          p50: z.number(),
          p90: z.number(),
          interval_calibrated: z.boolean(),
          inputs: z
            .array(z.object({ id: z.string(), name: z.string(), days_before: z.array(z.number().int().min(0)) }).strict())
            .optional(),
          mae_test_m: nullableNum.optional(),
        })
        .strict(),
    ),
    skill_summary: z
      .object({
        nominal_coverage: z.number(),
        mase_backtest: z.array(
          z.object({ lead_days: z.number().int(), model_id: z.string(), mase: nullableNum }).strict(),
        ),
        coverage_test: z.array(
          z
            .object({ lead_days: z.number().int(), model_id: z.string(), coverage: z.number().min(0).max(1).nullable() })
            .strict(),
        ),
      })
      .strict(),
    limitations: z.array(z.string()),
    verification: z
      .object({
        checked_at: dateTime,
        complete: z.boolean(),
        items: z.array(
          z
            .object({
              valid_date: date,
              lead_days: z.number().int(),
              observed: z.number(),
              error: z.number(),
              inside_interval: z.boolean(),
            })
            .strict(),
        ),
      })
      .strict()
      .optional(),
  })
  .strict();

const bbox4 = z.tuple([z.number(), z.number(), z.number(), z.number()]);

export const pluvialManifestSchema: z.ZodType<PluvialManifest> = z
  .object({
    dataset: z.literal('pluvial-ponding'),
    version: z.string(),
    method: z.string(),
    notice: z.string(),
    bbox: bbox4,
    width: z.number().int(),
    height: z.number().int(),
    nodata: z.number().int(),
    file: z.object({ path: z.string(), sha256: z.string(), bytes: z.number().int() }).strict(),
    dem_source: z.object({ path: z.string(), sha256: z.string() }).strict(),
    bands: z.array(z.object({ name: z.enum(['ponding_class', 'accumulation_class']), classes: z.record(z.string(), z.string()) }).strict()).length(2),
    thresholds: z.object({ min_depth_m: z.number(), deep_depth_m: z.number(), min_cells: z.number().int(), origin: z.string() }).strict(),
    stats: z.object({ shallow_cells: z.number().int(), deep_cells: z.number().int(), ponding_area_km2: z.number(), cell_area_km2: z.number() }).strict(),
    outlets: z.string(),
    limitations: z.array(z.string()),
    generated_at: z.string(),
  })
  .strict();

export const scenarioManifestSchema: z.ZodType<ScenarioManifest> = z
  .object({
    dataset: z.literal('scenario-connect-level'),
    version: z.string(),
    method: z.string(),
    notice: z.string(),
    vertical_datum: z.literal('EGM2008'),
    bbox: bbox4,
    width: z.number().int(),
    height: z.number().int(),
    nodata: z.number(),
    file: z.object({ path: z.string(), sha256: z.string(), bytes: z.number().int() }).strict(),
    dem_source: z.object({ path: z.string(), sha256: z.string() }).strict(),
    seeds: z
      .object({
        description: z.string(),
        hydro_layer: z.string(),
        hydro_sha256: z.string(),
        cell_count: z.number().int(),
        elevation_m: z.object({ p5: z.number(), p50: z.number(), p95: z.number() }).strict(),
        wbm: z.string().nullable().optional(),
      })
      .strict(),
    suggested_range: z.object({ min_m: z.number(), max_m: z.number(), step_m: z.number().positive() }).strict(),
    aggregates: z
      .object({
        min_m: z.number(),
        step_m: z.number().positive(),
        area_km2: z.array(z.number()),
        cells: z.array(z.number().int()),
      })
      .strict(),
    gauge: z
      .object({
        station_id: z.string(),
        zero_msnm: z.number(),
        zero_datum: z.string(),
        dem_datum: z.string(),
        datum_uncertainty_m: z.number(),
        dem_uncertainty_m: z.number(),
        vertical_uncertainty_m: z.number(),
        slope_cm_per_km: z.object({ min: z.number(), max: z.number() }).strict(),
        port: z.object({ lat: z.number(), lon: z.number() }).strict(),
        source_url: z.string(),
        accessed_on: z.string(),
        verification: z.record(z.string(), z.unknown()),
        distance_assumption: z.string(),
        calibration_bias_m: z.number().optional(),
        calibration_bias_sd_m: z.number().optional(),
      })
      .strict(),
    presets: z.array(
      z
        .object({
          id: z.string(),
          label: z.string(),
          level_m: z.number(),
          range_m: z.tuple([z.number(), z.number()]).optional(),
          range_verified: z.boolean().optional(),
          target_date: date.optional(),
          issued_on: date.optional(),
          kind: z.enum(['projection', 'observed_peak']),
          source: z.string(),
          source_url: z.string(),
          accessed_on: z.string(),
          note: z.string().optional(),
        })
        .strict(),
    ),
    terrain: z
      .object({
        product: z.string(),
        kind: z.string(),
        license: z.string(),
        license_url: z.string(),
        attribution: z.string(),
        paper: z.string(),
        source: z.string(),
        difference_vs_dsm_m: z.object({ median: z.number(), p5: z.number(), p95: z.number() }).strict(),
        burn: z.object({ depth_m: z.number(), kinds: z.array(z.string()), note: z.string() }).strict(),
      })
      .strict()
      .optional(),
    calibration: z
      .object({ bias_m: z.number(), robust_sd_m: z.number(), range_m: z.tuple([z.number(), z.number()]), n_passes: z.number().int(), file: z.string(), note: z.string() })
      .strict()
      .optional(),
    warnings: z.array(z.string()),
    generated_at: dateTime,
  })
  .strict();

export const waterProfileSchema: z.ZodType<WaterProfile> = z
  .object({
    dataset: z.literal('river-water-profile'),
    version: z.string(),
    generated_at: dateTime,
    method: z.string(),
    notice: z.string(),
    anchor: z.object({ station_id: z.string(), zero_msnm: z.number(), source_url: z.string(), la0_m: z.number(), la0_sigma_m: z.number() }).strict(),
    assumptions: z.object({ epoch_sigma_m: z.number(), dem_quantization_sigma_m: z.number(), min_dem_step_m: z.number() }).strict(),
    river_profile: z.object({ lat: z.array(z.number()), z_dem_m: z.array(z.number()) }).strict(),
    gauges: z.array(
      z
        .object({
          station_id: z.string(),
          name: z.string(),
          lat: z.number(),
          lon: z.number(),
          is_anchor: z.boolean(),
          dem_water_m: z.number(),
          zero_msnm: z.number(),
          zero_sigma_m: z.number(),
          regression: z.object({ a: z.number(), b: z.number(), sigma_m: z.number(), n: z.number().int(), from: z.string(), to: z.string() }).strict(),
        })
        .strict(),
    ),
    recent: z.object({ from: date, dates: z.array(date), levels: z.record(z.string(), z.array(z.number().nullable())) }).strict(),
    sources: z.array(z.string()),
    limitations: z.array(z.string()),
  })
  .strict();

export const pilotRoadsSchema: z.ZodType<PilotRoads> = z
  .object({
    dataset: z.literal('pilot-roads'),
    version: z.string(),
    generated_at: dateTime,
    bbox: bbox4,
    license: z.string(),
    attribution: z.string(),
    source: z.string(),
    terrain_sha256: z.string(),
    level_unit: z.string(),
    densify_m: z.number(),
    classes: z.array(z.string()),
    dropped_never_flooded: z.number().int(),
    limitations: z.array(z.string()),
    ways: z.array(
      z.object({ id: z.number().int(), n: z.string(), c: z.number().int(), b: z.number().int(), p: z.array(z.tuple([z.number(), z.number()])), l: z.array(z.number().int()) }).strict(),
    ),
  })
  .strict() as unknown as z.ZodType<PilotRoads>;

const trendRow = z
  .object({ h: z.number().int().min(1), n: z.number().int().min(1), p10: z.number(), p50: z.number(), p90: z.number() })
  .strict();

export const trendErrorSchema: z.ZodType<TrendError> = z
  .object({
    station_id: z.string(),
    method: z.string(),
    training: z
      .object({ from: date, to: date, observations: z.number().int(), max_level_m: z.number(), source: z.string() })
      .strict(),
    horizons: z.array(z.number().int().min(1)),
    windows: z.object({ '3': z.array(trendRow), '7': z.array(trendRow) }).strict(),
    damped: z
      .object({
        window: z.number().int(),
        phi: z.number().min(0).max(1),
        select_horizon: z.number().int().min(1),
        phis_tested: z.array(z.number()),
        mae_by_phi: z.record(z.string(), z.number()),
        bands: z.array(trendRow),
      })
      .strict()
      .optional(),
    warnings: z.array(z.string()),
    generated_at: dateTime,
  })
  .strict();

/* ---- Agua observada por radar (S15) ---- */

const sarStat = z.object({ n: z.number().int(), median: nullableNum, p10: nullableNum, p90: nullableNum }).strict();
const sarCorr = z.object({ n: z.number().int(), pearson: nullableNum, spearman: nullableNum }).strict();

export const sarFloodedAreaSchema: z.ZodType<SarFloodedArea> = z
  .object({
    dataset: z.literal('sentinel-1-rtc'),
    version: z.literal('1'),
    synthetic: z.literal(true).optional(),
    region_id: z.string(),
    bbox: bbox4,
    notice: z.string(),
    generated_at: dateTime,
    level_station_id: z.string(),
    area_aoi_km2: z.number(),
    unit: z.literal('km2'),
    event_window_start: date,
    passes: z.array(
      z
        .object({
          id: z.string(),
          datetime: dateTime,
          date,
          orbit: z.number().int(),
          direction: z.string(),
          platform: z.string(),
          scenes: z.array(z.string()).min(1),
          coverage: z.number().min(0).max(1),
          status: z.enum(['ok', 'partial', 'low_coverage']),
          threshold_db: nullableNum,
          otsu_db: nullableNum,
          threshold_clamped: z.boolean().nullable(),
          valid_km2: nullableNum,
          flooded_km2: nullableNum,
          channel_water_km2: nullableNum,
          jrc_precision: nullableNum,
          jrc_recall: nullableNum,
          level_m: nullableNum,
          mask: z.string().nullable(),
        })
        .strict(),
    ),
  })
  .strict();

export const sarManifestSchema: z.ZodType<SarManifest> = z
  .object({
    dataset: z.literal('sentinel-1-rtc'),
    version: z.literal('1'),
    synthetic: z.literal(true).optional(),
    region_id: z.string(),
    bbox: bbox4,
    notice: z.string(),
    generated_at: dateTime,
    source: z
      .object({
        stac_url: z.string(),
        collection: z.string(),
        polarization: z.string(),
        source_url: z.string(),
        terms_url: z.string(),
        license: z.string(),
        attribution: z.string(),
        validation_reference: z.string(),
      })
      .strict(),
    grid: z.object({ crs: z.literal('EPSG:4326'), width: z.number().int(), height: z.number().int(), approx_resolution_m: z.number() }).strict(),
    classification: z
      .object({
        method: z.string(),
        threshold_bounds_db: z.tuple([z.number(), z.number()]),
        classes: z.array(z.object({ value: z.number().int(), label: z.string() }).strict()),
      })
      .strict(),
    permanent_water_file: z.object({ path: z.string(), sha256: z.string(), bytes: z.number().int() }).strict(),
    event_window_start: date,
    counts: z
      .object({
        passes: z.number().int(),
        passes_ok: z.number().int(),
        passes_partial: z.number().int(),
        masks: z.number().int(),
        first_date: z.string().nullable(),
        last_date: z.string().nullable(),
      })
      .strict(),
    masks: z.array(
      z
        .object({
          id: z.string(),
          date,
          datetime: dateTime,
          path: z.string(),
          reason: z.enum(['evento', 'pico-nivel', 'pico-area-sar']),
          sha256: z.string(),
          bytes: z.number().int(),
        })
        .strict(),
    ),
    validation: z
      .object({
        reference: z.string(),
        low_water_level_max_m: nullableNum,
        channel_recall_low_water: sarStat,
        channel_recall_all: sarStat,
        jrc_precision_low_water: sarStat,
        jrc_f1_low_water: sarStat,
        level_vs_flooded_km2: sarCorr,
        upper_quartile_level_min_m: nullableNum,
        level_vs_flooded_km2_upper_quartile: sarCorr,
        level_vs_total_water_km2: sarCorr,
        threshold_clamped_fraction: nullableNum,
        notes: z.array(z.string()),
      })
      .strict(),
    limitations: z.array(z.string()),
  })
  .strict();
const glofasRow = z.tuple([date, z.number()]);
const nullNum = z.number().nullable();

export const glofasSeriesSchema: z.ZodType<GlofasSeries> = z
  .object({
    point_id: z.string().regex(/^[a-z0-9-]+$/),
    station_id: z.string().nullable(),
    name: z.string(),
    river: z.string(),
    kind: z.literal('modelado'),
    unit: z.literal('m3/s'),
    source_id: z.string(),
    models: z.object({ reanalysis: z.string(), operational: z.string() }).strict(),
    requested: z.object({ lat: z.number(), lon: z.number() }).strict(),
    grid: z.object({ lat: z.number(), lon: z.number() }).strict(),
    selection_note: z.string().nullable().optional(),
    mean_discharge_m3s: z.number().nullable(),
    reanalysis: z.array(glofasRow),
    operational: z.array(glofasRow),
    limitations: z.array(z.string()),
    attribution: z.string(),
  })
  .strict();

export const glofasForecastSchema: z.ZodType<GlofasForecast> = z
  .object({
    point_id: z.string(),
    station_id: z.string().nullable(),
    kind: z.literal('modelado'),
    unit: z.literal('m3/s'),
    model: z.string(),
    ensemble_members: z.number().int().min(1),
    fetched_at: dateTime,
    columns: z.array(z.string()),
    rows: z.array(z.tuple([date, nullNum, nullNum, nullNum, nullNum, nullNum, nullNum, nullNum, nullNum, nullNum])),
    limitations: z.array(z.string()),
    attribution: z.string(),
  })
  .strict();

export const pressLevelsSchema: z.ZodType<PressLevels> = z
  .object({
    station_id: z.string().nullable(),
    station_name: z.string(),
    quality: z.literal('press'),
    unit: z.literal('m'),
    compiled_on: date,
    method: z.string(),
    records: z.array(
      z
        .object({
          reading_date: date,
          level_m: z.number(),
          quote: z.string().min(1),
          url: z.url(),
          published_date: date,
          outlet: z.string(),
          date_inferred: z.boolean(),
          notes: z.string().nullable(),
          quote_verified: z.boolean().nullable(),
        })
        .strict(),
    ),
    limitations: z.array(z.string()),
    verified_on: date.nullable(),
  })
  .strict();

export const glofasFitSchema: z.ZodType<GlofasFit> = z
  .object({
    station_id: z.string(),
    point_id: z.string(),
    kind: z.literal('evaluacion'),
    method: z.string(),
    overlap: z.object({ from: date, to: date }).strict(),
    n: z.number().int(),
    pearson_r: z.number(),
    spearman_rho: z.number(),
    best_lag_days: z.number().int(),
    lag_search: z.array(z.object({ lag: z.number().int(), spearman_rho: z.number() }).strict()),
    fit: z
      .object({
        type: z.literal('isotonic'),
        discharge_m3s: z.array(z.number()),
        level_m: z.array(z.number()),
        discharge_range_m3s: z.array(z.number()).optional(),
      })
      .strict(),
    residual: z
      .object({
        mae_m: z.number(),
        rmse_m: z.number(),
        bias_m: z.number(),
        mae_m_train_half: z.number(),
        mae_m_test_half: z.number(),
        n_test: z.number().int(),
      })
      .strict(),
    subperiods: z.array(z.object({ label: z.string(), from: date, to: date, n: z.number().int(), best_lag_days: z.number().int(), pearson_r: z.number(), spearman_rho: z.number() }).strict()),
    verdict: z.string(),
    limitations: z.array(z.string()),
  })
  .strict();

/* ---------- S16: perspectiva estacional ---------- */
const nn = z.number().nullable();
export const outlookSchema: z.ZodType<Outlook> = z
  .object({
    station_id: z.string(),
    generated_at: dateTime,
    model_version: z.string(),
    target_end: date.optional(),
    minimum_end: date.optional(),
    long_range_from_days: z.number().int().optional(),
    disclaimer: z.string(),
    limitations: z.array(z.string()),
    sources: z.array(z.string()),
    unit: z.literal('m'),
    training: z.object({ days_with_data: z.number().int(), days_dmh_observed: z.number().int(), period_start: date, period_end: date, runs_to_date: z.number().int() }).strict(),
    status: z.enum(['published', 'withheld']),
    withheld_reasons: z.array(z.string()).optional(),
    origin: z.object({ date, level_m: nn, quality: z.string().optional() }).strict(),
    horizon_days: z.number().int().optional(),
    columns: z.tuple([z.literal('date'), z.literal('horizon_days'), z.literal('p10'), z.literal('p50'), z.literal('p90')]).optional(),
    rows: z.array(z.tuple([date, z.number().int(), z.number(), z.number(), z.number()])).optional(),
    model_by_horizon: z.array(z.object({ horizon_days: z.number().int(), model: z.string() }).strict()).optional(),
    key_dates: z
      .array(
        z
          .object({
            date,
            horizon_days: z.number().int(),
            model: z.string(),
            p10: z.number(),
            p50: z.number(),
            p90: z.number(),
            models_raw: z.array(z.object({ model: z.string(), p10: z.number(), p50: z.number(), p90: z.number() }).strict()),
          })
          .strict(),
      )
      .optional(),
    analogs: z
      .array(
        z
          .object({ year: z.number().int(), origin_date: date, distance: z.number(), level_m: z.number(), change_30d_m: z.number(), levels_at_horizon_m: z.record(z.string(), z.number()) })
          .strict(),
      )
      .optional(),
    official_projections: z
      .array(z.object({ date, level_m: z.number(), label: z.string(), issued_on: z.string().nullable(), source: z.string(), source_url: z.string().nullable() }).strict())
      .optional(),
    glofas_signal: z
      .object({
        reference_date: date,
        reference_discharge_m3s: nn,
        fetched_at: dateTime,
        note: z.string(),
        points: z.array(z.object({ date, ratio_p10: nn, ratio_p50: nn, ratio_p90: nn }).strict()),
      })
      .strict()
      .nullable()
      .optional(),
    skill: z.array(z.object({ horizon_days: z.number().int(), model: z.string(), best_baseline: z.string(), reason: z.string() }).catchall(z.union([z.number(), z.string(), z.null()]))).optional(),
    extrapolation: z.object({ flag: z.boolean(), reasons: z.array(z.string()), note: z.string() }).strict().optional(),
    band: z.string().optional(),
    low_confidence_ranges: z.array(z.object({ from: date, to: date, coverage: z.number(), low_confidence: z.literal(true) }).strict()).optional(),
    history: z
      .object({ runs: z.number().int(), first_origin_date: date, verified_points: z.number().int(), mae_7d_m: nn, mae_7d_n: z.number().int(), backtest_mae_7d_m: nn })
      .strict()
      .optional(),
    station_name: z.string().optional(),
    reconstruction: z
      .object({ proxy_station: z.string(), proxy_label: z.string().optional(), lag_days: z.number().int(), pearson_r: z.number(), sigma_new_m: z.number(), sigma_old_m: z.number(), history_from: date })
      .passthrough()
      .optional(),
  })
  .strict() as unknown as z.ZodType<Outlook>;

export const placesIndexSchema: z.ZodType<PlacesIndex> = z
  .object({
    dataset: z.literal('places-py'),
    version: z.literal(1),
    generated_at: dateTime,
    osm_data_timestamp: z.string().nullable().optional(),
    license: z.string(),
    attribution: z.string(),
    source: z.string(),
    types: z.array(z.string()),
    departments: z.array(z.string()),
    columns: z.array(z.string()),
    items: z.array(
      z.union([
        z.tuple([z.string().min(1), z.number().int().min(0), z.number().int().min(0), z.number(), z.number()]),
        z.tuple([z.string().min(1), z.number().int().min(0), z.number().int().min(0), z.number(), z.number(), z.tuple([z.number(), z.number(), z.number(), z.number()])]),
      ]),
    ),
    note: z.string(),
  })
  .strict() as unknown as z.ZodType<PlacesIndex>;

export const outlookHistorySchema: z.ZodType<OutlookHistory> = z
  .object({
    station_id: z.string(),
    generated_at: dateTime,
    note: z.string(),
    runs: z.array(
      z
        .object({
          origin_date: date,
          run_at: dateTime,
          origin_level_m: nn,
          days_with_data: z.number().int(),
          days_dmh_observed: z.number().int(),
          points: z.array(z.tuple([z.number().int(), nn, nn, nn])),
        })
        .strict(),
    ),
    verification: z
      .object({
        by_horizon: z.array(z.object({ horizon_days: z.number().int(), n: z.number().int(), mae_m: nn, bias_m: nn, coverage: nn }).strict()),
        verified_points: z.number().int(),
      })
      .strict(),
  })
  .strict();

export const reconstructedSchema: z.ZodType<ReconstructedSeries> = z
  .object({
    station_id: z.string(),
    kind: z.literal('reconstruido'),
    unit: z.literal('m'),
    generated_at: dateTime,
    qualities: z.record(z.string(), z.string()),
    press_check: z.object({ n: z.number().int(), mean_error_m: nn, mae_m: nn, max_abs_error_m: nn, note: z.string() }).strict(),
    annual_extremes_check: z.object({ years: z.number().int(), mean_error_m: nn, mae_m: nn, note: z.string() }).strict(),
    period: z.object({ start: date, end: date }).strict(),
    coverage: z.object({ days_with_value: z.number().int(), days_in_period: z.number().int(), by_quality: z.record(z.string(), z.number().int()) }).strict(),
    method: z.object({ offset_new_m: z.number(), offset_old_m: z.number(), sigma_new_m: z.number(), overlap_days: z.number().int(), overlap_pearson_r: z.number() }).passthrough(),
    observations: z.array(z.tuple([date, z.number(), z.enum(['d', 'p', 'r', 'i']), nn])),
    limitations: z.array(z.string()),
    attribution: z.string(),
  })
  .strict() as unknown as z.ZodType<ReconstructedSeries>;

// ---- EMAS (S23) ----
const nullableNumber = z.number().nullable();
const nullableText = z.string().nullable();

export const emasStationsSchema: z.ZodType<EmasStations> = z
  .object({
    generated_at: dateTime,
    source_id: z.literal('dmh-emas'),
    source_url: z.string(),
    stations: z.array(
      z
        .object({
          code: z.string().regex(/^[0-9A-Za-z]+$/),
          omm_code: nullableText,
          name: z.string(),
          city: nullableText,
          department: nullableText,
          network: z.string(),
          lat: z.number().min(-28).max(-19),
          lon: z.number().min(-63).max(-54),
          elevation_m: nullableNumber,
          station_type: nullableText,
          source_status: z.enum(['activo', 'inactivo']),
        })
        .strict(),
    ),
    rejected_stations: z.number().int().min(0),
    limitations: z.array(z.string()),
  })
  .strict();

export const emasLatestSchema: z.ZodType<EmasLatest> = z
  .object({
    generated_at: dateTime,
    source_updated_at: dateTime,
    today: date,
    yesterday: date,
    thresholds: z.array(z.object({ id: z.string(), name: z.string(), min_hours: z.number(), max_hours: nullableNumber }).strict()),
    run: z.object({ status: z.enum(['success', 'partial', 'failed']), at: dateTime, error: nullableText }).strict(),
    stations: z.array(
      z
        .object({
          code: z.string(),
          status: z.enum(['actualizado', 'retraso_normal', 'retraso_persistente', 'retraso_correctivo', 'inactivo', 'sin_datos']),
          obs_at: dateTime.nullable(),
          delay_hours: z.number().min(0).nullable(),
          rain_mm: z.number().min(0).nullable(),
          temp_c: nullableNumber,
          humidity_pct: nullableNumber,
          wind_ms: nullableNumber,
          today_mm: z.number().min(0).nullable(),
          today_last_at: dateTime.nullable(),
          yesterday_mm: z.number().min(0).nullable(),
        })
        .strict(),
    ),
  })
  .strict();

export const emasDailySchema: z.ZodType<EmasDaily> = z
  .object({
    year: z.number().int().min(2000).max(2100),
    source_id: z.literal('dmh-emas'),
    timezone: z.literal('America/Asuncion'),
    unit: z.literal('mm'),
    columns: z.tuple([z.literal('code'), z.literal('mm'), z.literal('first_at'), z.literal('last_at'), z.literal('rev'), z.literal('prev_mm')]),
    days: z.record(z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.array(z.tuple([z.string(), z.number().min(0), dateTime, dateTime, z.number().int().min(0), nullableNumber]))),
    limitations: z.array(z.string()),
  })
  .strict();

export const emasRecentSchema: z.ZodType<EmasRecent> = z
  .object({
    generated_at: dateTime,
    window_hours: z.literal(48),
    columns: z.tuple([z.literal('code'), z.literal('obs_at'), z.literal('rain_mm'), z.literal('temp_c'), z.literal('humidity_pct'), z.literal('wind_ms')]),
    rows: z.array(z.tuple([z.string(), dateTime, nullableNumber, nullableNumber, nullableNumber, nullableNumber])),
    limitations: z.array(z.string()),
  })
  .strict();

// ---- S25: períodos de retorno y familias afectadas ----
const url = z.url();
export const returnPeriodsSchema: z.ZodType<ReturnPeriods> = z
  .object({
    station_id: z.string(),
    unit: z.literal('m'),
    generated_at: dateTime,
    return_periods_years: z.array(z.number().int()).min(1),
    headline_id: z.string(),
    headline_rule: z.string(),
    bid: z
      .object({
        source: z
          .object({
            title: z.string(), organization: z.string(), code: z.string(), published: z.string(), authors: z.string(),
            url, landing_url: url, table: z.string(), page_printed: z.number().int(), page_pdf: z.number().int(),
            accessed_on: date, accessed_note: z.string(),
          })
          .strict(),
        method: z.string(),
        series: z.object({ first_date: date, last_date: date, years: z.number().int(), note: z.string() }).strict(),
        zero_msnm: z.number(),
        levels: z.array(z.object({ return_period_years: z.number().int(), level_msnm: z.number(), level_m: z.number() }).strict()),
        notes: z.array(z.string()),
      })
      .strict(),
    own: z.array(
      z
        .object({
          id: z.string(), sample_id: z.string(), sample_label: z.string(), sample_kind: z.enum(['annp', 'reconstruida']),
          n_years: z.number().int(), first_year: z.number().int(), last_year: z.number().int(),
          distribution: z.enum(['gev', 'gumbel']),
          params: z.object({ shape_xi: z.number().nullable(), location_m: z.number(), scale_m: z.number() }).strict(),
          loglik: z.number(), aic: z.number(), aicc: z.number(),
          bootstrap: z.object({ kind: z.string(), n_requested: z.number().int(), n_failed: z.number().int(), seed: z.number().int(), level: z.number() }).strict(),
          levels: z.array(z.object({ return_period_years: z.number().int(), level_m: z.number(), ci_low_m: z.number().nullable(), ci_high_m: z.number().nullable() }).strict()),
          annual_maxima: z.array(z.object({ year: z.number().int(), max_m: z.number(), return_period_years: z.number() }).strict()),
        })
        .strict(),
    ),
    comparison_headline_vs_bid: z.array(
      z.object({ return_period_years: z.number().int(), bid_level_m: z.number().nullable(), own_level_m: z.number(), difference_m: z.number().nullable(), bid_inside_own_ci: z.boolean().nullable() }).strict(),
    ),
    limitations: z.array(z.string()),
    attribution: z.string(),
  })
  .strict();

export const affectedSchema: z.ZodType<Affected> = z
  .object({
    generated_at: dateTime,
    compiled_on: date,
    verified_on: date.nullable(),
    method: z.string(),
    metrics: z.array(z.object({ id: z.string(), label: z.string(), unit: z.enum(['familias', 'personas']), scope: z.string(), reported_by: z.string() }).strict()),
    records: z.array(
      z
        .object({
          metric: z.string(), value: z.number().int().nonnegative(), qualifier: z.enum(['exact', 'approx', 'at_least']),
          as_of: date, as_of_inferred: z.boolean(), quote: z.string().min(1), url, published_date: date, outlet: z.string(),
          notes: z.string().nullable(), quote_verified: z.boolean().nullable(),
        })
        .strict(),
    ),
    limitations: z.array(z.string()),
  })
  .strict();

/* ---- S28: espejo Zod de contracts/flood-zones y contracts/poi ---- */
const publishedFile = z.object({ path: z.string(), sha256: z.string(), bytes: z.number().int().min(1) }).strict();
const defense = z
  .object({
    name: z.string(),
    kind: z.enum(['dique', 'muro', 'costanera', 'terraplén']),
    osm_ids: z.array(z.number().int()),
    length_m: z.number().int().min(0),
    crest_m: z.number(),
    crest_max_m: z.number(),
    wall_m: z.number(),
    protects_below_level_m: z.number(),
  })
  .strict();

export const floodZonesSchema: z.ZodType<FloodZones> = z
  .object({
    dataset: z.literal('flood-zones'),
    version: z.string(),
    generated_at: dateTime,
    notice: z.string(),
    license: z.string(),
    attribution: z.string(),
    margin_m: z.number().min(0),
    crest_method: z.string(),
    pilot: z
      .object({ station_id: z.string(), station_name: z.string(), station_zero_msnm: z.number(), protection: publishedFile.nullable(), defenses: z.array(defense) })
      .strict(),
    zones: z.array(
      z
        .object({
          id: z.string().regex(/^[a-z0-9-]+$/),
          name: z.string(),
          station_id: z.string(),
          station_name: z.string(),
          station_zero_msnm: z.number(),
          station_zero_sigma_m: z.number(),
          bbox: bbox4,
          width: z.number().int().min(1),
          height: z.number().int().min(1),
          nodata: z.number(),
          file: publishedFile,
          dem_source: z.object({ path: z.string(), sha256: z.string() }).strict(),
          calibration_bias_m: z.number(),
          note: z.string(),
          very_uncertain: z.boolean().optional(),
          false_alarm: z.array(z.number()).optional(),
          protection: publishedFile.nullable(),
          defenses: z.array(defense),
        })
        .strict(),
    ),
  })
  .strict() as unknown as z.ZodType<FloodZones>;

const num = z.number();
export const floodCorridorSchema: z.ZodType<FloodCorridor> = z
  .object({
    dataset: z.literal('flood-corridor'),
    version: z.string(),
    generated_at: dateTime,
    notice: z.string(),
    license: z.string(),
    attribution: z.string(),
    resolution_m: num,
    split_lon: num,
    confluence: z.object({ lat: num, lon: num }).strict(),
    tramos: z.array(
      z
        .object({
          id: z.string().regex(/^[a-z0-9-]+$/),
          name: z.string(),
          river: z.enum(['paraguay', 'parana']),
          axis: z.enum(['lat', 'lon']),
          reservoir: z.boolean(),
          bbox: bbox4,
          width: z.number().int().min(1),
          height: z.number().int().min(1),
          nodata: num,
          file: publishedFile,
          dem_source: publishedFile,
          calibration_bias_m: num,
          calibration_fitted: z.boolean(),
          passes: z.array(z.object({ date: z.string(), obs_cells: num, offset_m: num.optional(), false_alarm_uncalibrated: num.optional(), false_alarm: num.optional(), hit_rate: num.optional() }).strict()),
        })
        .strict(),
    ),
    parana: z
      .object({
        stations: z.array(z.object({ id: z.string(), name: z.string(), lon: num, lat: num, zero_msnm: num, zero_sigma_m: num, source: z.string(), source_url: z.string() }).strict()),
        reservoir: z
          .object({ station_id: z.string(), name: z.string(), official_level_m: num, official_source_url: z.string(), water_dem_m: num, median_level_m: num, zero_msnm: num, zero_sigma_m: num })
          .strict(),
        rise_quantiles: z.record(z.string(), z.record(z.string(), z.tuple([num, num]))),
      })
      .strict(),
    sin_mapa: z.array(z.object({ name: z.string(), reason: z.string() }).strict()),
  })
  .strict() as unknown as z.ZodType<FloodCorridor>;

export const upstreamSeriesSchema: z.ZodType<UpstreamSeriesData> = z
  .looseObject({ id: z.string(), observations: z.array(z.tuple([z.string(), num]).rest(z.unknown())) }) as unknown as z.ZodType<UpstreamSeriesData>;

export const poiSchema: z.ZodType<PoiData> = z
  .object({
    dataset: z.literal('poi'),
    version: z.string(),
    generated_at: dateTime,
    license: z.string(),
    attribution: z.string(),
    osm_base: z.string(),
    areas: z.array(z.object({ id: z.string(), name: z.string(), bbox: bbox4 }).strict()),
    categories: z.array(z.object({ id: z.string(), label: z.string() }).strict()),
    localities: z.array(z.string()),
    points: z.array(z.tuple([z.string().min(1), z.number().int().min(0), z.number(), z.number(), z.number().int().min(-1), z.string()])),
  })
  .strict() as unknown as z.ZodType<PoiData>;

export const newsSchema: z.ZodType<News> = z
  .object({
    updated_at: z.iso.datetime(),
    retention_days: z.number().int().min(1),
    max_items: z.number().int().min(1),
    sources: z.array(z.object({ id: z.string().min(1), outlet: z.string().min(1), feed_url: z.url(), ok: z.boolean() }).strict()),
    items: z
      .array(
        z
          .object({
            title: z.string().min(1).max(300),
            outlet: z.string().min(1),
            published_at: z.iso.datetime(),
            url: z.url().startsWith('https://'),
            summary: z.string().max(200).nullable(),
          })
          .strict(),
      )
      .max(200),
  })
  .strict();

/* ---------- S29: índice de escalas vecinas ---------- */
export const upstreamIndexSchema: z.ZodType<UpstreamIndex> = z
  .object({
    stations: z.array(
      z
        .object({
          id: z.string(),
          source_id: z.string(),
          name: z.string(),
          river: z.string(),
          country: z.string(),
          location: z.object({ lat: z.number(), lon: z.number(), note: z.string() }).strict().nullable(),
          latest: z.object({ date, value: z.number() }).strict().nullable(),
          first_date: date,
          count: z.number().int(),
          glofas_point: z.string().nullable(),
          recent: z.array(z.tuple([date, z.number()])).optional(),
          reference_levels: z.object({ alert_m: z.number(), evacuation_m: z.number(), source: z.string(), source_url: z.string() }).strict().optional(),
        })
        .strict(),
    ),
  })
  .strict();

/* ---------- S33: estaciones automáticas de nivel ---------- */
const autoReading = { date, value: z.number(), change_cm: z.number().nullable() };
export const autoStationsSchema: z.ZodType<AutoStationsFile> = z
  .object({
    dataset: z.literal('dmh-auto-stations'),
    version: z.string(),
    generated_at: dateTime,
    source_url: z.string(),
    attribution: z.string(),
    stale_days: z.number().int(),
    limitations: z.array(z.string()),
    stations: z.array(
      z
        .object({
          id: z.string(),
          name: z.string(),
          source_name: z.string(),
          river: z.string(),
          department: z.string(),
          location: z.object({ lat: z.number(), lon: z.number(), precision: z.literal('approximate'), note: z.string() }).strict(),
          companion_station_id: z.string().nullable(),
          status: z.enum(['ok', 'maintenance', 'no_data', 'missing']),
          stale: z.boolean(),
          latest: z.object(autoReading).strict().nullable(),
          observations: z.array(z.object({ ...autoReading, first_seen_at: dateTime }).strict()),
        })
        .strict(),
    ),
  })
  .strict();

export const externalSummarySchema: z.ZodType<ExternalSummary> = z
  .object({
    generated_at: dateTime,
    notice: z.string(),
    sources: z.array(
      z
        .object({
          id: z.string(),
          title: z.string(),
          kind: z.enum(['observado', 'modelado', 'estimado']),
          status: z.enum(['ok', 'failed', 'skipped']),
          data_until: z.string().nullable(),
          updated_at: z.string().nullable(),
          latest: z.record(z.string(), z.unknown()).nullable(),
          note: z.string().nullable().optional(),
          verdict: z
            .object({ status: z.enum(['contexto', 'candidata', 'no_mejora', 'sin_datos']), text: z.string() })
            .strict(),
        })
        .strict(),
    ),
  })
  .strict();
