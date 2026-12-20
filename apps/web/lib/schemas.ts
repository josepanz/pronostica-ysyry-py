import { z } from 'zod';
import type {
  AnnualExtremes,
  CorrectionsFile,
  DemManifest,
  HydroEvent,
  RainSeries,
  RunsFile,
  Series,
  SourcesFile,
  StationsFile,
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
