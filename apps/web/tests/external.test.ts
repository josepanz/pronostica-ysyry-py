import { describe, expect, it } from 'vitest';
import { createDataLoader } from '@/lib/data/load';
import { variableRows } from '@/lib/external/rows';

const summary = {
  generated_at: '2026-12-28T12:00:00Z',
  notice: 'synthetic',
  sources: [
    {
      id: 'era5-land',
      title: 'ERA5-Land',
      kind: 'modelado',
      status: 'ok',
      data_until: '2026-11',
      updated_at: '2026-12-28T12:00:00Z',
      latest: { month: '2026-11' },
      note: null,
      verdict: { status: 'no_mejora', text: 'No mejora el pronóstico (synthetic).' },
    },
  ],
};

describe('variables externas (S35)', () => {
  it('valida el resumen publicado y trata su ausencia como vacío', async () => {
    const ok = await createDataLoader(async () => JSON.stringify(summary)).externalSummary();
    expect(ok.status).toBe('ok');
    expect((await createDataLoader(async () => null).externalSummary()).status).toBe('missing');
    const bad = await createDataLoader(async () => '{"sources":[]}').externalSummary();
    expect(bad.status).toBe('invalid');
  });

  it('usa el veredicto publicado y no inventa cuando falta el dato', async () => {
    const loaded = await createDataLoader(async () => JSON.stringify(summary)).externalSummary();
    const rows = variableRows(loaded.status === 'ok' ? loaded.data : null, {
      modelByHorizon: [{ horizon_days: 7, model: 'ridge_glofas' }],
      glofasPearson: 0.44,
    });
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(by['era5-land']?.verdict).toBe('No mejora el pronóstico (synthetic).');
    expect(by['era5-land']?.dataUntil).toBe('2026-11');
    expect(by.swot?.verdict).toBe('Todavía sin datos publicados.');
    expect(by.glofas?.verdict).toContain('a 7 días');
    expect(by.glofas?.verdict).toContain('0,44');
    expect(by.upstream?.verdict).toContain('no es el método elegido');
    expect(rows).toHaveLength(10);
  });
});
