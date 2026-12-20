import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createDataLoader } from '@/lib/data/load';
import { rainSeriesSchema } from '@/lib/schemas';
import { alignRainLevel } from '@/lib/rain';
import type { RainSeries, Series } from '@/lib/contracts';

const read = async (rel: string) =>
  rel === 'rain/test-area.json' ? readFile(path.join(__dirname, 'fixtures', 'rain.synthetic.json'), 'utf8') : null;

describe('contrato rain-series', () => {
  it('la fixture sintética cumple el contrato', async () => {
    const r = await createDataLoader(read).rain('test-area');
    expect(r.status).toBe('ok');
  });
  it('rechaza campos extra, unidad errónea y lluvia negativa', async () => {
    const base = JSON.parse(await readFile(path.join(__dirname, 'fixtures', 'rain.synthetic.json'), 'utf8')) as RainSeries;
    expect(rainSeriesSchema.safeParse({ ...base, extra: 1 }).success).toBe(false);
    expect(rainSeriesSchema.safeParse({ ...base, unit: 'm' }).success).toBe(false);
    expect(
      rainSeriesSchema.safeParse({ ...base, observations: [{ date: '2026-01-01', value: -1, cells_used: 3 }] }).success,
    ).toBe(false);
  });
  it('área inexistente → missing', async () => {
    expect(await createDataLoader(read).rain('nada')).toEqual({ status: 'missing' });
  });
});

describe('alignRainLevel', () => {
  const rain = JSON.parse('{"observations":[{"date":"2026-01-01","value":1,"cells_used":5},{"date":"2026-01-02","value":2,"cells_used":5},{"date":"2026-01-04","value":4,"cells_used":5}]}') as RainSeries;
  const level = {
    observations: [
      { date: '2026-01-02', value: 3.5 },
      { date: '2026-01-03', value: 3.6 },
      { date: '2026-01-04', value: 3.7 },
      { date: '2026-01-09', value: 9 },
    ],
  } as unknown as Series;
  it('alinea por fecha en el tramo común y deja null donde falta, sin interpolar', () => {
    expect(alignRainLevel(level, rain)).toEqual([
      { date: '2026-01-02', levelM: 3.5, rainMm: 2 },
      { date: '2026-01-03', levelM: 3.6, rainMm: null },
      { date: '2026-01-04', levelM: 3.7, rainMm: 4 },
    ]);
  });
  it('sin fechas comunes → vacío', () => {
    expect(alignRainLevel({ observations: [{ date: '2025-01-01', value: 1 }] } as unknown as Series, rain)).toEqual([]);
  });
});
