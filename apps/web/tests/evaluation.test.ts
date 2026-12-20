import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { evaluationSchema } from '@/lib/schemas';
import { bestByHorizon, buildMaeChartModel, find, formatNum, formatPct, select } from '@/lib/evaluation';

const fixture = JSON.parse(readFileSync(path.join(__dirname, 'fixtures', 'evaluation.synthetic.json'), 'utf8'));
const ev = evaluationSchema.parse(fixture);

describe('evaluationSchema (strict)', () => {
  it('acepta la fixture sintética', () => expect(ev.station_id).toBe('test-0001'));
  it('rechaza claves extra en la raíz', () => {
    expect(evaluationSchema.safeParse({ ...fixture, extra: 1 }).success).toBe(false);
  });
  it('rechaza claves extra en una métrica', () => {
    const bad = { ...fixture, metrics: [{ ...fixture.metrics[0], mape: 3 }] };
    expect(evaluationSchema.safeParse(bad).success).toBe(false);
  });
  it('rechaza sha256 inválido y cobertura fuera de [0,1]', () => {
    expect(evaluationSchema.safeParse({ ...fixture, data_sha256: 'abc' }).success).toBe(false);
    const bad = { ...fixture, metrics: [{ ...fixture.metrics[0], coverage_p10_p90: 1.5 }] };
    expect(evaluationSchema.safeParse(bad).success).toBe(false);
  });
  it('acepta mase y cobertura null', () => {
    const ok = { ...fixture, metrics: [{ ...fixture.metrics[0], mase: null, coverage_p10_p90: null }] };
    expect(evaluationSchema.safeParse(ok).success).toBe(true);
  });
});

describe('helpers de evaluación', () => {
  it('select filtra período y subconjunto', () => {
    const m = select(ev, 'test', 'crecida');
    expect(m.length).toBe(4);
    expect(m.every((x) => x.period === 'test' && x.subset === 'crecida')).toBe(true);
  });
  it('bestByHorizon ignora la persistencia', () => {
    const best = bestByHorizon(select(ev, 'test', 'all'), [1, 2]);
    expect(best.get(1)?.model).toBe('ar');
    expect(best.get(2)?.mae).toBeCloseTo(0.12);
  });
  it('buildMaeChartModel: una serie por modelo, null si falta', () => {
    const m = buildMaeChartModel(ev, 'test', 'all');
    expect(m.horizons).toEqual([1, 2]);
    expect(m.series.map((s) => s.model)).toEqual(['persistence', 'ar']);
    expect(m.series[0]?.values).toEqual([0.1, 0.2]);
    const partial = { ...ev, metrics: ev.metrics.filter((x) => !(x.model === 'ar' && x.horizon === 2)) };
    expect(buildMaeChartModel(partial, 'test', 'all').series[1]?.values).toEqual([0.06, null]);
  });
  it('find y formato', () => {
    expect(find(select(ev, 'test', 'all'), 'ar', 1)?.mase).toBe(0.6);
    expect(formatNum(0.0231)).toBe('0,023');
    expect(formatNum(null)).toBe('n/d');
    expect(formatPct(0.78)).toBe('78 %');
  });
});

describe('evaluaciones publicadas', () => {
  const dir = path.resolve(__dirname, '../../../data/published/v1/evaluation');
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
  it.skipIf(files.length === 0)('todas cumplen el contrato estricto', () => {
    for (const f of files) {
      const r = evaluationSchema.safeParse(JSON.parse(readFileSync(path.join(dir, f), 'utf8')));
      expect(r.success, f).toBe(true);
    }
  });
});
