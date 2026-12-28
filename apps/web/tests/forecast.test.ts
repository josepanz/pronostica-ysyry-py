import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { modelLabel } from '@/lib/evaluation';
import { forecastSchema, seriesSchema } from '@/lib/schemas';
import {
  FORECAST_NOTICE,
  anyUncalibrated,
  buildForecastChartModel,
  skillRows,
  summarizeVerification,
  usesByHorizon,
  usesSentence,
  verifiedRows,
} from '@/lib/forecast';

const load = (f: string) => JSON.parse(readFileSync(path.join(__dirname, 'fixtures', f), 'utf8'));
const fixture = load('forecast.synthetic.json');
const fc = forecastSchema.parse(fixture);
const series = seriesSchema.parse(load('series-test-0001.synthetic.json'));

describe('forecastSchema (strict)', () => {
  it('acepta la fixture sintética', () => expect(fc.status).toBe('published'));
  it('rechaza claves extra en la raíz, en un valor y en guards', () => {
    expect(forecastSchema.safeParse({ ...fixture, extra: 1 }).success).toBe(false);
    expect(forecastSchema.safeParse({ ...fixture, values: [{ ...fixture.values[0], p95: 1 }] }).success).toBe(false);
    const g = { ...fixture.guards, nuevo: true };
    expect(forecastSchema.safeParse({ ...fixture, guards: g }).success).toBe(false);
  });
  it('rechaza status inválido y cobertura fuera de [0,1]', () => {
    expect(forecastSchema.safeParse({ ...fixture, status: 'maybe' }).success).toBe(false);
    const bad = structuredClone(fixture);
    bad.skill_summary.coverage_test[0].coverage = 1.2;
    expect(forecastSchema.safeParse(bad).success).toBe(false);
  });
  it('acepta un pronóstico retenido sin valores', () => {
    const w = { ...fixture, status: 'withheld', model_id: null, values: [], withheld_reasons: ['Nivel actual fuera del rango de entrenamiento (máx. entrenado 5,35 m).'] };
    const r = forecastSchema.safeParse(w);
    expect(r.success).toBe(true);
  });
  it('verification es opcional y estricta', () => {
    const v = { checked_at: '2026-12-24T00:00:00Z', complete: false, items: [{ valid_date: '2026-12-21', lead_days: 1, observed: 3.3, error: 0, inside_interval: true }] };
    expect(forecastSchema.safeParse({ ...fixture, verification: v }).success).toBe(true);
    expect(forecastSchema.safeParse({ ...fixture, verification: { ...v, extra: 1 } }).success).toBe(false);
  });
});

describe('helpers de pronóstico', () => {
  it('aviso fijo', () => {
    expect(FORECAST_NOTICE).toBe(
      'Pronóstico experimental de nivel en la escala hidrométrica de la estación. No es una alerta oficial ni indica profundidad de agua en ningún barrio.',
    );
  });
  it('buildForecastChartModel: eje continuo, observado hasta el origen, p50 arranca en el último observado', () => {
    const m = buildForecastChartModel(series, fc, 5);
    expect(m.dates).toEqual(['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22']);
    expect(m.observed).toEqual([3.0, 3.1, null, 3.15, 3.21, null, null]);
    expect(m.p50).toEqual([null, null, null, null, 3.21, 3.3, 3.4]);
    expect(m.bandLow.slice(5)).toEqual([3.2, 3.25]);
    expect(m.bandWidth[5]).toBeCloseTo(0.2);
    expect(m.bandWidth[4]).toBeNull();
  });
  it('skillRows marca publicado, no calibrado y horizonte retenido con su motivo', () => {
    const r = skillRows(fc);
    expect(r.map((x) => [x.lead, x.published, x.calibrated])).toEqual([
      [1, true, true],
      [2, true, false],
      [3, false, null],
    ]);
    expect(r[2]?.note).toContain('MASE');
    expect(anyUncalibrated(fc)).toBe(true);
  });
  it('verificación: filas y resumen', () => {
    const v = {
      checked_at: '2026-12-24T00:00:00Z',
      complete: true,
      items: [
        { valid_date: '2026-12-21', lead_days: 1, observed: 3.3, error: 0.1, inside_interval: true },
        { valid_date: '2026-12-22', lead_days: 2, observed: 3.7, error: -0.3, inside_interval: false },
      ],
    };
    const rows = verifiedRows([{ ...fc, verification: v }]);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.p50).toBeCloseTo(3.4);
    const s = summarizeVerification(rows);
    expect(s.n).toBe(2);
    expect(s.mae).toBeCloseTo(0.2);
    expect(s.coverage).toBe(0.5);
    expect(summarizeVerification([])).toEqual({ n: 0, mae: null, coverage: null });
  });
});

describe('pronósticos publicados', () => {
  const root = path.resolve(__dirname, '../../../data/published/v1/forecasts');
  const files = existsSync(root)
    ? readdirSync(root).flatMap((d) => readdirSync(path.join(root, d)).map((f) => path.join(root, d, f)))
    : [];
  it.skipIf(files.length === 0)('todos cumplen el contrato estricto', () => {
    for (const f of files) {
      const r = forecastSchema.safeParse(JSON.parse(readFileSync(f, 'utf8')));
      expect(r.success, f).toBe(true);
    }
  });
});

describe('qué usó cada pronóstico (S34)', () => {
  const inputs = [{ id: 'dmh-2000086134', name: 'Concepción', days_before: [0, 3] }];
  const v = { ...fixture.values[0], lead_days: 1, inputs, mae_test_m: 0.02 };

  it('acepta los campos nuevos y los anteriores sin ellos', () => {
    expect(forecastSchema.safeParse({ ...fixture, values: [v] }).success).toBe(true);
  });
  it('frase en lenguaje simple', () => {
    expect(usesSentence(v)).toBe(
      'Usa: nivel de hoy y de los días anteriores de esta estación + Concepción (de hoy y de hace 3 días).',
    );
    expect(usesSentence({ ...v, inputs: [] })).toBe('Usa: nivel de hoy y de los días anteriores de esta estación.');
  });
  it('agrupa plazos consecutivos con las mismas fuentes', () => {
    const values = [v, { ...v, lead_days: 2 }, { ...v, lead_days: 3, inputs: [] }];
    expect(usesByHorizon({ ...fc, values }).map((u) => [u.from, u.to])).toEqual([[1, 2], [3, 3]]);
  });
  it('nombra los modelos con vecinas', () => {
    expect(modelLabel('ridge_diff+parana')).toBe('Ridge en diferencias, con Brasil y el río Paraná');
  });
});
