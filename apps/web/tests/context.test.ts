import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatRecord, latestOf, timelineOf } from '@/lib/affected';
import { buildCityRows, change7d, cityName, shiftDate, trendOf } from '@/lib/cities';
import { availableYears, buildYearSeries, dayIndex, dayLabels, peaksOf, toggleYear, type Obs } from '@/lib/compare';
import type { Affected, Station } from '@/lib/contracts';
import {
  annualPercent, axisDomain, axisPercent, formatPercent, frequencyPhrase, placeLevel, placementText, statusFrom, type LevelPoint,
} from '@/lib/returnPeriods';
import { affectedSchema, returnPeriodsSchema } from '@/lib/schemas';

const BID: LevelPoint[] = [
  { t: 2, level: 5.14 }, { t: 5, level: 6.47 }, { t: 10, level: 7.17 }, { t: 25, level: 7.89 }, { t: 50, level: 8.33 }, { t: 100, level: 8.7 }, { t: 500, level: 9.35 },
];

describe('períodos de retorno', () => {
  it('ubica el nivel entre dos frecuencias', () => {
    expect(placeLevel(BID, 8.68)).toEqual({ kind: 'between', tLow: 50, tHigh: 100, levelLow: 8.33, levelHigh: 8.7 });
    expect(placeLevel(BID, 5.14)).toMatchObject({ kind: 'between', tLow: 2, tHigh: 5 });
  });
  it('detecta debajo y encima de la tabla, sin importar el orden de entrada', () => {
    expect(placeLevel([...BID].reverse(), 3)).toEqual({ kind: 'below', t: 2 });
    expect(placeLevel(BID, 9.8)).toEqual({ kind: 'above', t: 500 });
    expect(placeLevel([], 5)).toBeNull();
    expect(placeLevel(BID, Number.NaN)).toBeNull();
  });
  it('dice la probabilidad en palabras simples', () => {
    expect(annualPercent(100)).toBe(1);
    expect(formatPercent(0.2)).toBe('0,2 %');
    expect(frequencyPhrase(100)).toBe('1 en 100 años (1 % de probabilidad cada año)');
    expect(frequencyPhrase(2)).toContain('50 %');
    expect(placementText(placeLevel(BID, 8.68))).toContain('entre 1 % y 2 %');
    expect(placementText(null)).toMatch(/Sin datos/);
  });
  it('etiqueta de estado por regla fija', () => {
    expect(statusFrom(placeLevel(BID, 3))?.key).toBe('habitual');
    expect(statusFrom(placeLevel(BID, 5.5))?.key).toBe('frecuente');
    expect(statusFrom(placeLevel(BID, 7.5))?.key).toBe('rara');
    expect(statusFrom(placeLevel(BID, 8.68))?.key).toBe('extraordinaria');
    expect(statusFrom(placeLevel(BID, 9.9))?.key).toBe('extraordinaria');
    expect(statusFrom(null)).toBeNull();
  });
  it('eje y posiciones', () => {
    const { min, max } = axisDomain([5.14, 9.35, 8.68]);
    expect(min).toBe(4.75);
    expect(max).toBe(9.5);
    expect(axisPercent(7.125, 4.75, 9.5)).toBe(50);
    expect(axisPercent(20, 4.75, 9.5)).toBe(100);
    expect(axisPercent(1, 4.75, 9.5)).toBe(0);
  });
});

const obs = (rows: [string, number][]) => ({ observations: rows.map(([date, value]) => ({ date, value, quality: 'raw' as const, source_dataset: 'x', raw_value: String(value), first_seen_at: '2026-01-01T00:00:00Z' })) });
const station = (id: string, name: string, value: number | null, date = '2026-12-22'): Station =>
  ({ id, name, river: 'Paraguay', source_id: 'dmh', source_station_code: id, location: null, latest: value === null ? null : { date, value }, freshness: { status: 'fresh', last_success_at: null, last_attempt_at: null } }) as unknown as Station;

describe('el río en otras ciudades', () => {
  it('cambio a 7 días solo con la lectura exacta de hace 7 días', () => {
    expect(shiftDate('2026-12-22', -7)).toBe('2026-12-15');
    const s = obs([['2026-12-15', 8.1], ['2026-12-21', 8.5], ['2026-12-22', 8.68]]);
    expect(change7d(s, { date: '2026-12-22', value: 8.68 })).toEqual({ delta: 0.58, from: '2026-12-15' });
    expect(change7d(obs([['2026-12-16', 8.1]]), { date: '2026-12-22', value: 8.68 })).toBeNull();
    expect(change7d(null, { date: '2026-12-22', value: 8.68 })).toBeNull();
  });
  it('tendencia con banda de 3 cm', () => {
    expect(trendOf(0.04)).toBe('up');
    expect(trendOf(-0.04)).toBe('down');
    expect(trendOf(0.03)).toBe('flat');
    expect(trendOf(-0.02)).toBe('flat');
  });
  it('ordena norte→sur, marca Brasil y salta lo que no existe', () => {
    expect(cityName('Puerto Ladario - Brasil')).toEqual({ name: 'Puerto Ladario', abroad: true });
    const stations = [station('a', 'Pilar', 8.65), station('b', 'Concepción', 9.5), station('c', 'Cáceres - Brasil', 2.6), station('d', 'Asunción', null), { ...station('e', 'Salto', 7), river: 'Paraná' } as Station];
    const rows = buildCityRows(stations, { b: obs([['2026-12-15', 9.4], ['2026-12-22', 9.5]]), a: obs([]) });
    expect(rows.map((r) => r.name)).toEqual(['Cáceres', 'Concepción', 'Asunción', 'Pilar']);
    expect(rows[0]?.abroad).toBe(true);
    expect(rows[1]).toMatchObject({ trend: 'up', change7d: { delta: 0.1 } });
    expect(rows[2]?.latest).toBeNull();
    expect(rows[3]?.change7d).toBeNull();
    expect(rows[3]?.trend).toBeNull();
  });
});

const rec = (metric: string, value: number, as_of: string, qualifier: 'exact' | 'approx' | 'at_least' = 'exact') => ({
  metric, value, qualifier, as_of, as_of_inferred: false, quote: 'q', url: 'https://example.org/x', published_date: as_of, outlet: 'o', notes: null, quote_verified: true,
});
const affected = { generated_at: '2026-12-23T00:00:00Z', compiled_on: '2026-12-23', verified_on: null, method: 'm', metrics: [], limitations: [], records: [rec('a', 41000, '2026-12-21', 'approx'), rec('a', 41919, '2026-12-21'), rec('a', 40769, '2026-12-20'), rec('b', 1000, '2026-12-07', 'at_least')] } as Affected;

describe('familias afectadas', () => {
  it('conserva el calificativo de la fuente', () => {
    expect(formatRecord({ value: 1000, qualifier: 'at_least' })).toBe('más de 1.000');
    expect(formatRecord({ value: 41000, qualifier: 'approx' })).toBe('unas 41.000');
    expect(formatRecord({ value: 4356, qualifier: 'exact' })).toBe('4.356');
  });
  it('la última cifra gana por fecha y, a igual fecha, la exacta', () => {
    expect(latestOf(affected, 'a')?.value).toBe(41919);
    expect(latestOf(affected, 'b')?.value).toBe(1000);
    expect(latestOf(affected, 'zzz')).toBeNull();
  });
  it('la línea de tiempo no duplica fechas', () => {
    expect(timelineOf(affected, 'a').map((r) => [r.as_of, r.value])).toEqual([['2026-12-20', 40769], ['2026-12-21', 41919]]);
  });
});

describe('comparar años', () => {
  const rows: Obs[] = [['1983-05-29', 8.83, 'p', 0.1], ['1983-02-29', 1, 'p', 0.1], ['2024-02-29', 3, 'd', null], ['2024-03-01', 4, 'd', null], ['2025-03-01', 2, 'p', 0.1]];
  it('alinea los días y descarta el 29 de febrero', () => {
    expect(dayIndex('2001-01-01')).toBe(0);
    expect(dayIndex('2001-12-31')).toBe(364);
    expect(dayIndex('2024-02-29')).toBeNull();
    expect(dayIndex('2024-03-01')).toBe(dayIndex('2025-03-01'));
    expect(dayLabels()).toHaveLength(365);
    expect(dayLabels()[0]).toBe('1 ene');
  });
  it('separa observado y reconstruido', () => {
    const [a, b] = buildYearSeries(rows, [1983, 2024]);
    expect(a?.reconstructed[dayIndex('1983-05-29') ?? 0]).toBe(8.83);
    expect(a?.observed.every((v) => v === null)).toBe(true);
    expect(b?.observed[dayIndex('2024-03-01') ?? 0]).toBe(4);
  });
  it('picos con su origen y años disponibles', () => {
    expect(availableYears(rows)).toEqual([1983, 2024, 2025]);
    const [p] = peaksOf(rows, [2024], '2026-12-22');
    expect(p).toMatchObject({ year: 2024, max: 4, date: '2024-03-01', quality: 'd', min: 3, partial: true });
  });
  it('máximo 5 años', () => {
    expect(toggleYear([1, 2, 3, 4, 5], 6)).toEqual([1, 2, 3, 4, 5]);
    expect(toggleYear([1, 2], 1)).toEqual([2]);
    expect(toggleYear([3], 1)).toEqual([1, 3]);
  });
});

describe('contratos de los artefactos publicados', () => {
  const read = (rel: string) => readFileSync(join(process.cwd(), '..', '..', 'data', 'published', 'v1', rel), 'utf8');
  it('return-periods cumple el contrato Zod', () => {
    const r = returnPeriodsSchema.safeParse(JSON.parse(read('return-periods/dmh-2000086218.json')));
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.bid.levels.find((l) => l.return_period_years === 100)?.level_m).toBe(8.7);
      expect(r.data.bid.source.page_printed).toBe(74);
    }
  });
  it('affected cumple el contrato Zod y rechaza campos extra', () => {
    const raw = JSON.parse(read('affected/latest.json')) as Record<string, unknown>;
    expect(affectedSchema.safeParse(raw).success).toBe(true);
    expect(affectedSchema.safeParse({ ...raw, extra: 1 }).success).toBe(false);
  });
});
