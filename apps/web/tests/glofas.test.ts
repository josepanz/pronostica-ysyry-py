import { describe, expect, it } from 'vitest';
import { glofasForecastSchema, glofasSeriesSchema, pressLevelsSchema } from '@/lib/schemas';
import { buildModelChart } from '@/lib/glofas';
import type { GlofasForecast, GlofasSeries, PressLevels, Series } from '@/lib/contracts';

// Datos SINTÉTICOS (synthetic: true): solo para probar el contrato y el armado del gráfico.
const glofas: GlofasSeries = {
  point_id: 'test', station_id: 'dmh-1', name: 'Prueba', river: 'Paraguay', kind: 'modelado', unit: 'm3/s',
  source_id: 'glofas-openmeteo', models: { reanalysis: 'consolidated_v4', operational: 'forecast_v4' },
  requested: { lat: -25.3, lon: -57.65 }, grid: { lat: -25.275, lon: -57.675 }, selection_note: null,
  mean_discharge_m3s: 100,
  reanalysis: [['2025-12-31', 90]],
  operational: [['2026-01-01', 100], ['2026-01-02', 110], ['2026-01-03', 120]],
  limitations: [], attribution: 'x',
};
const forecast: GlofasForecast = {
  point_id: 'test', station_id: 'dmh-1', kind: 'modelado', unit: 'm3/s', model: 'forecast_v4', ensemble_members: 50,
  fetched_at: '2026-01-03T12:00:00Z',
  columns: ['date', 'control', 'mean', 'p10', 'p25', 'p50', 'p75', 'p90', 'min', 'max'],
  rows: [['2026-01-03', 120, 121, 100, 110, 120, 130, 140, 90, 150], ['2026-01-04', 125, 126, 105, 115, 125, 135, 145, 95, 155]],
  limitations: [], attribution: 'x',
};
const press: PressLevels = {
  station_id: 'dmh-1', station_name: 'Prueba', quality: 'press', unit: 'm', compiled_on: '2026-12-20', method: 'm',
  records: [{ reading_date: '2026-01-02', level_m: 1.5, quote: 'cita', url: 'https://example.org/n', published_date: '2026-01-02', outlet: 'Medio', date_inferred: false, notes: null, quote_verified: false }],
  limitations: [], verified_on: null,
};
const level = {
  station_id: 'dmh-1', unit: 'm', time_resolution: 'P1D', timezone_original: 'America/Asuncion', gaps: [], revisions: [],
  observations: [{ date: '2026-01-01', value: 1, quality: 'raw', source_dataset: 'd', raw_value: '1m', first_seen_at: '2026-01-01T00:00:00Z' }],
} as unknown as Series;

describe('contratos S14', () => {
  it('aceptan datos válidos y rechazan campos extra, unidad errónea y calidad no press', () => {
    expect(glofasSeriesSchema.safeParse(glofas).success).toBe(true);
    expect(glofasSeriesSchema.safeParse({ ...glofas, extra: 1 }).success).toBe(false);
    expect(glofasSeriesSchema.safeParse({ ...glofas, kind: 'observado' }).success).toBe(false);
    expect(glofasForecastSchema.safeParse(forecast).success).toBe(true);
    expect(glofasForecastSchema.safeParse({ ...forecast, unit: 'm' }).success).toBe(false);
    expect(pressLevelsSchema.safeParse(press).success).toBe(true);
    expect(pressLevelsSchema.safeParse({ ...press, quality: 'raw' }).success).toBe(false);
  });
});

describe('buildModelChart', () => {
  it('une nivel DMH, prensa, caudal y pronóstico sobre un eje diario sin interpolar', () => {
    const m = buildModelChart(level, glofas, forecast, press, '2026-01-01');
    expect(m.dates).toEqual(['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04']);
    expect(m.dmh).toEqual([1, null, null, null]);
    expect(m.press[1]?.value).toBe(1.5);
    expect(m.press[1]?.verified).toBe(false);
    // el caudal operativo se corta donde empieza el pronóstico (no se duplican las dos líneas)
    expect(m.glofasOperational).toEqual([100, 110, null, null]);
    expect(m.forecast.p50).toEqual([null, null, 120, 125]);
    expect(m.forecastStart).toBe('2026-01-03');
  });
  it('sin pronóstico ni prensa solo grafica lo que hay', () => {
    const m = buildModelChart(level, glofas, null, null, '2026-01-01');
    expect(m.dates.at(-1)).toBe('2026-01-03');
    expect(m.press.every((p) => p === null)).toBe(true);
    expect(m.forecastStart).toBeNull();
  });
});
