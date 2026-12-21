import { describe, expect, it } from 'vitest';
import type { ScenarioGauge, ScenarioPreset, TrendError } from '@/lib/contracts';
import { decodeRgba8, encodeRgba8 } from '@/lib/scenarios/encode';
import { estimateLevel, type EstimateInput } from '@/lib/scenarios/estimate';
import { areaAt, classifyConnect, connectMargin, depthClass, distanceNorthKm, hypotheticalBand, waterBand } from '@/lib/scenarios/model';
import { addDays, diffDays, extrapolateLinear, projectionPath, todayInAsuncion, trendProjection } from '@/lib/scenarios/trend';
import { DEFAULT_STATE, parseScenarioQuery, serializeScenarioQuery } from '@/lib/scenarios/url';

// Datos sintéticos (no son datos reales publicados).
const gauge: ScenarioGauge = {
  station_id: 'dmh-2000086218',
  zero_msnm: 54.04,
  zero_datum: 'local',
  dem_datum: 'EGM2008',
  datum_uncertainty_m: 1,
  dem_uncertainty_m: 2,
  vertical_uncertainty_m: 2.5,
  slope_cm_per_km: { min: 0, max: 3 },
  port: { lat: -25.276, lon: -57.64 },
  source_url: 'x',
  accessed_on: '2026-12-20',
  verification: {},
  distance_assumption: 'x',
};
const PORT_LAT = gauge.port.lat;

describe('conversión nivel → cota del agua', () => {
  it('en el puerto: cero + nivel ± incertidumbre vertical', () => {
    const b = waterBand(gauge, { central: 8.26, low: 8.26, high: 8.26 }, PORT_LAT);
    expect(b.central).toBeCloseTo(62.3, 5);
    expect(b.low).toBeCloseTo(62.3 - 2.5, 5);
    expect(b.high).toBeCloseTo(62.3 + 2.5, 5);
  });
  it('aguas arriba (norte) la banda alta sube hasta 3 cm/km; la baja no cambia', () => {
    const lat = PORT_LAT + 10 / 111.19; // 10 km al norte
    expect(distanceNorthKm(lat, PORT_LAT)).toBeCloseTo(10, 6);
    const b = waterBand(gauge, { central: 8, low: 8, high: 8 }, lat);
    expect(b.high).toBeCloseTo(54.04 + 8 + 2.5 + 0.3, 6);
    expect(b.low).toBeCloseTo(54.04 + 8 - 2.5, 6);
    expect(b.central).toBeCloseTo(54.04 + 8 + 0.15, 6);
  });
  it('aguas abajo (sur) la banda baja desciende', () => {
    const lat = PORT_LAT - 10 / 111.19;
    const b = waterBand(gauge, { central: 8, low: 8, high: 8 }, lat);
    expect(b.low).toBeCloseTo(54.04 + 8 - 2.5 - 0.3, 6);
    expect(b.high).toBeCloseTo(54.04 + 8 + 2.5, 6);
  });
  it('usa el rango del nivel (DMH 8,39–9,12) además de la incertidumbre', () => {
    const b = waterBand(gauge, { central: 8.75, low: 8.39, high: 9.12 }, PORT_LAT);
    expect(b.low).toBeCloseTo(54.04 + 8.39 - 2.5, 6);
    expect(b.high).toBeCloseTo(54.04 + 9.12 + 2.5, 6);
  });
});

describe('clasificación y margen', () => {
  const band = waterBand(gauge, { central: 8.26, low: 8.26, high: 8.26 }, PORT_LAT); // 59.8 | 62.3 | 64.8
  it('tres clases', () => {
    expect(classifyConnect(59.8, band)).toBe('connected');
    expect(classifyConnect(59.81, band)).toBe('possible');
    expect(classifyConnect(64.8, band)).toBe('possible');
    expect(classifyConnect(64.81, band)).toBe('none');
  });
  it('margen = conexión − cota del agua; con ±2,5 coincide con la zona de incertidumbre', () => {
    const m = connectMargin(65, band);
    expect(m.central).toBeCloseTo(2.7, 6);
    expect(m.min).toBeCloseTo(0.2, 6);
    expect(m.max).toBeCloseTo(5.2, 6);
    expect(classifyConnect(62.3 + 2.5, band)).toBe('possible'); // margen +2,5: borde de la zona
    expect(classifyConnect(62.3 - 2.5, band)).toBe('connected'); // margen −2,5
  });
  it('escenario hipotético: sin banda', () => {
    const b = hypotheticalBand(62.5);
    expect(classifyConnect(62.5, b)).toBe('connected');
    expect(classifyConnect(62.51, b)).toBe('none');
  });
  it('clases anchas de profundidad', () => {
    expect(depthClass(60, 59.8, 55)).toBe('shallow');
    expect(depthClass(60, 59, 55)).toBe('medium');
    expect(depthClass(60, 57, 55)).toBe('deep');
    expect(depthClass(60, 50, 61)).toBeNull(); // no conectado
  });
});

describe('área por cota', () => {
  const agg = { min_m: 54, step_m: 0.25, area_km2: [10, 20, 40], cells: [1, 2, 3] };
  it('interpola linealmente y devuelve null fuera de rango', () => {
    expect(areaAt(agg, 54)).toBe(10);
    expect(areaAt(agg, 54.125)).toBeCloseTo(15, 9);
    expect(areaAt(agg, 54.375)).toBeCloseTo(30, 9);
    expect(areaAt(agg, 54.5)).toBe(40);
    expect(areaAt(agg, 53.9)).toBeNull();
    expect(areaAt(agg, 54.6)).toBeNull();
  });
});

describe('extrapolación de tendencia', () => {
  it('recta exacta', () => {
    expect(extrapolateLinear([1, 2, 3], 2)).toBeCloseTo(5, 9);
    expect(extrapolateLinear([5, 5, 5, 5], 9)).toBeCloseTo(5, 9);
    expect(() => extrapolateLinear([1], 1)).toThrow();
  });
  const row = (h: number) => ({ h, n: 100, p10: -0.1 * h, p50: 0, p90: 0.1 * h });
  const rows = Array.from({ length: 14 }, (_, i) => row(i + 1));
  const trend: TrendError = {
    station_id: 's', method: 'm', training: { from: '2021-01-01', to: '2025-12-31', observations: 1826, max_level_m: 5.35 },
    horizons: rows.map((r) => r.h), windows: { '3': rows, '7': rows }, warnings: [], generated_at: '2026-12-20T00:00:00Z',
  } as unknown as TrendError;
  const obs = Array.from({ length: 10 }, (_, i) => ({ date: addDays('2026-12-11', i), value: 7 + 0.1 * i })); // hasta 2026-12-20: 7,9
  it('proyecta y ensancha la banda con el horizonte', () => {
    const a = trendProjection(obs, 7, '2026-12-22', trend);
    const b = trendProjection(obs, 7, '2026-12-30', trend);
    if (!a.ok || !b.ok) throw new Error('debería proyectar');
    expect(a.central).toBeCloseTo(8.1, 6);
    expect(b.central).toBeCloseTo(8.9, 6);
    expect(a.high - a.low).toBeCloseTo(0.4, 6);
    expect(b.high - b.low).toBeGreaterThan(a.high - a.low);
    expect(b.low).toBeCloseTo(8.9 - 1.0, 6);
  });
  it('rechaza horizontes fuera de 14 días, fechas pasadas y ventanas con huecos', () => {
    expect(trendProjection(obs, 7, '2027-01-10', trend).ok).toBe(false);
    expect(trendProjection(obs, 3, '2026-12-19', trend).ok).toBe(false);
    const hueco = obs.filter((o) => o.date !== '2026-12-18');
    expect(trendProjection(hueco, 3, '2026-12-22', trend).ok).toBe(false);
    expect(trendProjection([], 3, '2026-12-22', trend).ok).toBe(false);
  });
  it('h=0 devuelve la última observación sin banda', () => {
    const r = trendProjection(obs, 3, '2026-12-20', trend);
    expect(r.ok && r.central).toBeCloseTo(7.9, 9);
  });
  it('camino día a día', () => {
    const p = projectionPath(obs, 3, '2026-12-23', trend);
    expect(p.map((x) => x.date)).toEqual(['2026-12-21', '2026-12-22', '2026-12-23']);
  });
  it('fechas', () => {
    expect(diffDays('2026-12-20', '2027-01-03')).toBe(14);
    expect(todayInAsuncion(new Date('2026-12-20T02:00:00Z'))).toBe('2026-12-19'); // UTC-3
  });
});

describe('fuentes del nivel', () => {
  const presets: ScenarioPreset[] = [
    { id: 'nochebuena-dmh', label: 'DMH', level_m: 8.75, range_m: [8.39, 9.12], range_verified: false, target_date: '2026-12-24', issued_on: '2026-12-17', kind: 'projection', source: 'DMH', source_url: 'u', accessed_on: '2026-12-20' },
    { id: 'pico-1983', label: 'Pico 1983', level_m: 9.01, kind: 'observed_peak', source: 'DMH', source_url: 'u', accessed_on: '2026-12-20' },
  ];
  const obs = [{ date: '2026-12-19', value: 8.07 }, { date: '2026-12-20', value: 8.26 }];
  const base: EstimateInput = { source: 'ultimo', date: '2026-12-24', today: '2026-12-20', windowDays: 3, manualLevel: null, presetId: null, observations: obs, presets, trend: null };
  it('último observado', () => {
    const e = estimateLevel(base);
    expect(e.ok && e.level.central).toBe(8.26);
  });
  it('DMH solo para su fecha; otra fecha → sin pronóstico oficial', () => {
    const ok = estimateLevel({ ...base, source: 'dmh' });
    expect(ok.ok && [ok.level.low, ok.level.central, ok.level.high]).toEqual([8.39, 8.75, 9.12]);
    const no = estimateLevel({ ...base, source: 'dmh', date: '2026-12-26' });
    expect(no.ok).toBe(false);
    expect(!no.ok && no.reason).toMatch(/No hay pronóstico oficial/);
    expect(estimateLevel({ ...base, source: 'dmh', today: '2026-12-30', date: '2026-12-30' }).ok).toBe(false);
  });
  it('nivel manual validado y preset', () => {
    expect(estimateLevel({ ...base, source: 'manual', manualLevel: 20 }).ok).toBe(false);
    expect(estimateLevel({ ...base, source: 'manual', manualLevel: null }).ok).toBe(false);
    const m = estimateLevel({ ...base, source: 'manual', manualLevel: 9.5 });
    expect(m.ok && m.level.central).toBe(9.5);
    const p = estimateLevel({ ...base, source: 'preset', presetId: 'pico-1983' });
    expect(p.ok && p.level.central).toBe(9.01);
    expect(estimateLevel({ ...base, source: 'preset', presetId: 'nada' }).ok).toBe(false);
  });
  it('tendencia sin archivo de error no se inventa', () => {
    expect(estimateLevel({ ...base, source: 'tendencia' }).ok).toBe(false);
  });
});

describe('estado en la URL', () => {
  it('ida y vuelta (escala)', () => {
    const s = { ...DEFAULT_STATE, source: 'tendencia' as const, date: '2026-12-24', windowDays: 3 as const };
    const q = serializeScenarioQuery(s);
    expect(q).toBe('fuente=tendencia&fecha=2026-12-24&ventana=3');
    expect(parseScenarioQuery(`?${q}`)).toMatchObject({ mode: 'escala', source: 'tendencia', date: '2026-12-24', windowDays: 3 });
  });
  it('cota hipotética', () => {
    expect(parseScenarioQuery('?h=62.5')).toMatchObject({ mode: 'cota', h: 62.5 });
    expect(parseScenarioQuery('?fuente=cota&h=62,5').h).toBe(62.5);
    expect(serializeScenarioQuery({ ...DEFAULT_STATE, mode: 'cota', h: 62.5 })).toBe('fuente=cota&h=62.5');
  });
  it('descarta valores inválidos', () => {
    const s = parseScenarioQuery('?fuente=hack&fecha=ayer&nivel=99&h=abc&ventana=5');
    expect(s).toMatchObject({ mode: 'escala', source: 'combinada', date: null, manualLevel: null, h: null, windowDays: 7 });
  });
  it('nivel manual y preset', () => {
    expect(parseScenarioQuery('?fuente=manual&nivel=8.9')).toMatchObject({ source: 'manual', manualLevel: 8.9 });
    expect(serializeScenarioQuery({ ...DEFAULT_STATE, source: 'preset', presetId: 'pico-1983' })).toBe('fuente=preset&preset=pico-1983');
  });
});

describe('fallback RGBA8', () => {
  it('ida y vuelta con error < 1e-4 m y nodata → alfa 0', () => {
    const vals = Float32Array.from([54, 62.37, 251.74, -9999]);
    const enc = encodeRgba8(vals, -9999, 54, 252);
    for (let i = 0; i < 3; i++) {
      const d = decodeRgba8(enc[i * 4]!, enc[i * 4 + 1]!, enc[i * 4 + 2]!, enc[i * 4 + 3]!, 54, 252);
      expect(Math.abs((d as number) - (vals[i] as number))).toBeLessThan(1e-4);
    }
    expect(decodeRgba8(enc[12]!, enc[13]!, enc[14]!, enc[15]!, 54, 252)).toBeNull();
  });
});
