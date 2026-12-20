import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { buildChartModel, formatDate, safeHref } from '@/lib/series';
import { seriesSchema } from '@/lib/schemas';

const series = seriesSchema.parse(
  JSON.parse(readFileSync(path.join(__dirname, 'fixtures', 'series-test-0001.synthetic.json'), 'utf8')),
);

describe('buildChartModel', () => {
  it('eje diario continuo con null en los huecos (la línea no se une)', () => {
    const m = buildChartModel(series);
    expect(m.dates).toEqual(['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
    expect(m.values).toEqual([3.0, 3.1, null, 3.15, 3.21]);
    expect(m.missingDays).toBe(1);
    expect(m.gapRanges).toEqual([{ from: '2026-12-18', to: '2026-12-18' }]);
  });
  it('serie vacía', () => {
    expect(buildChartModel({ ...series, observations: [] }).dates).toEqual([]);
  });
});

describe('utilidades', () => {
  it('formatDate', () => expect(formatDate('2026-12-20')).toBe('20-12-2026'));
  it('safeHref solo http(s)', () => {
    expect(safeHref('https://example.org/a')).toBe('https://example.org/a');
    expect(safeHref('javascript:alert(1)')).toBeNull();
    expect(safeHref('no es url')).toBeNull();
  });
});
