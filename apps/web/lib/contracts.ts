// Tipos derivados a mano de contracts/*.schema.json (v1). Cualquier cambio de contrato
// se hace primero en contracts/ y después acá y en lib/schemas.ts.

export type FreshnessStatus = 'fresh' | 'stale' | 'failing' | 'never';
export type LocationPrecision = 'surveyed' | 'source' | 'approximate';
export type SourceStatus = 'active' | 'degraded' | 'manual' | 'experimental' | 'planned';
export type ObservationQuality = 'raw' | 'suspect' | 'estimated';
export type PeakVerification = 'verified' | 'documented_pending_verification';
export type EvidenceKind = 'official_table' | 'official_report' | 'press' | 'academic' | 'other';
export type RunStatus = 'success' | 'partial' | 'failed';

export interface Source {
  id: string;
  organization: string;
  name: string;
  url: string;
  terms_url?: string | null;
  license: string;
  attribution: string;
  variables?: string[];
  status: SourceStatus;
  ingestion_method?: string;
  last_verified_at: string | null;
  limitations: string[];
}
export interface SourcesFile {
  generated_at: string;
  sources: Source[];
}

export interface StationLocation {
  lat: number;
  lon: number;
  precision: LocationPrecision;
  note: string;
}
export interface Station {
  id: string;
  source_id: string;
  source_station_code: string;
  name: string;
  river: string | null;
  location: StationLocation | null;
  department?: string | null;
  municipality?: string | null;
  unit: 'm';
  gauge_zero_elevation: number | null;
  vertical_datum: string | null;
  latest: { date: string; value: number } | null;
  freshness: { status: FreshnessStatus; last_success_at: string | null; last_attempt_at: string | null };
}
export interface StationsFile {
  generated_at: string;
  stations: Station[];
}

export interface Observation {
  date: string;
  value: number;
  quality: ObservationQuality;
  source_dataset: string;
  raw_value: string;
  first_seen_at: string;
}
export interface SeriesGap {
  from: string;
  to: string;
}
export interface SeriesRevision {
  date: string;
  previous_value: number;
  new_value: number;
  detected_at: string;
}
export interface Series {
  station_id: string;
  unit: 'm';
  time_resolution: 'P1D';
  timezone_original: 'America/Asuncion';
  observations: Observation[];
  gaps: SeriesGap[];
  revisions: SeriesRevision[];
}

export interface Run {
  id: string;
  source_id: string;
  dataset: string;
  started_at: string;
  finished_at: string | null;
  status: RunStatus;
  records_read: number;
  records_written: number;
  records_rejected: number;
  source_sha256: string | null;
  error_message: string | null;
  code_version: string;
}
export interface RunsFile {
  runs: Run[];
}

export interface EventPeak {
  value: number;
  unit: 'm';
  date: string | null;
  verification: PeakVerification;
  source_url: string;
  note: string;
}
export interface EventEvidence {
  title: string;
  url: string;
  accessed_on: string;
  kind: EvidenceKind;
}
export interface HydroEvent {
  code: string;
  name: string;
  reference_station_id: string;
  period: { start: string | null; end: string | null };
  peak: EventPeak | null;
  series_available: boolean;
  evidence: EventEvidence[];
  limitations: string[];
}

export interface DemFile {
  path: string;
  /** [minLon, minLat, maxLon, maxLat] */
  bbox: [number, number, number, number];
  source_tiles: string[];
  sha256: string;
  width: number;
  height: number;
}
export interface DemManifest {
  dataset: 'copernicus-dem-glo30';
  product_type: 'DSM';
  resolution_arcsec: 1;
  approx_resolution_m: 30;
  horizontal_crs: 'EPSG:4326';
  vertical_datum: 'EGM2008';
  nodata: number | null;
  files: DemFile[];
  license: string;
  attribution: string;
  source_url: string;
  generated_at: string;
  warnings: string[];
}

export interface HydroManifest {
  layer_id: string;
  source_id: string;
  extracted_at: string;
  query: string;
  license: string;
  attribution: string;
  feature_count: number;
  /** Piloto: área cubierta por la consulta; nacional: extensión de las geometrías. */
  bbox: [number, number, number, number];
  simplification_m: number;
  files: { path: string; sha256: string; bytes: number }[];
  limitations: string[];
}

export interface AnnualExtremeYear {
  year: number;
  max: number;
  min: number;
  partial_until: string | null;
}
export interface AnnualExtremes {
  station_id: string;
  source_id: string;
  unit: 'm';
  transcription: { method: string; transcribed_on: string; verified_by_second_reader: boolean };
  source_url: string;
  source_image_url: string;
  evidence_sha256: string;
  notes: string[];
  years: AnnualExtremeYear[];
}

export interface CorrectionEvidence {
  title: string;
  url: string;
}
export interface Correction {
  date: string;
  source_dataset: string;
  original_raw: string;
  corrected_value: number;
  quality: 'estimated';
  reason: string;
  evidence: CorrectionEvidence[];
  decided_by: string;
  decided_on: string;
}
export interface CorrectionsFile {
  station_id: string;
  unit: 'm';
  notes: string[];
  corrections: Correction[];
}

export type EvalPeriodName = 'backtest' | 'test';
export type EvalSubset = 'all' | 'crecida' | 'normal';
export interface EvalPeriod {
  start: string;
  end: string;
}
export interface EvalMetric {
  period: EvalPeriodName;
  model: string;
  horizon: number;
  subset: EvalSubset;
  mae: number;
  rmse: number;
  bias: number;
  mase: number | null;
  n: number;
  coverage_p10_p90: number | null;
}
export interface EvalSkipped {
  period: EvalPeriodName;
  reason: 'missing_input' | 'missing_truth' | 'beyond_period_end';
  unit: 'origin' | 'origin_horizon';
  count: number;
}
export interface EvalProtocol {
  horizons_days: number[];
  origin_scheme: string;
  backtest_period: EvalPeriod;
  min_train_days: number;
  validation_days: number;
  interval: { lower_quantile: number; upper_quantile: number; nominal_coverage: number; residual_source: string; method?: string };
  flood_threshold: { quantile: number; computed_on: string; applied_to: string };
  skill_reference: string;
  bias_sign: string;
  seed: number;
  libraries: Record<string, string>;
  data_cutoff: string;
  max_lag?: number;
  notes: string[];
}
export interface Evaluation {
  station_id: string;
  generated_at: string;
  code_version: string;
  data_sha256: string;
  protocol: EvalProtocol;
  models: { id: string; params: Record<string, unknown> }[];
  metrics: EvalMetric[];
  test_period: EvalPeriod;
  skipped_origins: EvalSkipped[];
  conclusion_text: string;
}

export interface RainObservation {
  date: string;
  value: number;
  cells_used: number;
}
export interface RainSeries {
  area_id: string;
  source_id: string;
  dataset_version: string;
  unit: 'mm';
  aggregation: 'areal_mean';
  time_resolution: 'P1D';
  bbox: number[];
  observations: RainObservation[];
  gaps: SeriesGap[];
  limitations: string[];
}

export type ForecastStatus = 'published' | 'withheld';
export interface ForecastValue {
  valid_date: string;
  lead_days: number;
  model_id: string;
  p10: number;
  p50: number;
  p90: number;
  interval_calibrated: boolean;
}
export interface ForecastVerificationItem {
  valid_date: string;
  lead_days: number;
  observed: number;
  error: number;
  inside_interval: boolean;
}
export interface Forecast {
  station_id: string;
  issued_at: string;
  origin_date: string;
  model_id: string | null;
  model_version: string;
  code_version: string;
  training_period: { start: string; end: string } | null;
  max_lag: number;
  lags_used: number[];
  status: ForecastStatus;
  withheld_reasons: string[];
  guards: {
    level_in_range: {
      ok: boolean;
      origin_level: number | null;
      train_min: number | null;
      train_max: number | null;
      margin_fraction: number;
    };
    window_continuous: { ok: boolean; required_days: number; observed_days: number };
    last_observation_age_days: { ok: boolean; value: number; max_allowed: number };
    horizons_withheld: { lead_days: number; reason: string }[];
  };
  values: ForecastValue[];
  skill_summary: {
    nominal_coverage: number;
    mase_backtest: { lead_days: number; model_id: string; mase: number | null }[];
    coverage_test: { lead_days: number; model_id: string; coverage: number | null }[];
  };
  limitations: string[];
  verification?: { checked_at: string; complete: boolean; items: ForecastVerificationItem[] };
}

// --- Escenarios (contracts/scenario-manifest.schema.json, contracts/trend-error.schema.json) ---
export interface ScenarioPreset {
  id: string;
  label: string;
  level_m: number;
  range_m?: [number, number];
  range_verified?: boolean;
  target_date?: string;
  issued_on?: string;
  kind: 'projection' | 'observed_peak';
  source: string;
  source_url: string;
  accessed_on: string;
  note?: string;
}
export interface ScenarioGauge {
  station_id: string;
  zero_msnm: number;
  zero_datum: string;
  dem_datum: string;
  datum_uncertainty_m: number;
  dem_uncertainty_m: number;
  vertical_uncertainty_m: number;
  slope_cm_per_km: { min: number; max: number };
  port: { lat: number; lon: number };
  source_url: string;
  accessed_on: string;
  verification: Record<string, unknown>;
  distance_assumption: string;
}
export interface ScenarioAggregates {
  min_m: number;
  step_m: number;
  area_km2: number[];
  cells: number[];
}
export interface ScenarioManifest {
  dataset: 'scenario-connect-level';
  version: string;
  method: string;
  notice: string;
  vertical_datum: 'EGM2008';
  bbox: [number, number, number, number];
  width: number;
  height: number;
  nodata: number;
  file: { path: string; sha256: string; bytes: number };
  dem_source: { path: string; sha256: string };
  seeds: {
    description: string;
    hydro_layer: string;
    hydro_sha256: string;
    cell_count: number;
    elevation_m: { p5: number; p50: number; p95: number };
    wbm?: string | null;
  };
  suggested_range: { min_m: number; max_m: number; step_m: number };
  aggregates: ScenarioAggregates;
  gauge: ScenarioGauge;
  presets: ScenarioPreset[];
  warnings: string[];
  generated_at: string;
}
export interface TrendBandRow {
  h: number;
  n: number;
  p10: number;
  p50: number;
  p90: number;
}
export interface TrendDamped {
  window: number;
  phi: number;
  select_horizon: number;
  phis_tested: number[];
  mae_by_phi: Record<string, number>;
  bands: TrendBandRow[];
}
export interface TrendError {
  station_id: string;
  method: string;
  training: { from: string; to: string; observations: number; max_level_m: number; source: string };
  horizons: number[];
  windows: { '3': TrendBandRow[]; '7': TrendBandRow[] };
  /** Opcional: tendencia amortiguada (nivel_h = último + pendiente · Σ φ^i). */
  damped?: TrendDamped;
  warnings: string[];
  generated_at: string;
}

/* ---- Agua observada por radar (Sentinel-1), S15 ---- */

export type SarPassStatus = 'ok' | 'partial' | 'low_coverage';
export type SarMaskReason = 'evento' | 'pico-nivel' | 'pico-area-sar';

export interface SarPass {
  id: string;
  datetime: string;
  /** Día local (America/Asuncion). */
  date: string;
  orbit: number;
  direction: string;
  platform: string;
  scenes: string[];
  coverage: number;
  status: SarPassStatus;
  threshold_db: number | null;
  otsu_db: number | null;
  threshold_clamped: boolean | null;
  valid_km2: number | null;
  /** Agua observada fuera del cauce permanente. */
  flooded_km2: number | null;
  channel_water_km2: number | null;
  jrc_precision: number | null;
  jrc_recall: number | null;
  level_m: number | null;
  mask: string | null;
}
export interface SarFloodedArea {
  dataset: 'sentinel-1-rtc';
  version: '1';
  synthetic?: true;
  region_id: string;
  bbox: [number, number, number, number];
  notice: string;
  generated_at: string;
  level_station_id: string;
  area_aoi_km2: number;
  unit: 'km2';
  event_window_start: string;
  passes: SarPass[];
}
export interface SarStat {
  n: number;
  median: number | null;
  p10: number | null;
  p90: number | null;
}
export interface SarCorr {
  n: number;
  pearson: number | null;
  spearman: number | null;
}
export interface SarMaskEntry {
  id: string;
  date: string;
  datetime: string;
  path: string;
  reason: SarMaskReason;
  sha256: string;
  bytes: number;
}
export interface SarManifest {
  dataset: 'sentinel-1-rtc';
  version: '1';
  synthetic?: true;
  region_id: string;
  bbox: [number, number, number, number];
  notice: string;
  generated_at: string;
  source: {
    stac_url: string;
    collection: string;
    polarization: string;
    source_url: string;
    terms_url: string;
    license: string;
    attribution: string;
    validation_reference: string;
  };
  grid: { crs: 'EPSG:4326'; width: number; height: number; approx_resolution_m: number };
  classification: { method: string; threshold_bounds_db: [number, number]; classes: { value: number; label: string }[] };
  permanent_water_file: { path: string; sha256: string; bytes: number };
  event_window_start: string;
  counts: { passes: number; passes_ok: number; passes_partial: number; masks: number; first_date: string | null; last_date: string | null };
  masks: SarMaskEntry[];
  validation: {
    reference: string;
    low_water_level_max_m: number | null;
    channel_recall_low_water: SarStat;
    channel_recall_all: SarStat;
    jrc_precision_low_water: SarStat;
    jrc_f1_low_water: SarStat;
    level_vs_flooded_km2: SarCorr;
    upper_quartile_level_min_m: number | null;
    level_vs_flooded_km2_upper_quartile: SarCorr;
    level_vs_total_water_km2: SarCorr;
    threshold_clamped_fraction: number | null;
    notes: string[];
  };
  limitations: string[];
}
