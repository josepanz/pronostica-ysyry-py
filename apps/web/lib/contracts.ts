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
  kind?: 'observado' | 'modelado' | 'estimado';
  frequency?: string;
  requires_account?: boolean;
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
  /** Fuentes además del nivel propio; vacío = solo el propio río. */
  inputs?: ForecastInput[];
  mae_test_m?: number | null;
}
export interface ForecastInput {
  id: string;
  name: string;
  /** Antigüedad (días respecto del último dato) de las lecturas usadas de esa fuente. */
  days_before: number[];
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

// --- Anegamiento por lluvia (contracts/pluvial-manifest.schema.json) ---
export interface PluvialManifest {
  dataset: 'pluvial-ponding';
  version: string;
  method: string;
  notice: string;
  bbox: [number, number, number, number];
  width: number;
  height: number;
  nodata: number;
  file: { path: string; sha256: string; bytes: number };
  dem_source: { path: string; sha256: string };
  bands: { name: 'ponding_class' | 'accumulation_class'; classes: Record<string, string> }[];
  thresholds: { min_depth_m: number; deep_depth_m: number; min_cells: number; origin: string };
  stats: { shallow_cells: number; deep_cells: number; ponding_area_km2: number; cell_area_km2: number };
  outlets: string;
  limitations: string[];
  generated_at: string;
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
  /** Desvío vertical aplicado (m), se suma a la cota del agua. S33: máx(medido con satélite, 0); nunca resta. */
  calibration_bias_m?: number;
  calibration_bias_sd_m?: number;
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
  /** S24: terreno usado (FABDEM, CC BY-NC-SA 4.0) y cauces quemados. */
  terrain?: ScenarioTerrain;
  calibration?: { bias_m: number; robust_sd_m: number; range_m: [number, number]; n_passes: number; file: string; note: string };
  warnings: string[];
  generated_at: string;
}
export interface ScenarioTerrain {
  product: string;
  kind: string;
  license: string;
  license_url: string;
  attribution: string;
  paper: string;
  source: string;
  difference_vs_dsm_m: { median: number; p5: number; p95: number };
  burn: { depth_m: number; kinds: string[]; note: string };
}

// --- S24: perfil del agua entre estaciones (contracts/water-profile.schema.json) ---
export interface WaterProfileGauge {
  station_id: string;
  name: string;
  lat: number;
  lon: number;
  is_anchor: boolean;
  dem_water_m: number;
  /** Cero de la escala (m s.n.m.): medido para Asunción, ESTIMADO para las demás. */
  zero_msnm: number;
  zero_sigma_m: number;
  regression: { a: number; b: number; sigma_m: number; n: number; from: string; to: string };
}
export interface WaterProfile {
  dataset: 'river-water-profile';
  version: string;
  generated_at: string;
  method: string;
  notice: string;
  anchor: { station_id: string; zero_msnm: number; source_url: string; la0_m: number; la0_sigma_m: number };
  assumptions: { epoch_sigma_m: number; dem_quantization_sigma_m: number; min_dem_step_m: number };
  river_profile: { lat: number[]; z_dem_m: number[] };
  gauges: WaterProfileGauge[];
  recent: { from: string; dates: string[]; levels: Record<string, (number | null)[]> };
  sources: string[];
  limitations: string[];
}

// --- S24: calles y rutas (contracts/pilot-roads.schema.json) ---
export interface RoadWay {
  id: number;
  /** Nombre OSM (name o ref); '' si no tiene. */
  n: string;
  /** Índice en `classes`. */
  c: number;
  /** 1 = puente o túnel (no se marca). */
  b: number;
  /** Vértices [lon, lat]. */
  p: [number, number][];
  /** Nivel de conexión del terreno en cada vértice, decímetros; -1 = sin dato. */
  l: number[];
}
export interface PilotRoads {
  dataset: 'pilot-roads';
  version: string;
  generated_at: string;
  bbox: [number, number, number, number];
  license: string;
  attribution: string;
  source: string;
  classes: string[];
  limitations: string[];
  ways: RoadWay[];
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
export type GlofasRow = [string, number];
export interface GlofasSeries {
  point_id: string;
  station_id: string | null;
  name: string;
  river: string;
  kind: 'modelado';
  unit: 'm3/s';
  source_id: string;
  models: { reanalysis: string; operational: string };
  requested: { lat: number; lon: number };
  grid: { lat: number; lon: number };
  selection_note?: string | null;
  mean_discharge_m3s: number | null;
  reanalysis: GlofasRow[];
  operational: GlofasRow[];
  limitations: string[];
  attribution: string;
}
/** [fecha, control, media, p10, p25, p50, p75, p90, mín, máx] */
export type GlofasForecastRow = [string, number | null, number | null, number | null, number | null, number | null, number | null, number | null, number | null, number | null];
export interface GlofasForecast {
  point_id: string;
  station_id: string | null;
  kind: 'modelado';
  unit: 'm3/s';
  model: string;
  ensemble_members: number;
  fetched_at: string;
  columns: string[];
  rows: GlofasForecastRow[];
  limitations: string[];
  attribution: string;
}
export interface PressRecord {
  reading_date: string;
  level_m: number;
  quote: string;
  url: string;
  published_date: string;
  outlet: string;
  date_inferred: boolean;
  notes: string | null;
  quote_verified: boolean | null;
}
export interface PressLevels {
  station_id: string | null;
  station_name: string;
  quality: 'press';
  unit: 'm';
  compiled_on: string;
  method: string;
  records: PressRecord[];
  limitations: string[];
  verified_on: string | null;
}
export interface GlofasFit {
  station_id: string;
  point_id: string;
  kind: 'evaluacion';
  method: string;
  overlap: { from: string; to: string };
  n: number;
  pearson_r: number;
  spearman_rho: number;
  best_lag_days: number;
  lag_search: { lag: number; spearman_rho: number }[];
  fit: { type: 'isotonic'; discharge_m3s: number[]; level_m: number[]; discharge_range_m3s?: number[] };
  residual: { mae_m: number; rmse_m: number; bias_m: number; mae_m_train_half: number; mae_m_test_half: number; n_test: number };
  subperiods: { label: string; from: string; to: string; n: number; best_lag_days: number; pearson_r: number; spearman_rho: number }[];
  verdict: string;
  limitations: string[];
}

/* ---------- S16: perspectiva estacional ---------- */
/** [fecha, días desde el origen, p10, p50, p90] (m) */
export type OutlookRow = [string, number, number, number, number];
export interface OutlookKeyDate {
  date: string;
  horizon_days: number;
  model: string;
  p10: number;
  p50: number;
  p90: number;
  models_raw: { model: string; p10: number; p50: number; p90: number }[];
}
export interface OutlookSkill {
  horizon_days: number;
  model: string;
  best_baseline: string;
  reason: string;
  historic_mae_m?: number | null;
  historic_persistence_mae_m?: number | null;
  historic_climatology_mae_m?: number | null;
  historic_coverage_cal?: number | null;
  recent_mae_m?: number | null;
  recent_persistence_mae_m?: number | null;
  recent_climatology_mae_m?: number | null;
  recent_coverage_cal?: number | null;
}
/** Tramo publicado donde la banda 10–90 % acertó menos del 70 % en las pruebas. */
export interface LowConfidenceRange {
  from: string;
  to: string;
  coverage: number;
  low_confidence: true;
}
export interface Outlook {
  low_confidence_ranges?: LowConfidenceRange[];
  station_id: string;
  generated_at: string;
  model_version: string;
  target_end?: string;
  minimum_end?: string;
  long_range_from_days?: number;
  disclaimer: string;
  limitations: string[];
  sources: string[];
  unit: 'm';
  training: { days_with_data: number; days_dmh_observed: number; period_start: string; period_end: string; runs_to_date: number };
  status: 'published' | 'withheld';
  withheld_reasons?: string[];
  origin: { date: string; level_m: number | null; quality?: string };
  horizon_days?: number;
  columns?: ['date', 'horizon_days', 'p10', 'p50', 'p90'];
  rows?: OutlookRow[];
  model_by_horizon?: { horizon_days: number; model: string }[];
  key_dates?: OutlookKeyDate[];
  analogs?: { year: number; origin_date: string; distance: number; level_m: number; change_30d_m: number; levels_at_horizon_m: Record<string, number> }[];
  official_projections?: { date: string; level_m: number; label: string; issued_on: string | null; source: string; source_url: string | null }[];
  glofas_signal?: { reference_date: string; reference_discharge_m3s: number | null; fetched_at: string; note: string; points: { date: string; ratio_p10: number | null; ratio_p50: number | null; ratio_p90: number | null }[] } | null;
  skill?: OutlookSkill[];
  extrapolation?: { flag: boolean; reasons: string[]; note: string };
  band?: string;
  history?: { runs: number; first_origin_date: string; verified_points: number; mae_7d_m: number | null; mae_7d_n: number; backtest_mae_7d_m: number | null };
  /** S27: nombre de la estación y de dónde sale su serie larga. */
  station_name?: string;
  reconstruction?: { proxy_station: string; proxy_label?: string; lag_days: number; pearson_r: number; sigma_new_m: number; sigma_old_m: number; history_from: string };
}
/** S27: índice de lugares de Paraguay (contracts/places-index.schema.json). Fila: [nombre, tipo, departamento, lat, lon, caja?]. */
export type PlaceRow = [string, number, number, number, number] | [string, number, number, number, number, [number, number, number, number]];
export interface PlacesIndex {
  dataset: 'places-py';
  version: 1;
  generated_at: string;
  osm_data_timestamp?: string | null;
  license: string;
  attribution: string;
  source: string;
  types: string[];
  departments: string[];
  columns: string[];
  items: PlaceRow[];
  note: string;
}
export interface OutlookHistory {
  station_id: string;
  generated_at: string;
  note: string;
  runs: { origin_date: string; run_at: string; origin_level_m: number | null; days_with_data: number; days_dmh_observed: number; points: [number, number | null, number | null, number | null][] }[];
  verification: { by_horizon: { horizon_days: number; n: number; mae_m: number | null; bias_m: number | null; coverage: number | null }[]; verified_points: number };
}
/** [fecha, nivel, calidad (d|p|r|i), sigma] */
export type ReconstructedRow = [string, number, 'd' | 'p' | 'r' | 'i', number | null];
export interface ReconstructedSeries {
  station_id: string;
  kind: 'reconstruido';
  unit: 'm';
  generated_at: string;
  qualities: Record<string, string>;
  press_check: { n: number; mean_error_m: number | null; mae_m: number | null; max_abs_error_m: number | null; note: string };
  annual_extremes_check: { years: number; mean_error_m: number | null; mae_m: number | null; note: string };
  period: { start: string; end: string };
  coverage: { days_with_value: number; days_in_period: number; by_quality: Record<string, number> };
  method: { offset_new_m: number; offset_old_m: number; sigma_new_m: number; overlap_days: number; overlap_pearson_r: number } & Record<string, unknown>;
  observations: ReconstructedRow[];
  limitations: string[];
  attribution: string;
}

// ---- EMAS: estaciones meteorológicas automáticas de la DMH (S23) ----
export type EmasStatus = 'actualizado' | 'retraso_normal' | 'retraso_persistente' | 'retraso_correctivo' | 'inactivo' | 'sin_datos';
export interface EmasStation {
  code: string;
  omm_code: string | null;
  name: string;
  city: string | null;
  department: string | null;
  network: string;
  lat: number;
  lon: number;
  elevation_m: number | null;
  station_type: string | null;
  source_status: 'activo' | 'inactivo';
}
export interface EmasStations {
  generated_at: string;
  source_id: 'dmh-emas';
  source_url: string;
  stations: EmasStation[];
  rejected_stations: number;
  limitations: string[];
}
export interface EmasLatestRow {
  code: string;
  status: EmasStatus;
  obs_at: string | null;
  delay_hours: number | null;
  rain_mm: number | null;
  temp_c: number | null;
  humidity_pct: number | null;
  wind_ms: number | null;
  today_mm: number | null;
  today_last_at: string | null;
  yesterday_mm: number | null;
}
export interface EmasLatest {
  generated_at: string;
  source_updated_at: string;
  today: string;
  yesterday: string;
  thresholds: { id: string; name: string; min_hours: number; max_hours: number | null }[];
  run: { status: RunStatus; at: string; error: string | null };
  stations: EmasLatestRow[];
}
/** [code, mm, first_at, last_at, rev, prev_mm] */
export type EmasDailyRow = [string, number, string, string, number, number | null];
export interface EmasDaily {
  year: number;
  source_id: 'dmh-emas';
  timezone: 'America/Asuncion';
  unit: 'mm';
  columns: ['code', 'mm', 'first_at', 'last_at', 'rev', 'prev_mm'];
  days: Record<string, EmasDailyRow[]>;
  limitations: string[];
}
/** [code, obs_at, rain_mm, temp_c, humidity_pct, wind_ms] */
export type EmasRecentRow = [string, string, number | null, number | null, number | null, number | null];
export interface EmasRecent {
  generated_at: string;
  window_hours: 48;
  columns: ['code', 'obs_at', 'rain_mm', 'temp_c', 'humidity_pct', 'wind_ms'];
  rows: EmasRecentRow[];
  limitations: string[];
}

// ---- S25: períodos de retorno y familias afectadas ----
export interface ReturnPeriodBid {
  source: {
    title: string; organization: string; code: string; published: string; authors: string; url: string; landing_url: string;
    table: string; page_printed: number; page_pdf: number; accessed_on: string; accessed_note: string;
  };
  method: string;
  series: { first_date: string; last_date: string; years: number; note: string };
  zero_msnm: number;
  levels: { return_period_years: number; level_msnm: number; level_m: number }[];
  notes: string[];
}
export interface ReturnPeriodFit {
  id: string;
  sample_id: string;
  sample_label: string;
  sample_kind: 'annp' | 'reconstruida';
  n_years: number;
  first_year: number;
  last_year: number;
  distribution: 'gev' | 'gumbel';
  params: { shape_xi: number | null; location_m: number; scale_m: number };
  loglik: number;
  aic: number;
  aicc: number;
  bootstrap: { kind: string; n_requested: number; n_failed: number; seed: number; level: number };
  levels: { return_period_years: number; level_m: number; ci_low_m: number | null; ci_high_m: number | null }[];
  annual_maxima: { year: number; max_m: number; return_period_years: number }[];
}
export interface ReturnPeriods {
  station_id: string;
  unit: 'm';
  generated_at: string;
  return_periods_years: number[];
  headline_id: string;
  headline_rule: string;
  bid: ReturnPeriodBid;
  own: ReturnPeriodFit[];
  comparison_headline_vs_bid: { return_period_years: number; bid_level_m: number | null; own_level_m: number; difference_m: number | null; bid_inside_own_ci: boolean | null }[];
  limitations: string[];
  attribution: string;
}
export type AffectedMetricId = string;
export interface AffectedMetric { id: AffectedMetricId; label: string; unit: 'familias' | 'personas'; scope: string; reported_by: string }
export interface AffectedRecord {
  metric: AffectedMetricId;
  value: number;
  qualifier: 'exact' | 'approx' | 'at_least';
  as_of: string;
  as_of_inferred: boolean;
  quote: string;
  url: string;
  published_date: string;
  outlet: string;
  notes: string | null;
  quote_verified: boolean | null;
}
export interface Affected {
  generated_at: string;
  compiled_on: string;
  verified_on: string | null;
  method: string;
  metrics: AffectedMetric[];
  records: AffectedRecord[];
  limitations: string[];
}

/* ---- S28: zonas del corredor, defensas y lugares de referencia ---- */
export interface PublishedFile {
  path: string;
  sha256: string;
  bytes: number;
}
export interface Defense {
  name: string;
  kind: 'dique' | 'muro' | 'costanera' | 'terraplén';
  osm_ids: number[];
  length_m: number;
  crest_m: number;
  crest_max_m: number;
  wall_m: number;
  /** Nivel en la escala de la estación de referencia hasta el que (se estima) protege. */
  protects_below_level_m: number;
}
export interface FloodZone {
  id: string;
  name: string;
  station_id: string;
  station_name: string;
  station_zero_msnm: number;
  station_zero_sigma_m: number;
  bbox: [number, number, number, number];
  width: number;
  height: number;
  nodata: number;
  file: PublishedFile;
  dem_source: { path: string; sha256: string };
  calibration_bias_m: number;
  note: string;
  /** S31: ciudad activada pese a una falsa alarma alta (aviso «muy incierta»). */
  very_uncertain?: boolean;
  /** Falsa alarma frente a Sentinel-2 (13 y 18-12-2026). */
  false_alarm?: number[];
  protection: PublishedFile | null;
  defenses: Defense[];
}
export interface FloodZones {
  dataset: 'flood-zones';
  version: string;
  generated_at: string;
  notice: string;
  license: string;
  attribution: string;
  margin_m: number;
  crest_method: string;
  pilot: { station_id: string; station_name: string; station_zero_msnm: number; protection: PublishedFile | null; defenses: Defense[] };
  zones: FloodZone[];
}
/** S31: corredor de 90 m (contracts/flood-corridor.schema.json). */
export interface CorridorPass {
  date: string;
  obs_cells: number;
  offset_m?: number;
  false_alarm_uncalibrated?: number;
  false_alarm?: number;
  hit_rate?: number;
}
export interface CorridorTramo {
  id: string;
  name: string;
  river: 'paraguay' | 'parana';
  axis: 'lat' | 'lon';
  reservoir: boolean;
  bbox: [number, number, number, number];
  width: number;
  height: number;
  nodata: number;
  file: PublishedFile;
  dem_source: PublishedFile;
  calibration_bias_m: number;
  calibration_fitted: boolean;
  passes: CorridorPass[];
}
export interface ParanaStation {
  id: string;
  name: string;
  lon: number;
  lat: number;
  zero_msnm: number;
  zero_sigma_m: number;
  source: string;
  source_url: string;
}
export interface FloodCorridor {
  dataset: 'flood-corridor';
  version: string;
  generated_at: string;
  notice: string;
  license: string;
  attribution: string;
  resolution_m: number;
  split_lon: number;
  confluence: { lat: number; lon: number };
  tramos: CorridorTramo[];
  parana: {
    stations: ParanaStation[];
    reservoir: {
      station_id: string;
      name: string;
      official_level_m: number;
      official_source_url: string;
      water_dem_m: number;
      median_level_m: number;
      zero_msnm: number;
      zero_sigma_m: number;
    };
    rise_quantiles: Record<string, Record<string, [number, number]>>;
  };
  sin_mapa: { name: string; reason: string }[];
}

/** Serie diaria de una escala vecina (contracts/upstream-series.schema.json), solo lo que usa la web. */
export interface UpstreamSeriesData {
  id: string;
  observations: [string, number, ...unknown[]][];
}

/** [nombre, índice de categoría, lon, lat, índice de localidad o -1, marca] */
export type PoiPoint = [string, number, number, number, number, string];
export interface PoiData {
  dataset: 'poi';
  version: string;
  generated_at: string;
  license: string;
  attribution: string;
  osm_base: string;
  areas: { id: string; name: string; bbox: [number, number, number, number] }[];
  categories: { id: string; label: string }[];
  localities: string[];
  points: PoiPoint[];
}

// --- S30: titulares de prensa (contracts/news.schema.json) ---
export interface NewsItem {
  title: string;
  outlet: string;
  published_at: string;
  url: string;
  summary: string | null;
}

export interface News {
  updated_at: string;
  retention_days: number;
  max_items: number;
  sources: { id: string; outlet: string; feed_url: string; ok: boolean }[];
  items: NewsItem[];
}

/** Niveles de referencia oficiales de una escala (INA/PNA): valen SOLO en la escala de esa estación. */
export interface ReferenceLevels {
  alert_m: number;
  evacuation_m: number;
  source: string;
  source_url: string;
}

/** `upstream/index.json` (S14, S29): estaciones vecinas con lectura reciente. */
export interface UpstreamStationSummary {
  id: string;
  source_id: string;
  name: string;
  river: string;
  country: string;
  location: { lat: number; lon: number; note: string } | null;
  latest: { date: string; value: number } | null;
  first_date: string;
  count: number;
  glofas_point: string | null;
  recent?: [string, number][];
  reference_levels?: ReferenceLevels;
}

export interface UpstreamIndex {
  stations: UpstreamStationSummary[];
}

/* ---------- S33: estaciones automáticas de nivel de la DMH (automaticas/stations.json) ---------- */
export interface AutoReading {
  date: string;
  value: number;
  /** Variación diaria que publica la DMH (cm); null si dice S/D. */
  change_cm: number | null;
}
export interface AutoStation {
  id: string;
  name: string;
  source_name: string;
  /** Río o lago, sin la palabra «Río» (p. ej. «Jejuí», «Lago Ypacaraí»). */
  river: string;
  department: string;
  location: { lat: number; lon: number; precision: 'approximate'; note: string };
  /** Estación convencional de la misma ciudad (Alberdi, Pilar); los valores pueden diferir. */
  companion_station_id: string | null;
  status: 'ok' | 'maintenance' | 'no_data' | 'missing';
  stale: boolean;
  latest: AutoReading | null;
  observations: (AutoReading & { first_seen_at: string })[];
}
export interface AutoStationsFile {
  dataset: 'dmh-auto-stations';
  version: string;
  generated_at: string;
  source_url: string;
  attribution: string;
  stale_days: number;
  limitations: string[];
  stations: AutoStation[];
}

/** external/summary.json (S35): qué aporta cada fuente externa y su veredicto. */
export interface ExternalSourceCard {
  id: string;
  title: string;
  kind: 'observado' | 'modelado' | 'estimado';
  status: 'ok' | 'failed' | 'skipped';
  data_until: string | null;
  updated_at: string | null;
  latest: Record<string, unknown> | null;
  note?: string | null;
  verdict: { status: 'contexto' | 'candidata' | 'no_mejora' | 'sin_datos'; text: string };
}
export interface ExternalSummary {
  generated_at: string;
  notice: string;
  sources: ExternalSourceCard[];
}
