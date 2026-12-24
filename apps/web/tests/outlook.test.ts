import { describe, expect, it } from 'vitest';
import type { Outlook, OutlookRow, ScenarioGauge, ScenarioPreset } from '@/lib/contracts';
import { answerForPlace, riverForDate, riverForScenario, toneTitleFor } from '@/lib/citizen/simple';
import { estimateLevel } from '@/lib/scenarios/estimate';
import { lowConfidenceOn, lowConfidenceText, outlookEnd, outlookLevelOn, outlookSentence, usableOutlook } from '@/lib/outlook/shared';
import { estimateAny } from '@/lib/scenarios/combined';
import { headerSubtitle } from '@/lib/share/overlay';
import { parseScenarioQuery, serializeScenarioQuery } from '@/lib/scenarios/url';
import { outlookSchema } from '@/lib/schemas';
import { addDays } from '@/lib/scenarios/trend';

// Datos SINTÉTICOS de prueba (no son una perspectiva publicada).
const TODAY = '2026-12-20';
const rows: OutlookRow[] = Array.from({ length: 201 }, (_, h) => [addDays(TODAY, h), h, 8 - h * 0.02 - h * 0.01, 8 - h * 0.02, 8 - h * 0.02 + h * 0.015]);
const outlook: Outlook = {
  station_id: 'dmh-2000086218', generated_at: '2026-12-20T12:00:00Z', model_version: 'x', target_end: rows[200]?.[0], minimum_end: '2027-03-31', long_range_from_days: 110,
  disclaimer: 'Experimental, no oficial, solo de referencia, puede fallar.', limitations: ['l'], sources: ['s'], unit: 'm',
  training: { days_with_data: 10, days_dmh_observed: 5, period_start: '1910-01-02', period_end: TODAY, runs_to_date: 1 }, status: 'published',
  origin: { date: TODAY, level_m: 8 }, horizon_days: 200, columns: ['date', 'horizon_days', 'p10', 'p50', 'p90'], rows,
};
const gauge: ScenarioGauge = {
  station_id: 'x', zero_msnm: 54.04, zero_datum: 'local', dem_datum: 'EGM2008', datum_uncertainty_m: 1, dem_uncertainty_m: 2, vertical_uncertainty_m: 2.5,
  slope_cm_per_km: { min: 0, max: 3 }, port: { lat: -25.276, lon: -57.64 }, source_url: 'x', accessed_on: '2026-12-20', verification: {},
  distance_assumption: 'x',
} as ScenarioGauge;
const presets: ScenarioPreset[] = [];
const obs = Array.from({ length: 10 }, (_, k) => ({ date: addDays(TODAY, k - 9), value: 8 }));
const base = { today: TODAY, observations: obs, presets, trend: null };

describe('ayudante único de la perspectiva', () => {
  it('solo se usa si está publicada y vigente', () => {
    expect(usableOutlook(outlook, TODAY)).not.toBeNull();
    expect(usableOutlook({ ...outlook, status: 'withheld' }, TODAY)).toBeNull();
    expect(usableOutlook(outlook, '2027-01-20')).toBeNull(); // vencida
    expect(usableOutlook(null, TODAY)).toBeNull();
  });
  it('probable = mediana con banda; pesimista = p90; el alcance llega hasta donde llega lo publicado', () => {
    const o = usableOutlook(outlook, TODAY)!;
    const d = addDays(TODAY, 100);
    const p = outlookLevelOn(o, d)!;
    expect(p.level.central).toBeCloseTo(p.p50);
    expect(p.level.low).toBeLessThan(p.level.high);
    expect(outlookLevelOn(o, d, 'pesimista')!.level).toEqual({ central: p.p90, low: p.p90, high: p.p90 });
    expect(outlookEnd(o)).toBe(addDays(TODAY, 200));
    expect(outlookLevelOn(o, addDays(TODAY, 201))).toBeNull();
    expect(outlookLevelOn(o, addDays(TODAY, 150))!.longRange).toBe(true);
    expect(outlookSentence(d, p)).toMatch(/lo más probable.*peor caso razonable/);
  });
});

describe('/me-llega-el-agua con perspectiva', () => {
  const lvl = (date: string, mode: 'probable' | 'pesimista' = 'probable') => riverForDate({ ...base, date, outlook, outlookMode: mode });
  it('los primeros 14 días no cambian (la perspectiva no los toca)', () => {
    const a = riverForDate({ ...base, date: addDays(TODAY, 10) });
    const b = riverForDate({ ...base, date: addDays(TODAY, 10), outlook });
    expect(b).toEqual(a);
  });
  it('escenario pesimista a >14 días = p90 de la perspectiva; ritmo no tiene datos', () => {
    const d = addDays(TODAY, 40);
    const w = riverForScenario({ ...base, date: d, outlook }, 'pesimista');
    const o = usableOutlook(outlook, TODAY)!;
    expect(w.ok && w.level).toMatchObject({ central: outlookLevelOn(o, d, 'pesimista')!.level.central });
    expect(w.ok && w.scenario).toBe('pesimista');
    const r = riverForScenario({ ...base, date: d, outlook }, 'ritmo');
    expect(!r.ok && r.kind).toBe('horizon');
  });
  it('sin perspectiva, más allá de 14 días sigue sin estimación', () => {
    const r = riverForDate({ ...base, date: addDays(TODAY, 40) });
    expect(r.ok).toBe(false);
  });
  it('con perspectiva: nivel de la banda, rotulado como perspectiva muy incierta', () => {
    const r = lvl(addDays(TODAY, 70));
    expect(r.ok && r.source).toBe('perspectiva');
    if (!r.ok) return;
    expect(r.sentence).toMatch(/peor caso razonable/);
    expect(r.cautions.join(' ')).toMatch(/no oficial/i);
    expect(r.cautions.join(' ')).toMatch(/muy incierta/);
  });
  it('fuera de lo publicado: horizonte sin estimación, con la fecha hasta donde llega', () => {
    const r = lvl(addDays(TODAY, 230));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/llega hasta/);
  });
  it('la clasificación es conservadora: el verde exige 0,5 m extra sobre el borde alto', () => {
    const r = lvl(addDays(TODAY, 70));
    if (!r.ok) throw new Error('x');
    // terreno apenas por encima de band.high + 1 m: en ≤ 14 días sería verde, en perspectiva queda amarillo
    const water = gauge.zero_msnm + r.level.high + 2.5; // cota máxima del agua (incertidumbre vertical incluida, pendiente 0 en el puerto)
    const connect = water + 1.1;
    const near = answerForPlace(gauge, r, { status: 'ok', connectLevel: connect }, gauge.port.lat);
    const farther = answerForPlace(gauge, r, { status: 'ok', connectLevel: connect + 0.6 }, gauge.port.lat);
    expect(near.tone).toBe('near');
    expect(farther.tone).toBe('safe');
    expect(toneTitleFor('safe', true)).toMatch(/muy incierto/);
  });
  it('texto, color y mapa usan el mismo objeto de nivel (una sola fuente)', () => {
    const r = lvl(addDays(TODAY, 70), 'pesimista');
    const e = estimateLevel({ source: 'perspectiva', date: addDays(TODAY, 70), today: TODAY, windowDays: 7, manualLevel: null, presetId: null, observations: obs, presets, trend: null, outlook, outlookMode: 'pesimista' });
    const rl = r.ok ? { central: r.level.central, low: r.level.low, high: r.level.high } : null;
    expect(r.ok && e.ok && rl).toEqual(e.ok ? e.level : null);
  });
});

describe('/escenarios con perspectiva', () => {
  it('estimateLevel: fuente perspectiva con aviso experimental y límites', () => {
    const e = estimateLevel({ source: 'perspectiva', date: addDays(TODAY, 120), today: TODAY, windowDays: 7, manualLevel: null, presetId: null, observations: obs, presets, trend: null, outlook });
    expect(e.ok).toBe(true);
    if (e.ok) {
      expect(e.kind).toBe('outlook');
      expect(e.notes.join(' ')).toMatch(/Experimental, no oficial/);
      expect(e.notes.join(' ')).toMatch(/Horizonte largo/);
    }
    const out = estimateLevel({ source: 'perspectiva', date: addDays(TODAY, 300), today: TODAY, windowDays: 7, manualLevel: null, presetId: null, observations: obs, presets, trend: null, outlook });
    expect(out.ok).toBe(false);
    const none = estimateLevel({ source: 'perspectiva', date: addDays(TODAY, 30), today: TODAY, windowDays: 7, manualLevel: null, presetId: null, observations: obs, presets, trend: null, outlook: null });
    expect(none.ok).toBe(false);
  });
  it('la URL conserva fuente y caso pesimista', () => {
    const s = parseScenarioQuery('?fuente=perspectiva&fecha=2027-02-28&caso=pesimista');
    expect(s.source).toBe('perspectiva');
    expect(s.outlookMode).toBe('pesimista');
    expect(serializeScenarioQuery(s)).toBe('fuente=perspectiva&fecha=2027-02-28&caso=pesimista');
    expect(parseScenarioQuery('?fuente=perspectiva').outlookMode).toBe('probable');
  });
});

describe('contrato (espejo Zod)', () => {
  it('acepta la perspectiva y rechaza campos de más', () => {
    expect(outlookSchema.safeParse(outlook).success).toBe(true);
    expect(outlookSchema.safeParse({ ...outlook, extra: 1 }).success).toBe(false);
  });
});

describe('tramos «menos confiables»', () => {
  const low: Outlook = { ...outlook, low_confidence_ranges: [{ from: addDays(TODAY, 61), to: addDays(TODAY, 89), coverage: 0.645, low_confidence: true }] };
  const inside = addDays(TODAY, 75);

  it('el contrato lo acepta y el texto redondea hacia abajo', () => {
    expect(outlookSchema.safeParse(low).success).toBe(true);
    expect(lowConfidenceText(0.645)).toBe('Menos confiable: en las pruebas con años pasados, el rango acertó 6 de cada 10 veces (debería ser 8).');
    expect(lowConfidenceText(0.697)).toContain('6 de cada 10');
  });
  it('solo las fechas del tramo llevan el aviso', () => {
    expect(lowConfidenceOn(low, inside)).toContain('6 de cada 10');
    expect(lowConfidenceOn(low, addDays(TODAY, 60))).toBeNull();
    expect(lowConfidenceOn(low, addDays(TODAY, 90))).toBeNull();
    expect(lowConfidenceOn(outlook, inside)).toBeNull();
  });
  it('llega a la respuesta ciudadana, a /escenarios y a la cabecera exportada', () => {
    const r = riverForDate({ ...base, date: inside, outlook: low });
    expect(r.ok && r.lowConfidence).toContain('6 de cada 10');
    const e = estimateAny({ source: 'combinada', date: inside, today: TODAY, windowDays: 7, manualLevel: null, presetId: null, observations: obs, presets, trend: null, outlook: low });
    expect(e.ok && e.lowConfidence).toContain('6 de cada 10');
    const header = headerSubtitle({ date: inside, levelText: 'río 6 m', tag: 'perspectiva', lowConfidence: e.ok ? e.lowConfidence : null });
    expect(header).toContain('Menos confiable');
    const outside = riverForDate({ ...base, date: addDays(TODAY, 40), outlook: low });
    expect(outside.ok && outside.lowConfidence).toBeFalsy();
  });
});
