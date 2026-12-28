import { afterEach, describe, expect, it } from 'vitest';
import type { ScenarioGauge, WaterProfile } from '@/lib/contracts';
import { levelsAtPlace, lutAt, mapWaterParams, paintClassAt } from '@/lib/scenarios/waterParams';
import { depthBucket, depthClass, waterBand } from '@/lib/scenarios/model';
import { setActiveProfile } from '@/lib/scenarios/surface';

const gauge: ScenarioGauge = {
  station_id: 'x', zero_msnm: 54.04, zero_datum: 'local', dem_datum: 'EGM2008', datum_uncertainty_m: 1, dem_uncertainty_m: 2,
  vertical_uncertainty_m: 2.5, slope_cm_per_km: { min: 0, max: 3 }, port: { lat: -25.276, lon: -57.64 },
  source_url: 'x', accessed_on: '2026-12-20', verification: {}, distance_assumption: 'x',
};
const level = { central: 8.26, low: 7.9, high: 8.6 };
const BBOX = [-57.75, -25.4, -57.35, -25.05] as const;

afterEach(() => setActiveProfile(null));

const p = (showWorst: boolean, g = gauge) => ({ ...mapWaterParams(g, level, { showWorst, showToday: true, todayLevel: 8.26, bbox: BBOX }) }) as Required<ReturnType<typeof mapWaterParams>>;

describe('qué agua se dibuja (azul = nivel central; ámbar = peor caso opcional) — sin perfil (modelo anterior)', () => {
  it('el azul usa el nivel central sin restarle ni sumarle la incertidumbre vertical', () => {
    const s = lutAt(p(false), gauge.port.lat);
    expect(s.central).toBeCloseTo(54.04 + 8.26, 1);
    expect(s.worst).toBeCloseTo(54.04 + 8.6 + 2.5, 1);
  });
  it('una celda que se conecta justo al nivel central es azul; apenas arriba no pinta nada si el peor caso está apagado', () => {
    const lat = -25.276;
    expect(paintClassAt(62.3 - 0.005, lat, p(false))).toBe('water');
    expect(paintClassAt(62.3 + 0.01, lat, p(false))).toBe('dry');
    expect(paintClassAt(62.3 + 0.01, lat, p(true))).toBe('worst');
    expect(paintClassAt(66, lat, p(true))).toBe('dry');
  });
  it('la pendiente hace que el agua suba hacia el norte (aguas arriba) con la media', () => {
    const north = -25.176; // ≈ 11,1 km al norte del puerto
    const d = 11.119;
    expect(paintClassAt(62.3 + 0.015 * d - 0.01, north, p(false))).toBe('water');
    expect(paintClassAt(62.3 + 0.015 * d + 0.02, north, p(false))).toBe('dry');
  });
  it('S33: un desvío positivo se suma a la cota del agua; uno negativo no resta', () => {
    for (const [bias, add] of [[0.7, 0.7], [-1.5, 0]] as const) {
      const g = { ...gauge, calibration_bias_m: bias };
      expect(lutAt(p(false, g), gauge.port.lat).central).toBeCloseTo(54.04 + 8.26 + add, 2);
      expect(waterBand(g, level, gauge.port.lat).central).toBeCloseTo(54.04 + 8.26 + add, 6);
    }
  });
  it('el mapa y el texto de un lugar usan las mismas cotas (la tabla interpolada difiere en milímetros)', () => {
    for (const lat of [-25.4, -25.276, -25.1]) {
      const b = waterBand(gauge, level, lat);
      const l = levelsAtPlace(gauge, level, lat);
      expect(l).toEqual({ central: b.central, worst: b.high });
      const params = p(true);
      expect(paintClassAt(b.central - 0.01, lat, params)).toBe('water');
      expect(paintClassAt(b.central + 0.01, lat, params)).toBe('worst');
      expect(paintClassAt(b.high + 0.01, lat, params)).toBe('dry');
    }
  });
  it('sin nivel de hoy no hay línea', () => {
    expect(mapWaterParams(gauge, level, { showWorst: false, showToday: true, todayLevel: null, bbox: BBOX }).showToday).toBe(false);
  });
});

/** Perfil sintético: dos estaciones (Asunción −25,28 con cero 54,04 y Rosario −24,45 con cero 59,4) y un perfil del DEM que cae 5 m entre ambas. */
const profile: WaterProfile = {
  dataset: 'river-water-profile', version: '1', generated_at: '2026-12-23T00:00:00Z', method: 'm', notice: 'n',
  anchor: { station_id: 'a', zero_msnm: 54.04, source_url: 'u', la0_m: 0, la0_sigma_m: 0.5 },
  assumptions: { epoch_sigma_m: 1, dem_quantization_sigma_m: 0.15, min_dem_step_m: 1 },
  river_profile: { lat: [-25.3, -25.2, -25.0, -24.8, -24.45], z_dem_m: [54, 54, 55, 58, 60] },
  gauges: [
    { station_id: 'a', name: 'Asunción', lat: -25.28, lon: -57.64, is_anchor: true, dem_water_m: 54, zero_msnm: 54.04, zero_sigma_m: 0.05, regression: { a: 0, b: 1, sigma_m: 0, n: 100, from: '2021-01-01', to: '2026-12-01' } },
    { station_id: 'r', name: 'Rosario', lat: -24.45, lon: -57.15, is_anchor: false, dem_water_m: 60, zero_msnm: 59.4, zero_sigma_m: 1.2, regression: { a: 0.6, b: 0.9, sigma_m: 0.3, n: 100, from: '2021-01-01', to: '2026-12-01' } },
  ],
  recent: { from: '2026-12-01', dates: ['2026-12-19'], levels: { a: [8.07], r: [8.4] } },
  sources: [], limitations: [],
};

describe('perfil del río entre estaciones (S24)', () => {
  it('en la estación ancla la cota es cero + nivel; en la otra, su cero estimado + su lectura del día', () => {
    setActiveProfile(profile);
    const g = { ...gauge, vertical_uncertainty_m: 1 };
    const lvl = { central: 8.07, low: 8.07, high: 8.07, date: '2026-12-19' };
    expect(waterBand(g, lvl, -25.28).central).toBeCloseTo(54.04 + 8.07, 6);
    expect(waterBand(g, lvl, -24.45).central).toBeCloseTo(59.4 + 8.4, 6); // lectura medida ese día
    expect(waterBand(g, { central: 8.07, low: 8.07, high: 8.07 }, -24.45).central).toBeCloseTo(59.4 + 0.6 + 0.9 * 8.07, 6); // sin fecha: regresión
  });
  it('entre estaciones la caída se reparte según el perfil del DEM, no linealmente en latitud', () => {
    setActiveProfile(profile);
    const g = { ...gauge, vertical_uncertainty_m: 1 };
    const lvl = { central: 8.07, low: 8.07, high: 8.07, date: '2026-12-19' };
    const a = 54.04 + 8.07;
    const r = 59.4 + 8.4;
    // −25,0: el DEM ya subió 1 de 6 m (w = 1/6) aunque la latitud va por ~34 % del tramo
    expect(waterBand(g, lvl, -25.0).central).toBeCloseTo(a + (r - a) / 6, 6);
    expect(waterBand(g, lvl, -25.0).central).toBeLessThan(a + (r - a) * 0.34);
  });
  it('fuera de las estaciones extremas se mantiene la cota del extremo', () => {
    setActiveProfile(profile);
    const g = { ...gauge, vertical_uncertainty_m: 1 };
    const lvl = { central: 8.07, low: 8.07, high: 8.07, date: '2026-12-19' };
    expect(waterBand(g, lvl, -26.5).central).toBeCloseTo(54.04 + 8.07, 6);
    expect(waterBand(g, lvl, -23.0).central).toBeCloseTo(59.4 + 8.4, 6);
  });
  it('S33: el desvío negativo no se aplica a central, low ni high; U solo en low y high', () => {
    setActiveProfile(profile);
    const g = { ...gauge, vertical_uncertainty_m: 1, calibration_bias_m: -1.5 };
    const b = waterBand(g, { central: 8, low: 7.5, high: 8.5 }, -25.28);
    expect(b.central).toBeCloseTo(54.04 + 8, 6);
    expect(b.high).toBeCloseTo(54.04 + 8.5 + 1, 6); // el peor caso NO se achica con el desvío negativo
    expect(b.low).toBeCloseTo(54.04 + 7.5 - 1, 6);
  });
  it('el mapa (tabla) y el texto coinciden con el perfil activo', () => {
    setActiveProfile(profile);
    const g = { ...gauge, vertical_uncertainty_m: 1, calibration_bias_m: -1 };
    const lvl = { central: 8.07, low: 7.9, high: 8.3, date: '2026-12-19' };
    const params = { ...mapWaterParams(g, lvl, { showWorst: true, showToday: false, todayLevel: null, bbox: BBOX }) } as Required<ReturnType<typeof mapWaterParams>>;
    for (const lat of [-25.39, -25.28, -25.2, -25.06]) {
      const b = waterBand(g, lvl, lat);
      expect(paintClassAt(b.central - 0.05, lat, params)).toBe('water');
      expect(paintClassAt(b.central + 0.05, lat, params)).toBe('worst');
      expect(paintClassAt(b.high + 0.05, lat, params)).toBe('dry');
    }
  });
});

describe('seguridad primero: la calibración nunca achica el peor caso (ámbar)', () => {
  it('sin perfil: high no depende de un desvío negativo, y un desvío positivo sí lo sube', () => {
    const g0 = { ...gauge, vertical_uncertainty_m: 1, slope_cm_per_km: { min: 0, max: 0 } };
    const base = waterBand(g0, level, gauge.port.lat).high;
    expect(waterBand({ ...g0, calibration_bias_m: -1.6 }, level, gauge.port.lat).high).toBeCloseTo(base, 9);
    expect(waterBand({ ...g0, calibration_bias_m: 0.7 }, level, gauge.port.lat).high).toBeCloseTo(base + 0.7, 9);
  });
  it('el ámbar siempre queda por encima del azul y la regla 🟢 exige librar el ámbar conservador', async () => {
    const { classifyPlain } = await import('@/lib/citizen/simple');
    const g = { ...gauge, vertical_uncertainty_m: 1, slope_cm_per_km: { min: 0, max: 0 }, calibration_bias_m: -1.6 };
    const b = waterBand(g, { central: 8, low: 8, high: 8 }, gauge.port.lat);
    expect(b.high).toBeCloseTo(b.central + 1, 9);
    expect(classifyPlain(b.central + 0.5, b)).toBe('near'); // el azul no llega, pero cae bajo el ámbar
    expect(classifyPlain(b.high + 0.9, b)).toBe('near');
    expect(classifyPlain(b.high + 1.1, b)).toBe('safe');
  });
});

describe('clases de profundidad (un solo ayudante para texto, leyenda y mapa)', () => {
  it('<0,5 poca; 0,5–1,5 media; >1,5 mucha', () => {
    expect(depthBucket(0.2)).toBe('shallow');
    expect(depthBucket(0.5)).toBe('shallow');
    expect(depthBucket(0.51)).toBe('medium');
    expect(depthBucket(1.5)).toBe('medium');
    expect(depthBucket(1.51)).toBe('deep');
  });
  it('depthClass: sin agua si la celda no está conectada', () => {
    expect(depthClass(62, 61.8, 63)).toBeNull();
    expect(depthClass(62, 61.8, 61.9)).toBe('shallow');
    expect(depthClass(62, 60, 61.9)).toBe('deep');
  });
});

describe('S33 · regresión de la observación de campo (punto sintético)', () => {
  it('relieve 64,11 con la superficie sin desvío en 64,2 es «es probable que llegue», no 🟢 ni 🟡', async () => {
    const { classifyPlain } = await import('@/lib/citizen/simple');
    setActiveProfile(null);
    const g = { ...gauge, slope_cm_per_km: { min: 0, max: 0 }, calibration_bias_m: -1.62 };
    const lvl = 64.2 - 54.04;
    const b = waterBand(g, { central: lvl, low: lvl, high: lvl }, gauge.port.lat);
    expect(b.central).toBeCloseTo(64.2, 6);
    expect(classifyPlain(64.11, b)).toBe('likely');
  });
});
