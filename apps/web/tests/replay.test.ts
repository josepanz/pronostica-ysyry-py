import { describe, expect, it } from 'vitest';
import type { ReconstructedSeries, ReconstructedRow } from '../lib/contracts';
import { buildReplayModel, fmtSigned, replayScenarioHref } from '../lib/events/replay';

// SINTÉTICO (synthetic: true): no son datos reales.
const rows: ReconstructedRow[] = [
  ['1999-12-31', 1, 'p', 0.1],
  ['2000-01-01', 5, 'p', 0.1],
  ['2000-01-02', 7.5, 'p', 0.1],
  ['2000-01-03', 7.5, 'p', 0.1],
  ['2000-01-05', 6, 'p', 0.1],
  ['2000-01-06', 9, 'd', null],
];
const recon = {
  synthetic: true,
  station_id: 'x',
  observations: rows,
  method: { offset_old_m: -0.4, offsets_implied_by_annual_extremes: [{ year: 2000, offset_from_max_m: -0.2 }] },
} as unknown as ReconstructedSeries;

describe('replay de una crecida', () => {
  it('solo toma el año pedido, sin medidos, y no rellena huecos', () => {
    const m = buildReplayModel(recon, 2000, null)!;
    expect(m.points.map((p) => p.date)).toEqual(['2000-01-01', '2000-01-02', '2000-01-03', '2000-01-05']);
    expect(m.missingDays).toBe(366 - 4);
    expect(m.points[0]).toMatchObject({ low: 4.9, high: 5.1 });
  });
  it('máximo reconstruido con su meseta y la diferencia con el documentado', () => {
    const m = buildReplayModel(recon, 2000, { date: '2000-01-02', value: 7.7 })!;
    expect(m.reconstructedPeak).toMatchObject({ date: '2000-01-02', value: 7.5, plateauEnd: '2000-01-03' });
    expect(m.difference).toBeCloseTo(-0.2, 9);
    expect(m.documentedInsideBand).toBe(false); // 7,7 > 7,5 + 0,1
    expect(m.appliedOffset).toBe(-0.4);
    expect(m.impliedOffset).toBe(-0.2);
  });
  it('sin datos del año → null; sin fecha documentada en la serie → sin diferencia', () => {
    expect(buildReplayModel(recon, 1950, null)).toBeNull();
    const m = buildReplayModel(recon, 2000, { date: '2000-01-04', value: 8 })!;
    expect(m.difference).toBeNull();
    expect(m.reconstructedAtDocumented).toBeNull();
  });
  it('formatos y enlace', () => {
    expect(fmtSigned(-0.176)).toBe('−0,18 m');
    expect(replayScenarioHref('1983-04-01', '1983-07-30', '1983-05-29')).toBe('/escenarios/?fuente=combinada&fecha=1983-05-29&desde=1983-04-01&hasta=1983-07-30');
  });
});
