import { describe, expect, it } from 'vitest';
import type { RoadWay } from '@/lib/contracts';
import type { PlaceRainDay } from '@/lib/citizen/rain';
import type { NearbyChoice } from '@/lib/emas/nearby';
import { nearbyRuns, roadsSentences } from '@/lib/roads/flooded';
import { pluvialFeatures, pluvialRuns, pondingPerVertex, rainTrigger } from '@/lib/roads/pluvial';
import type { PondingRaster } from '@/lib/pluvial/raster';

/** Raster 20×20 sobre [-57.51,-25.21]–[-57.49,-25.19]; una hondonada somera en las columnas 8–11, todas las filas. */
const raster: PondingRaster = { width: 20, height: 20, bbox: [-57.51, -25.21, -57.49, -25.19], nodata: 255, data: new Uint8Array(400).map((_, i) => (i % 20 >= 8 && i % 20 <= 11 ? 1 : 0)) };
const way = (p: [number, number][], over: Partial<RoadWay> = {}): RoadWay => ({ id: 1, n: 'Calle Baja', c: 6, b: 0, p, l: p.map(() => 700), ...over });
const lonAt = (col: number) => -57.51 + ((col + 0.5) / 20) * 0.02;

const emas = (todayMm: number | null, yesterdayMm: number | null, km = 5): NearbyChoice =>
  ({ used: { station: { name: 'Estación X' }, km, live: { today_mm: todayMm, yesterday_mm: yesterdayMm } }, closerStale: null }) as unknown as NearbyChoice;
const day = (date: string, mm: number, p = 80, h = 3): PlaceRainDay => ({ date, mm, probabilityPct: p, maxHourMm: h });

describe('lluvia fuerte para la fecha (observada o pronosticada)', () => {
  it('observada: hoy o ayer con ≥ 20 mm en la estación al día; con menos no dispara', () => {
    expect(rainTrigger('2026-12-23', '2026-12-23', emas(35, 0), null)?.kind).toBe('observed');
    expect(rainTrigger('2026-12-22', '2026-12-23', emas(0, 22), null)?.kind).toBe('observed');
    expect(rainTrigger('2026-12-23', '2026-12-23', emas(19.9, 40), null)).toBeNull();
    expect(rainTrigger('2026-12-21', '2026-12-23', emas(50, 50), null)).toBeNull(); // antes de ayer no hay dato diario en esta regla
    expect(rainTrigger('2026-12-23', '2026-12-23', emas(35, 0), null)?.text).toContain('Estación X');
  });
  it('pronosticada: día fuerte o muy fuerte según los umbrales existentes; ligera o poco probable no', () => {
    expect(rainTrigger('2026-12-25', '2026-12-23', null, [day('2026-12-25', 62)])?.kind).toBe('forecast');
    expect(rainTrigger('2026-12-25', '2026-12-23', null, [day('2026-12-25', 25)])?.text).toContain('fuerte');
    expect(rainTrigger('2026-12-25', '2026-12-23', null, [day('2026-12-25', 25, 30)])).toBeNull(); // probabilidad < 50 %
    expect(rainTrigger('2026-12-25', '2026-12-23', null, [day('2026-12-25', 5)])).toBeNull();
    expect(rainTrigger('2026-12-26', '2026-12-23', null, [day('2026-12-25', 62)])).toBeNull(); // otra fecha
  });
  it('sin dato no se inventa lluvia; lo observado tiene prioridad', () => {
    expect(rainTrigger('2026-12-23', '2026-12-23', null, null)).toBeNull();
    expect(rainTrigger('2026-12-23', '2026-12-23', emas(30, 0), [day('2026-12-23', 62)])?.kind).toBe('observed');
  });
});

describe('calles en hondonadas (anegamiento por lluvia, aparte del río)', () => {
  const inHollow = way([[lonAt(9), -25.2], [lonAt(10), -25.2], [lonAt(10), -25.2005]]);
  const dry = way([[lonAt(1), -25.2], [lonAt(2), -25.2]], { id: 2, n: 'Calle Alta' });
  const bridge = way([[lonAt(9), -25.2], [lonAt(10), -25.2]], { id: 3, n: 'Puente', b: 1 });
  const ways = [inHollow, dry, bridge];
  const pond = pondingPerVertex(ways, raster);
  it('un vértice cuenta si su celda o una vecina (≤ 2 celdas) es hondonada', () => {
    expect(Array.from(pond[0] as Uint8Array)).toEqual([1, 1, 1]);
    expect(Array.from(pond[1] as Uint8Array)).toEqual([0, 0]);
    const edge = pondingPerVertex([way([[lonAt(6), -25.2], [lonAt(5), -25.2]])], raster)[0] as Uint8Array;
    expect(Array.from(edge)).toEqual([1, 0]); // col 6 está a 2 celdas de la col 8; col 5 a 3
  });
  it('el tramo exige los dos extremos en hondonada; los puentes no se marcan', () => {
    expect(pluvialRuns(inHollow, pond[0] as Uint8Array)).toEqual([{ status: 'rain', from: 0, to: 2 }]);
    expect(pluvialRuns(dry, pond[1] as Uint8Array)).toEqual([]);
    expect(pluvialRuns(bridge, pond[2] as Uint8Array)).toEqual([]);
    const fc = pluvialFeatures(ways, pond);
    expect(fc.features).toHaveLength(1);
    expect(fc.features[0]?.properties).toEqual({ status: 'rain', name: 'Calle Baja' });
  });
  it('la lista del lugar marca «lluvia», con la distancia, y no mezcla lo del río', () => {
    const list = nearbyRuns(ways, ['a', 'b', 'c', 'd', 'e', 'f', 'residential'], -25.2, lonAt(9), 800, (w, i) => pluvialRuns(w, pond[i] as Uint8Array));
    expect(list.map((x) => [x.key, x.status])).toEqual([['Calle Baja', 'rain']]);
    const s = roadsSentences(list);
    expect(s.rain).toContain('Calle Baja');
    expect(s.probable).toBeNull();
    expect(s.possible).toBeNull();
  });
});
