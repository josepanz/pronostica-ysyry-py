import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { autoSeries, groupByAutoRiver, isStaleReading, nearestAuto, newerCompanion } from '@/lib/places/auto';
import { classifyOutside } from '@/lib/places/outside';
import { withApproxLocations } from '@/lib/places/rivers';
import { autoStationsSchema, seriesSchema, stationsSchema } from '@/lib/schemas';

const root = path.join(__dirname, '..', '..', '..', 'data', 'published', 'v1');
const read = (rel: string) => JSON.parse(readFileSync(path.join(root, rel), 'utf-8')) as unknown;
const autos = autoStationsSchema.parse(read('automaticas/stations.json')).stations;
const stations = withApproxLocations(stationsSchema.parse(read('stations.json')).stations);
// «hoy» fijo respecto de la primera lectura publicada del Jejuí: los datos se actualizan solos.
const jejui = autos.find((s) => s.id === 'dmh-auto-jejui-liberacion')!;
const today = jejui.latest!.date;
const out = (lat: number, lon: number) => classifyOutside(lat, lon, stations, 'x', autos, today);

describe('estaciones automáticas (S33), con los datos publicados', () => {
  it('Liberación usa la automática del Jejuí; sin automáticas queda como antes', () => {
    expect(out(-24.19, -56.43)?.auto?.station.id).toBe('dmh-auto-jejui-liberacion');
    expect(classifyOutside(-24.19, -56.43, stations)?.auto).toBeUndefined();
  });
  it('nunca elige una vencida ni una del río Paraguay', () => {
    expect(nearestAuto(autos, -24.9757, -57.2141, today)?.station.id).not.toBe('dmh-auto-naranjahai');
    expect(nearestAuto(autos, -26.183, -58.138, today)).toBeNull();
    expect(isStaleReading('2026-12-25', '2026-12-28')).toBe(true);
    expect(isStaleReading('2026-12-26', '2026-12-28')).toBe(false);
  });
  it('la compañera solo se muestra si es más nueva que la convencional', () => {
    const a = autos.find((s) => s.id === 'dmh-auto-pilar')!;
    expect(newerCompanion(autos, 'dmh-2000086255', '2000-01-01')?.id).toBe(a.id);
    expect(newerCompanion(autos, 'dmh-2000086255', a.latest!.date)).toBeNull();
  });
  it('la serie cumple el contrato del gráfico y se agrupa por río', () => {
    expect(() => seriesSchema.parse(autoSeries(jejui))).not.toThrow();
    expect(groupByAutoRiver(autos)[0]?.[0]).toBe('Jejuí');
  });
});
