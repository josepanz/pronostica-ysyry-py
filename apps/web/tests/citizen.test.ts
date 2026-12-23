import { describe, expect, it } from 'vitest';
import type { ScenarioGauge, ScenarioPreset, TrendBandRow, TrendError } from '@/lib/contracts';
import { waterBand } from '@/lib/scenarios/model';
import { addDays } from '@/lib/scenarios/trend';
import { MAX_PLACES, STORAGE_KEY, addPlace, loadPlaces, removePlace, savePlaces, type KeyValueStore } from '@/lib/citizen/places';
import {
  SAFETY_MARGIN_M,
  answerForPlace,
  centralVerdict,
  classifyPlain,
  depthText,
  dayMonth,
  everydayEquivalent,
  gapSentence,
  nearestReference,
  riverForDate,
  riverForScenario,
  riverSentence,
  riverSourceTag,
  worstCaseRiver,
  worstVerdict,
} from '@/lib/citizen/simple';
import { parseCitizenQuery, serializeCitizenQuery } from '@/lib/citizen/url';

// Datos sintéticos de prueba (no son datos publicados ni lugares reales).
const gauge: ScenarioGauge = {
  station_id: 'x', zero_msnm: 54.04, zero_datum: 'local', dem_datum: 'EGM2008', datum_uncertainty_m: 1, dem_uncertainty_m: 2,
  vertical_uncertainty_m: 2.5, slope_cm_per_km: { min: 0, max: 3 }, port: { lat: -25.276, lon: -57.64 },
  source_url: 'x', accessed_on: '2026-12-20', verification: {}, distance_assumption: 'x',
};
const presets: ScenarioPreset[] = [
  { id: 'dmh', label: 'Proyección DMH', level_m: 8.75, range_m: [8.39, 9.12], kind: 'projection', target_date: '2026-12-24', issued_on: '2026-12-17', source: 's', source_url: 'u', accessed_on: '2026-12-20' },
  { id: 'pico-1983', label: 'Pico de 1983 (29-05-1983)', level_m: 9.01, kind: 'observed_peak', source: 's', source_url: 'u', accessed_on: 'x' },
  { id: 'max-1992', label: 'Máximo anual 1992', level_m: 8.55, kind: 'observed_peak', source: 's', source_url: 'u', accessed_on: 'x' },
  { id: 'max-2015', label: 'Máximo anual 2015', level_m: 7.88, kind: 'observed_peak', source: 's', source_url: 'u', accessed_on: 'x' },
  { id: 'max-2019', label: 'Máximo anual 2019', level_m: 7.58, kind: 'observed_peak', source: 's', source_url: 'u', accessed_on: 'x' },
];
const rows = (w: number): TrendBandRow[] => Array.from({ length: 14 }, (_, k) => ({ h: k + 1, n: 100, p10: -0.05 * (k + 1) * w, p50: 0, p90: 0.05 * (k + 1) * w }));
const trend: TrendError = {
  station_id: 'x', method: 'm', training: { from: '2021-01-01', to: '2025-12-31', observations: 1826, max_level_m: 5.35 },
  horizons: [], windows: { '3': rows(1), '7': rows(1) }, damped: { window: 7, phi: 0.8, select_horizon: 7, phis_tested: [0.5, 0.7, 0.8, 0.9, 1], mae_by_phi: {}, bands: rows(0.8) }, warnings: [], generated_at: 'x',
} as unknown as TrendError;
const TODAY = '2026-12-20';
// Subida de 0,2 m por día hasta hoy (8,0 m).
const obs = Array.from({ length: 10 }, (_, k) => ({ date: addDays(TODAY, k - 9), value: Math.round((6.2 + 0.2 * k) * 100) / 100 }));
const base = { today: TODAY, observations: obs, presets, trend };

describe('proyección ciudadana por tramos', () => {
  const noDmh = presets.filter((p) => p.kind !== 'projection');
  const lvl = (d: string, o: Partial<typeof base> = {}) => {
    const r = riverForDate({ ...base, ...o, date: d });
    if (!r.ok) throw new Error(r.reason);
    return r;
  };
  it('tramo 1 — hoy: el nivel observado, sin banda', () => {
    const r = lvl(TODAY);
    expect(r.source).toBe('observado');
    expect(r.level).toMatchObject({ central: 8, low: 8, high: 8 });
  });
  it('tramo 2 — hasta la fecha DMH: interpolación lineal observado → DMH, rotulada como DMH', () => {
    const r = lvl('2026-12-22'); // mitad del camino entre 8,00 y 8,75
    expect(r.source).toBe('dmh');
    expect(r.level.central).toBeCloseTo(8.375, 6);
    expect(r.sourceText).toContain('pronóstico oficial de la DMH');
    expect(lvl('2026-12-21').level.central).toBeCloseTo(8.1875, 6);
  });
  it('tramo 2 — la banda nace en 0, crece con los días y no supera el rango de la DMH', () => {
    const w = (d: string) => { const r = lvl(d); return r.level.high - r.level.low; };
    expect(w('2026-12-21')).toBeLessThan(w('2026-12-23'));
    expect(lvl('2026-12-22').level.low).toBeCloseTo(8.375 - 0.1, 6); // p10 de h=2
    // rango de la DMH más angosto que el backtest → manda la DMH
    const estrecho = presets.map((p) => (p.kind === 'projection' ? { ...p, range_m: [8.7, 8.8] as [number, number] } : p));
    const r = lvl('2026-12-22', { presets: estrecho });
    expect(r.level.low).toBeCloseTo(8.375 - 0.05, 6);
    expect(r.level.high).toBeCloseTo(8.375 + 0.05, 6);
  });
  it('el día del pronóstico oficial: valor y rango de la DMH', () => {
    const r = lvl('2026-12-24');
    expect(r.level).toMatchObject({ central: 8.75, low: 8.39, high: 9.12 });
    expect(r.sourceText).toContain('17 de diciembre');
  });
  it('tramo 3 — después de la DMH: se mantiene el último valor y la banda se ensancha con h desde esa fecha', () => {
    const a = lvl('2026-12-25');
    const b = lvl('2027-01-03'); // h = 10
    expect(a.source).toBe('dmh-sostenido');
    expect(a.level.central).toBe(8.75);
    expect(b.level.central).toBe(8.75);
    expect(a.level.low).toBeCloseTo(8.39 - 0.05, 6);
    expect(b.level.high).toBeCloseTo(9.12 + 0.5, 6);
    expect(b.level.high - b.level.low).toBeGreaterThan(a.level.high - a.level.low);
    expect(a.assumption).toContain('Después del 24 de diciembre no hay pronóstico oficial');
    expect(a.assumption).toContain('se mantiene cerca de ese nivel');
  });
  it('tramo 4 — sin DMH vigente: tendencia de 7 días amortiguada (φ del backtest)', () => {
    const r = lvl('2026-12-27', { presets: noDmh });
    expect(r.source).toBe('amortiguada');
    const sum = [1, 2, 3, 4, 5, 6, 7].reduce((a, k) => a + 0.8 ** k, 0);
    expect(r.level.central).toBeCloseTo(8 + 0.2 * sum, 6);
    expect(r.level.low).toBeCloseTo(r.level.central - 0.28, 6);
    expect(r.assumption).toContain('se va frenando');
    // mucho menos que la recta (9,4)
    expect(r.level.central).toBeLessThan(8.7);
  });
  it('DMH vencida cuenta como ausente', () => {
    const vencida = presets.map((p) => (p.kind === 'projection' ? { ...p, target_date: '2026-12-19' } : p));
    expect(lvl('2026-12-25', { presets: vencida }).source).toBe('amortiguada');
  });
  it('sin bloque amortiguado en el contrato: cae a la recta y avisa', () => {
    const viejo = { ...trend, damped: undefined } as TrendError;
    const r = lvl('2026-12-27', { presets: noDmh, trend: viejo });
    expect(r.source).toBe('lineal');
    expect(r.cautions.join(' ')).toContain('amortiguada');
  });
  it('fuera de horizonte (más de 14 días): sin estimación y lo dice', () => {
    const r = riverForDate({ ...base, date: '2027-01-05' });
    expect(!r.ok && r.kind).toBe('horizon');
    if (!r.ok) expect(r.reason).toContain('Más allá de 2 semanas');
    expect(riverForDate({ ...base, date: '2027-01-03' }).ok).toBe(true);
    expect(riverForDate({ ...base, date: '2027-01-04' }).ok).toBe(false);
  });
  it('sin datos de tendencia ni DMH: datos insuficientes', () => {
    const r = riverForDate({ ...base, presets: noDmh, trend: null, date: '2026-12-27' });
    expect(!r.ok && r.kind).toBe('insufficient');
  });
  it('peor caso: recta de 7 días con advertencia de 1983, y la principal nunca lo usa', () => {
    const w = worstCaseRiver({ ...base, date: '2027-01-03' }); // 8,0 + 0,2·14 = 10,8
    expect(w.ok && w.source).toBe('lineal');
    if (w.ok) {
      expect(w.level.central).toBeCloseTo(10.8, 6);
      expect(w.cautions.join(' ')).toContain('poco probable pero posible');
    }
    const main = lvl('2027-01-03');
    expect(main.source).not.toBe('lineal');
    expect(main.level.high).toBeLessThan(10);
    expect(worstCaseRiver({ ...base, date: '2027-02-01' }).ok).toBe(false);
  });
  it('en cualquier tramo la vista nunca supera 1983 con los datos de hoy', () => {
    for (let k = 0; k <= 14; k++) {
      const r = lvl(addDays(TODAY, k));
      expect(r.level.central).toBeLessThan(9.01);
    }
  });
});

describe('clasificación en lenguaje simple (regla 🟢🟡🔴 de S20)', () => {
  const band = waterBand(gauge, { central: 8.26, low: 8.26, high: 8.26 }, gauge.port.lat); // central 62,3 | peor caso 64,8
  it('rojo: el agua del nivel más probable llega (conexión ≤ cota central)', () => {
    expect(classifyPlain(62.3, band)).toBe('likely');
    expect(classifyPlain(59.8, band)).toBe('likely');
  });
  it('amarillo: no llega con lo más probable pero sí en el peor caso razonable', () => {
    expect(classifyPlain(62.31, band)).toBe('near');
    expect(classifyPlain(64.8, band)).toBe('near');
  });
  it('amarillo también dentro del margen de seguridad sobre el peor caso', () => {
    expect(classifyPlain(64.8 + SAFETY_MARGIN_M, band)).toBe('near');
  });
  it('verde: más allá del peor caso razonable + margen de seguridad', () => {
    expect(classifyPlain(64.8 + SAFETY_MARGIN_M + 0.01, band)).toBe('safe');
  });
  const river = riverForDate({ ...base, date: TODAY });
  it('respuesta completa con margen, sí/no y alturas', () => {
    const a = answerForPlace(gauge, river, { status: 'ok', connectLevel: 70 }, gauge.port.lat);
    expect(a.tone).toBe('safe');
    if (a.tone !== 'unknown') {
      expect(a.marginCentral).toBeCloseTo(70 - 62.04, 6);
      expect(a.reachesCentral).toBe(false);
      expect(a.reachesWorst).toBe(false);
      expect(a.depthCentralM).toBeNull();
    }
  });
  it('si llega: altura del agua sobre el relieve del DSM (no sobre la conexión)', () => {
    const a = answerForPlace(gauge, river, { status: 'ok', connectLevel: 61, elevation: 60.5 }, gauge.port.lat); // agua central 62,04
    expect(a.tone).toBe('likely');
    if (a.tone !== 'unknown') {
      expect(a.reachesCentral && a.reachesWorst).toBe(true);
      expect(a.depthCentralM).toBeCloseTo(62.04 - 60.5, 6);
      expect(a.depthWorstM).toBeCloseTo(64.54 - 60.5, 6);
    }
  });
  it('frases: sí/no para lo más probable y, aparte, el peor caso', () => {
    const yes = answerForPlace(gauge, river, { status: 'ok', connectLevel: 61.8, elevation: 61.6 }, gauge.port.lat);
    expect(centralVerdict(yes, false)).toBe('Con lo más probable, el agua SÍ llega a este lugar, unos 40 cm');
    const mid = answerForPlace(gauge, river, { status: 'ok', connectLevel: 63, elevation: 62.5 }, gauge.port.lat);
    expect(mid.tone).toBe('near');
    expect(centralVerdict(mid, false)).toBe('Con lo más probable, el agua NO llega a este lugar');
    expect(worstVerdict(mid)).toBe('En el peor caso razonable: SÍ llega, unos 2,0 m.');
    const no = answerForPlace(gauge, river, { status: 'ok', connectLevel: 70 }, gauge.port.lat);
    expect(worstVerdict(no)).toBe('En el peor caso razonable tampoco llega.');
    expect(centralVerdict(no, true)).toMatch(/Según la perspectiva \(muy incierta\), con lo más probable, el agua NO llega/);
  });
  it('depthText redondea a propósito (el DSM incluye edificios y árboles)', () => {
    expect(depthText(0.02)).toBe('menos de 10 cm');
    expect(depthText(0.43)).toBe('unos 40 cm');
    expect(depthText(1.26)).toBe('unos 1,3 m');
  });
  it('fuera del DEM / sin dato / sin río → blanco con motivo', () => {
    expect(answerForPlace(gauge, river, { status: 'outside' }, -25.3)).toMatchObject({ tone: 'unknown', why: 'outside' });
    expect(answerForPlace(gauge, river, { status: 'nodata' }, -25.3)).toMatchObject({ tone: 'unknown', why: 'nodata' });
    const far = riverForDate({ ...base, date: '2027-02-01' });
    expect(answerForPlace(gauge, far, { status: 'ok', connectLevel: 60 }, -25.3)).toMatchObject({ tone: 'unknown', why: 'river' });
  });
});

describe('referencia histórica más cercana', () => {
  it('elige la más cercana', () => {
    expect(nearestReference(8.5, presets).ref?.year).toBe(1992);
    expect(nearestReference(7.9, presets).ref?.year).toBe(2015);
    expect(nearestReference(7.5, presets).ref?.year).toBe(2019);
    expect(nearestReference(9.0, presets).sentence).toContain('la gran crecida de 1983 (9,01 m)');
  });
  it('si está lejos de todas, lo dice en vez de forzar una comparación', () => {
    const lo = nearestReference(5, presets);
    expect(lo.kind).toBe('below');
    expect(lo.sentence).toContain('más bajo');
    const hi = nearestReference(11, presets);
    expect(hi.kind).toBe('above');
    expect(hi.sentence).toContain('más alto');
  });
});

describe('equivalencias y frases', () => {
  it('equivalencias cotidianas (redondeo a 0,5 m)', () => {
    expect(everydayEquivalent(0.1)).toContain('escalón');
    expect(everydayEquivalent(0.6)).toBe('como la altura de una silla');
    expect(everydayEquivalent(1.2)).toContain('cintura');
    expect(everydayEquivalent(2)).toBe('como la altura de una persona');
    expect(everydayEquivalent(3)).toBe('como un piso de una casa');
    expect(everydayEquivalent(6)).toBe('como 2 pisos de una casa');
    expect(everydayEquivalent(-2)).toBe('como la altura de una persona');
  });
  it('faltante positivo: redondea a 0,5 y dice «aproximadamente»', () => {
    const s = gapSentence(2.2);
    expect(s).toContain('aproximadamente 2 metros');
    expect(s).toContain('le faltarían');
    expect(gapSentence(1.3)).toContain('1,5 metros');
    expect(gapSentence(1)).toContain('1 metro ');
  });
  it('negativo: el agua podría superar ese punto', () => {
    const s = gapSentence(-1.4);
    expect(s).toContain('podría superar');
    expect(s).toContain('1,5 metros');
  });
  it('casi igual', () => expect(gapSentence(0.1)).toContain('mismo nivel'));
  it('frase del río con rango y nivel de hoy', () => {
    const s = riverSentence('2026-12-24', { central: 8.75, low: 8.39, high: 9.12 }, { date: TODAY, value: 8.26 }, TODAY);
    expect(s).toBe('Para el 24 de diciembre, el río en Asunción podría estar entre 8,39 y 9,12 metros (hoy está en 8,26 m).');
    expect(dayMonth('2027-01-03')).toBe('3 de enero');
  });
  it('la vista principal no usa «cota»', () => {
    const texts = [gapSentence(2), gapSentence(-2), riverSentence('2026-12-24', { central: 8, low: 7, high: 9 }, null, TODAY), nearestReference(8, presets).sentence];
    for (const t of texts) expect(t.toLowerCase()).not.toContain('cota');
  });
});

describe('lugares guardados (localStorage)', () => {
  const mem = (): KeyValueStore & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
  };
  it('guarda y recarga', () => {
    const s = mem();
    const r = addPlace([], '  Mi   casa ', -25.28, -57.63, 'a');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(savePlaces(s, r.places)).toBe(true);
      expect(loadPlaces(s)).toEqual([{ id: 'a', name: 'Mi casa', lat: -25.28, lon: -57.63 }]);
    }
  });
  it('tope de 5, nombre obligatorio y sin repetidos', () => {
    let list = [] as ReturnType<typeof removePlace>;
    for (let i = 0; i < MAX_PLACES; i++) {
      const r = addPlace(list, `Lugar ${i}`, -25.3, -57.6, String(i));
      expect(r.ok).toBe(true);
      if (r.ok) list = r.places;
    }
    expect(addPlace(list, 'Otro', -25.3, -57.6, 'z').ok).toBe(false);
    expect(addPlace([], '  ', 1, 1, 'z').ok).toBe(false);
    expect(addPlace(list.slice(0, 2), 'lugar 0', 1, 1, 'z').ok).toBe(false);
    expect(removePlace(list, '0')).toHaveLength(4);
  });
  it('ignora datos corruptos', () => {
    const s = mem();
    s.setItem(STORAGE_KEY, '{no json');
    expect(loadPlaces(s)).toEqual([]);
    s.setItem(STORAGE_KEY, JSON.stringify([{ id: 1 }, { id: 'a', name: 'x', lat: 200, lon: 0 }, { id: 'b', name: 'ok', lat: -25, lon: -57 }]));
    expect(loadPlaces(s)).toEqual([{ id: 'b', name: 'ok', lat: -25, lon: -57 }]);
    expect(loadPlaces(null)).toEqual([]);
  });
  it('savePlaces no revienta si el almacenamiento falla', () => {
    expect(savePlaces({ getItem: () => null, setItem: () => { throw new Error('cuota'); } }, [])).toBe(false);
  });
});

describe('escenario ciudadano (riverForScenario)', () => {
  const at = (d: string, sc: 'probable' | 'pesimista' | 'ritmo') => riverForScenario({ ...base, date: d }, sc);
  it('probable = riverForDate', () => {
    expect(at('2026-12-27', 'probable')).toEqual(riverForDate({ ...base, date: '2026-12-27' }));
  });
  it('pesimista a ≤ 14 días: el extremo alto de la banda, rotulado', () => {
    const p = riverForDate({ ...base, date: '2026-12-27' });
    const w = at('2026-12-27', 'pesimista');
    expect(p.ok && w.ok).toBe(true);
    if (p.ok && w.ok) {
      expect(w.level.central).toBe(p.level.high);
      expect(w.level.low).toBe(p.level.high);
      expect(w.level.high).toBe(p.level.high);
      expect(w.level.central).toBeGreaterThan(p.level.central);
      expect(w.scenario).toBe('pesimista');
      expect(w.assumption).toContain('pesimista razonable');
      expect(riverSourceTag(w)).toContain('pesimista');
    }
  });
  it('cada día del plan de cuadros usa el escenario recibido (nunca cae al probable)', () => {
    for (let k = 1; k <= 14; k++) {
      const d = addDays(TODAY, k);
      const p = at(d, 'probable');
      const w = at(d, 'pesimista');
      if (!p.ok || !w.ok) throw new Error(`sin dato ${d}`);
      expect(w.level.central).toBeGreaterThanOrEqual(p.level.central);
      expect(w.level.central).toBeCloseTo(p.level.high, 9);
      expect(w.scenario).toBe('pesimista');
      expect(riverSourceTag(w)).toContain('pesimista');
      expect(riverSourceTag(p)).not.toContain('pesimista');
    }
  });
  it('hoy y el pasado no cambian con el escenario', () => {
    for (const sc of ['pesimista', 'ritmo'] as const) {
      expect(at(TODAY, sc)).toEqual(riverForDate({ ...base, date: TODAY }));
      expect(at('2026-12-15', sc)).toEqual(riverForDate({ ...base, date: '2026-12-15' }));
    }
  });
  it('ritmo: recta de 7 días hasta 14 días; más allá, error de horizonte claro', () => {
    const r = at('2027-01-03', 'ritmo');
    expect(r.ok && r.source).toBe('lineal');
    if (r.ok) {
      expect(r.level.central).toBeCloseTo(10.8, 6);
      expect(r.scenario).toBe('ritmo');
      expect(r.level.date).toBe('2027-01-03');
    }
    const far = at('2027-02-01', 'ritmo');
    expect(!far.ok && far.kind).toBe('horizon');
    if (!far.ok) expect(far.reason).toBe('Este escenario solo se puede calcular para las próximas 2 semanas.');
  });
});

describe('URL de la vista (rango desde/hasta)', () => {
  it('ida y vuelta con rango y fecha mostrada: el enlace reproduce la simulación', () => {
    const range = { from: '2026-12-22', to: '2027-01-10' };
    const q = serializeCitizenQuery({ lat: -25.28, lon: -57.63, range, shown: '2026-12-29', scenario: 'pesimista' });
    expect(q).toBe('lat=-25.28000&lon=-57.63000&desde=2026-12-22&hasta=2027-01-10&fecha=2026-12-29&caso=pesimista');
    expect(parseCitizenQuery(q, TODAY)).toEqual({ lat: -25.28, lon: -57.63, range, shown: '2026-12-29', name: null, scenario: 'pesimista' });
  });
  it('caso=ritmo ida y vuelta; sin caso = probable; caso desconocido = probable', () => {
    const q = serializeCitizenQuery({ shown: null, scenario: 'ritmo' });
    expect(q).toBe('caso=ritmo');
    expect(parseCitizenQuery(q, TODAY).scenario).toBe('ritmo');
    expect(parseCitizenQuery('', TODAY).scenario).toBe('probable');
    expect(parseCitizenQuery('caso=xx', TODAY).scenario).toBe('probable');
    expect(serializeCitizenQuery({ scenario: 'probable' })).toBe('');
  });
  it('si se muestra «hasta», no repite `fecha`', () => {
    const q = serializeCitizenQuery({ range: { from: TODAY, to: '2026-12-27' }, shown: '2026-12-27' });
    expect(q).toBe('desde=2026-12-20&hasta=2026-12-27');
    expect(parseCitizenQuery(q, TODAY).shown).toBeNull();
  });
  it('compatibilidad: un enlace viejo con solo `fecha` es hoy → fecha', () => {
    expect(parseCitizenQuery('lat=-25.28&lon=-57.63&fecha=2026-12-27', TODAY).range).toEqual({ from: TODAY, to: '2026-12-27' });
  });
  it('descarta lo inválido, lleva fechas pasadas a hoy y fija tope de un año', () => {
    expect(parseCitizenQuery('lat=abc&lon=1&fecha=2020-01-01', TODAY)).toMatchObject({ lat: null, lon: null, range: { from: TODAY, to: TODAY } });
    expect(parseCitizenQuery('lat=100&lon=1', TODAY).lat).toBeNull();
    expect(parseCitizenQuery('fecha=basura', TODAY).range).toBeNull();
    expect(parseCitizenQuery('desde=2026-12-25&hasta=2026-12-22', TODAY).range).toEqual({ from: '2026-12-22', to: '2026-12-22' });
    expect(parseCitizenQuery('hasta=2031-01-01', TODAY).range?.to).toBe('2027-12-20');
  });
  it('la fecha mostrada se mantiene dentro del rango', () => {
    expect(parseCitizenQuery('desde=2026-12-22&hasta=2026-12-30&fecha=2027-02-01', TODAY).shown).toBe('2026-12-30');
  });
});
