import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Station, UpstreamStationSummary } from '@/lib/contracts';
import { classifyOutside } from '@/lib/places/outside';
import { APPROX_STATION_LOCATIONS, pairedGauge, shortTrend, trendText, withApproxLocations } from '@/lib/places/rivers';
import { stationsSchema, upstreamIndexSchema } from '@/lib/schemas';

const root = path.join(__dirname, '..', '..', '..', 'data', 'published', 'v1');
const read = (rel: string) => JSON.parse(readFileSync(path.join(root, rel), 'utf-8')) as unknown;
const stations: Station[] = withApproxLocations(stationsSchema.parse(read('stations.json')).stations);
const gauges: UpstreamStationSummary[] = upstreamIndexSchema.parse(read('upstream/index.json')).stations;

describe('ríos Paraná y Pilcomayo (S29), con los datos publicados', () => {
  it('solo agrega ubicación aproximada (marcada) donde la fuente no la publica', () => {
    for (const id of Object.keys(APPROX_STATION_LOCATIONS)) expect(stations.find((s) => s.id === id)?.location?.precision).toBe('approximate');
    expect(stations.find((s) => s.id === 'dmh-2000086297')?.location?.precision).toBe('source');
  });
  it('Encarnación: estación del Paraná con la escala de Posadas y sus niveles oficiales', () => {
    const o = classifyOutside(-27.34, -55.86, stations);
    expect(o?.kind).toBe('parana');
    expect(o?.station.name).toBe('Encarnación');
    const p = o && pairedGauge(o.station, gauges);
    expect(p?.gauge.name).toBe('Posadas');
    expect(p?.gauge.reference_levels).toMatchObject({ alert_m: 11, evacuation_m: 12 });
  });
  it('Chaco: cerca del Pilcomayo manda Pozo Hondo; más lejos queda como segunda referencia', () => {
    const near = classifyOutside(-22.37, -62.5, stations);
    expect(near?.station.river).toBe('Pilcomayo');
    expect(near?.headline).toMatch(/Pilcomayo/);
    const far = classifyOutside(-22.35, -60.03, stations);
    expect(far?.kind).toBe('chaco');
    expect(far?.secondary?.station.river).toBe('Pilcomayo');
  });
  it('tendencia corta: necesita una lectura de hace 5 a 10 días', () => {
    expect(shortTrend([['2026-12-16', 5], ['2026-12-23', 5.5]])).toMatchObject({ word: 'subiendo', change: 0.5, days: 7 });
    expect(shortTrend([['2026-12-16', 5], ['2026-12-23', 5.02]])?.word).toBe('casi sin cambios');
    expect(shortTrend([['2026-12-01', 5], ['2026-12-23', 6]])).toBeNull();
    expect(trendText(null)).toMatch(/Sin datos/);
  });
});
