import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Outlook, OutlookRow, PlacesIndex, ScenarioGauge, Station, WaterProfile } from '@/lib/contracts';
import { placesIndexSchema, outlookSchema, outlookHistorySchema, reconstructedSchema } from '@/lib/schemas';
import { createPlaceSearcher, editDistance, normalize } from '@/lib/places/search';
import { classifyOutside, noRiverMap, riverLonAt } from '@/lib/places/outside';
import { riverForDate, riverForScenario } from '@/lib/citizen/simple';
import { OUTLOOK_STATIONS, stationLevelsOn } from '@/lib/outlook/shared';
import { waterBand } from '@/lib/scenarios/model';
import { setActiveProfile } from '@/lib/scenarios/surface';
import { addDays } from '@/lib/scenarios/trend';

// Índice SINTÉTICO de prueba (no es el publicado): los nombres son reales, las coordenadas aproximadas.
const idx: PlacesIndex = {
  dataset: 'places-py', version: 1, generated_at: '2026-12-23T00:00:00Z', osm_data_timestamp: null, license: 'ODbL', attribution: 'OSM', source: 'sintético',
  types: ['departamento', 'distrito', 'ciudad', 'barrio', 'localidad'],
  departments: ['Central', 'Concepción', 'Itapúa', 'Ñeembucú'],
  columns: [], note: 'n',
  items: [
    ['Ñeembucú', 0, 3, -26.9, -57.9, [-27.5, -58.6, -26.2, -57.1]],
    ['Itapúa', 0, 2, -26.9, -55.8, [-27.5, -56.5, -26.0, -54.6]],
    ['Concepción', 0, 1, -23.4, -57.4, [-24, -58, -22, -56]],
    ['Concepción', 2, 1, -23.4064, -57.4344],
    ['Encarnación', 2, 2, -27.3306, -55.8667],
    ['Encarnación', 1, 2, -27.33, -55.87, [-27.5, -56, -27.2, -55.7]],
    ['Pilar', 2, 3, -26.8617, -58.3053],
    ['Pilar', 1, 3, -26.86, -58.3, [-27, -58.5, -26.7, -58.1]],
    ['San Pilar', 4, 0, -25.1, -57.2],
    ['Barrio Sajonia', 3, 0, -25.29, -57.6],
    ['Villa Hayes', 2, 0, -25.09, -57.52],
  ],
};

describe('búsqueda nacional de lugares (S27)', () => {
  const s = createPlaceSearcher(idx);
  it('normaliza acentos, eñes y signos', () => {
    expect(normalize('Ñeembucú')).toBe('neembucu');
    expect(normalize('  Concepción, (PY) ')).toBe('concepcion py');
    expect(editDistance('pilar', 'pilat', 1)).toBe(1);
  });
  it('encuentra «Pilar», «Concepción» y «Encarnación» sin acentos ni mayúsculas', () => {
    expect(s.search('pilar')[0]).toMatchObject({ name: 'Pilar', department: 'Ñeembucú' });
    expect(s.search('CONCEPCION')[0]?.name).toBe('Concepción');
    expect(s.search('concepcion')[0]?.kind).toBe('ciudad'); // la ciudad antes que el departamento homónimo
    expect(s.search('concepcion').map((h) => h.kind)).toContain('departamento');
    expect(s.search('encarnacion').map((h) => h.kind)).toEqual(expect.arrayContaining(['ciudad', 'distrito']));
    expect(s.search('encarnación')[0]?.lat).toBeCloseTo(-27.33, 1);
  });
  it('tolera una letra mal escrita y el departamento como pista', () => {
    expect(s.search('pilat')[0]?.name).toBe('Pilar');
    expect(s.search('encarnasion')[0]?.name).toBe('Encarnación');
    expect(s.search('pilar neembucu')[0]).toMatchObject({ name: 'Pilar', department: 'Ñeembucú' });
    expect(s.search('neembucu')[0]).toMatchObject({ name: 'Ñeembucú', kind: 'departamento' });
  });
  it('prefiere el nombre exacto y la ciudad al prefijo y a la localidad; no inventa', () => {
    const names = s.search('pilar').map((h) => h.name);
    expect(names[0]).toBe('Pilar');
    expect(names).toContain('San Pilar');
    expect(s.search('zzzzqq')).toEqual([]);
    expect(s.search('a')).toEqual([]);
  });
  it('devuelve la caja de departamentos y distritos', () => {
    expect(s.search('itapua')[0]?.bbox).toEqual([-27.5, -56.5, -26.0, -54.6]);
    expect(s.search('barrio sajonia')[0]?.bbox).toBeNull();
  });
  it('el índice publicado (si existe) cumple el contrato y contiene las ciudades pedidas', () => {
    const f = path.join(__dirname, '..', '..', '..', 'data', 'published', 'v1', 'places', 'index.json');
    if (!existsSync(f)) return;
    const doc: unknown = JSON.parse(readFileSync(f, 'utf8'));
    const parsed = placesIndexSchema.safeParse(doc);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    const real = createPlaceSearcher(parsed.data);
    for (const q of ['Pilar', 'Concepción', 'Encarnación', 'Asunción', 'Ciudad del Este']) expect(real.search(q)[0]?.score, q).toBeGreaterThanOrEqual(80);
    expect(parsed.data.items.length).toBeGreaterThan(500);
  });
});

const st = (id: string, name: string, river: string, lat: number, lon: number, level: number): Station => ({
  id, source_id: 'dmh', source_station_code: id, name, river, location: { lat, lon } as Station['location'], unit: 'm', gauge_zero_elevation: null, vertical_datum: null,
  latest: { date: '2026-12-22', value: level }, freshness: { status: 'fresh', last_success_at: null, last_attempt_at: null },
});
const stations: Station[] = [
  st('conc', 'Concepción', 'Paraguay', -23.41, -57.45, 9.6),
  st('asu', 'Asunción', 'Paraguay', -25.28, -57.64, 8.8),
  st('pil', 'Pilar', 'Paraguay', -26.87, -58.33, 8.8),
  st('enc', 'Encarnación', 'Paraná', -27.33, -55.87, 40),
];
describe('lugares fuera del mapa de inundación (S27)', () => {
  it('sobre el río Paraguay: estación cercana y aviso de que el mapa no cubre la zona', () => {
    const o = classifyOutside(-23.5, -57.3, stations);
    expect(o?.kind).toBe('paraguay');
    expect(o?.station.name).toBe('Concepción');
    expect(o?.notes.join(' ')).toContain(noRiverMap('Gran Asunción y Limpio'));
    expect(o?.km).toBeLessThan(30);
  });
  it('Paraná: muestra su río y avisa que está regulado por represas', () => {
    const o = classifyOutside(-27.2, -55.9, stations);
    expect(o?.kind).toBe('parana');
    expect(o?.headline).toMatch(/Paraná/);
    expect(o?.notes.join(' ')).toMatch(/regulado por las represas/);
  });
  it('Chaco (al oeste del río) y lugares lejanos de cualquier estación', () => {
    const lon = riverLonAt(-23.4, stations) ?? 0;
    expect(classifyOutside(-23.4, lon - 0.8, stations)?.kind).toBe('chaco');
    expect(classifyOutside(-23.4, lon + 0.05, stations)?.kind).toBe('paraguay');
    expect(classifyOutside(-21.0, -55.0, stations)?.kind).toBe('lejos');
    expect(classifyOutside(-25, -57, [])).toBeNull();
  });
});

// ---- perfil del agua con la perspectiva de cada estación (S27) ----
const TODAY = '2026-12-20';
const mk = (id: string, p50: number): Outlook => {
  const rows: OutlookRow[] = Array.from({ length: 201 }, (_, h) => [addDays(TODAY, h), h, p50 - 1, p50, p50 + 1]);
  return {
    station_id: id, generated_at: '2026-12-20T12:00:00Z', model_version: 'x', long_range_from_days: 110, disclaimer: 'Experimental, no oficial, solo de referencia, puede fallar.', limitations: [], sources: [], unit: 'm',
    training: { days_with_data: 1, days_dmh_observed: 1, period_start: '1910-01-02', period_end: TODAY, runs_to_date: 1 }, status: 'published', origin: { date: TODAY, level_m: p50 }, rows, horizon_days: 200,
  };
};
const profile: WaterProfile = {
  dataset: 'river-water-profile', version: '1', generated_at: '2026-12-23T00:00:00Z', method: 'm', notice: 'n',
  anchor: { station_id: 'a', zero_msnm: 54.04, source_url: 'u', la0_m: 0, la0_sigma_m: 0.5 },
  assumptions: { epoch_sigma_m: 1, dem_quantization_sigma_m: 0.15, min_dem_step_m: 1 },
  river_profile: { lat: [-25.3, -24.45], z_dem_m: [54, 60] },
  gauges: [
    { station_id: 'a', name: 'Asunción', lat: -25.28, lon: -57.64, is_anchor: true, dem_water_m: 54, zero_msnm: 54.04, zero_sigma_m: 0.05, regression: { a: 0, b: 1, sigma_m: 0, n: 100, from: '2021-01-01', to: '2026-12-01' } },
    { station_id: 'r', name: 'Rosario', lat: -24.45, lon: -57.15, is_anchor: false, dem_water_m: 60, zero_msnm: 59.4, zero_sigma_m: 1.2, regression: { a: 0.6, b: 0.9, sigma_m: 0.3, n: 100, from: '2021-01-01', to: '2026-12-01' } },
  ],
  recent: { from: '2026-12-01', dates: ['2026-12-19'], levels: { a: [8.07], r: [8.4] } },
  sources: [], limitations: [],
};
const gauge = { station_id: 'x', zero_msnm: 54.04, vertical_uncertainty_m: 1, port: { lat: -25.276, lon: -57.64 }, slope_cm_per_km: { min: 0, max: 3 } } as unknown as ScenarioGauge;

describe('perfil del río conducido por las perspectivas de las estaciones (S27)', () => {
  const when = addDays(TODAY, 60);
  it('stationLevelsOn usa la perspectiva vigente de cada estación (no la de Asunción) y respeta el caso pesimista', () => {
    const outs = { 'dmh-2000086218': mk('dmh-2000086218', 8), r: mk('r', 7) };
    const p = stationLevelsOn(outs, when, TODAY, 'probable');
    expect(p?.r?.central).toBe(7);
    expect(p?.['dmh-2000086218']).toBeUndefined();
    expect(stationLevelsOn(outs, when, TODAY, 'pesimista')?.r?.central).toBe(8); // p90
    expect(stationLevelsOn({ r: { ...mk('r', 7), status: 'withheld' } }, when, TODAY)).toBeUndefined();
    expect(stationLevelsOn({ r: mk('r', 7) }, addDays(TODAY, 400), TODAY)).toBeUndefined(); // la perspectiva no llega
    expect(stationLevelsOn(null, when, TODAY)).toBeUndefined();
  });
  it('con la perspectiva de Rosario, su nudo usa ese nivel; sin ella, la regresión con Asunción (como antes)', () => {
    setActiveProfile(profile);
    const lvl = { central: 8, low: 7, high: 9 };
    const without = waterBand(gauge, { ...lvl, date: when }, -24.45).central;
    expect(without).toBeCloseTo(59.4 + 0.6 + 0.9 * 8, 6);
    const withR = waterBand(gauge, { ...lvl, date: when, stations: { r: { central: 6.5, low: 5.5, high: 7.5 } } }, -24.45);
    expect(withR.central).toBeCloseTo(59.4 + 6.5, 6);
    expect(withR.high).toBeCloseTo(59.4 + 7.5 + 1, 6);
    expect(waterBand(gauge, { ...lvl, date: when, stations: { r: { central: 6.5, low: 5.5, high: 7.5 } } }, -25.28).central).toBeCloseTo(54.04 + 8, 6); // el ancla sigue siendo Asunción
    setActiveProfile(null);
  });
  it('riverForDate adjunta los niveles de las demás estaciones solo en la perspectiva (más de 14 días)', () => {
    const obs = Array.from({ length: 10 }, (_, k) => ({ date: addDays(TODAY, k - 9), value: 8 }));
    const base = { today: TODAY, observations: obs, presets: [], trend: null, outlook: mk('dmh-2000086218', 8), stationOutlooks: { r: mk('r', 7) } };
    const far = riverForDate({ ...base, date: when });
    expect(far.ok && far.source === 'perspectiva' && far.level.stations?.r?.central).toBe(7);
    const near = riverForDate({ ...base, date: TODAY });
    expect(near.ok).toBe(true);
    expect(near.ok ? near.level.stations : 'x').toBeUndefined();
  });
  it('el escenario elegido (S26) se aplica también a las perspectivas por estación', () => {
    const obs = Array.from({ length: 10 }, (_, k) => ({ date: addDays(TODAY, k - 9), value: 8 }));
    const input = { date: when, today: TODAY, observations: obs, presets: [], trend: null, outlook: mk('dmh-2000086218', 8), stationOutlooks: { r: mk('r', 7) } };
    const probable = riverForScenario(input, 'probable');
    const pess = riverForScenario(input, 'pesimista');
    expect(probable.ok && probable.level.stations?.r?.central).toBe(7);
    expect(pess.ok && pess.level.central).toBe(9); // p90 de Asunción
    expect(pess.ok && pess.level.stations?.r?.central).toBe(8); // p90 de la estación
  });
  it('el esquema acepta los campos nuevos (station_name, reconstruction)', () => {
    const o = { ...mk('r', 7), station_name: 'Rosario', reconstruction: { proxy_station: 'asuncion', lag_days: 2, pearson_r: 0.98, sigma_new_m: 0.29, sigma_old_m: 0.35, history_from: '1910-01-02' } };
    expect(outlookSchema.safeParse(o).success).toBe(true);
  });
});

describe('perspectivas publicadas de las 9 estaciones cumplen los contratos de la web (S27)', () => {
  const pub = path.join(__dirname, '..', '..', '..', 'data', 'published', 'v1', 'outlook');
  const read = (f: string): unknown => JSON.parse(readFileSync(path.join(pub, f), 'utf8'));
  it.each(OUTLOOK_STATIONS.map((s) => [s.name, s.id]))('%s', (_name, id) => {
    if (!existsSync(path.join(pub, `${id}.json`))) return;
    const o = outlookSchema.safeParse(read(`${id}.json`));
    expect(o.success, JSON.stringify(o.success ? '' : o.error.issues.slice(0, 2))).toBe(true);
    expect(outlookHistorySchema.safeParse(read(`${id}.history.json`)).success).toBe(true);
    expect(reconstructedSchema.safeParse(read(`${id}.reconstructed.json`)).success).toBe(true);
    if (o.success) {
      expect(o.data.station_id).toBe(id);
      expect(['published', 'withheld']).toContain(o.data.status);
      if (o.data.status === 'withheld') expect(o.data.withheld_reasons?.length).toBeGreaterThan(0);
    }
  });
});
