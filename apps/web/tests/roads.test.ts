import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { RoadWay } from '@/lib/contracts';
import { floodedFeatures, floodedRuns, nearbyFlooded, roadsSentences, vertexStatus, type FloodLut } from '@/lib/roads/flooded';
import { LUT_N } from '@/lib/scenarios/waterLayer';
import { pilotRoadsSchema, scenarioManifestSchema, waterProfileSchema } from '@/lib/schemas';

/** Tabla plana: central 62 m, peor caso 63 m, en todas las latitudes. */
const lut = (central: number, worst: number): FloodLut => {
  const a = new Float32Array(LUT_N * 4);
  for (let k = 0; k < LUT_N; k++) {
    a[k * 4] = central;
    a[k * 4 + 1] = worst;
    a[k * 4 + 2] = -1e4;
  }
  return { lut: a, lutSouth: -25.4, lutNorth: -25.05 };
};
const P = lut(62, 63);

const way = (over: Partial<RoadWay> & Pick<RoadWay, 'p' | 'l'>): RoadWay => ({ id: 1, n: 'Av. Prueba', c: 4, b: 0, ...over });
const line = (levels: number[], lon = -57.5): [number, number][] => levels.map((_, i) => [lon, -25.2 + i * 0.0005]);

describe('calles anegadas (S24)', () => {
  it('un vértice está con agua si su nivel de conexión es ≤ la cota central (probable) o ≤ el peor caso (posible)', () => {
    expect(vertexStatus(619, -25.2, P)).toBe('probable'); // 61,9 m
    expect(vertexStatus(620, -25.2, P)).toBe('probable'); // justo en la cota
    expect(vertexStatus(625, -25.2, P)).toBe('possible');
    expect(vertexStatus(631, -25.2, P)).toBeNull();
    expect(vertexStatus(-1, -25.2, P)).toBeNull(); // sin dato
  });
  it('un tramo está anegado si sus dos extremos lo están; una corrida seguida se junta en una sola línea', () => {
    const w = way({ p: line([0, 0, 0, 0, 0, 0]), l: [650, 610, 600, 615, 640, 640] });
    const runs = floodedRuns(w, P, true);
    expect(runs).toEqual([{ status: 'probable', from: 1, to: 3 }]);
  });
  it('el tramo que une un vértice probable con uno solo posible es «posible»', () => {
    const w = way({ p: line([0, 0, 0]), l: [610, 625, 700] });
    expect(floodedRuns(w, P, true)).toEqual([{ status: 'possible', from: 0, to: 1 }]);
    expect(floodedRuns(w, P, false)).toEqual([]); // peor caso apagado: no se marca
  });
  it('los puentes y túneles nunca se marcan', () => {
    const w = way({ b: 1, p: line([0, 0, 0]), l: [500, 500, 500] });
    expect(floodedRuns(w, P, true)).toEqual([]);
  });
  it('genera features GeoJSON con el estado y el nombre', () => {
    const w = way({ p: line([0, 0, 0]), l: [600, 600, 600] });
    const fc = floodedFeatures([w], P, true);
    expect(fc.features).toHaveLength(1);
    expect(fc.features[0]?.properties).toEqual({ status: 'probable', name: 'Av. Prueba' });
    expect(fc.features[0]?.geometry.coordinates).toHaveLength(3);
  });
  it('lista las calles cerca (≤ radio), agrupadas por nombre, lo probable antes que lo posible, con la distancia', () => {
    const near = way({ id: 1, n: 'Av. Cercana', p: line([0, 0, 0]), l: [600, 600, 600] });
    const nearSameName = way({ id: 2, n: 'Av. Cercana', p: line([0, 0, 0], -57.5003), l: [600, 600, 600] });
    const maybe = way({ id: 3, n: 'Calle Posible', p: line([0, 0, 0], -57.499), l: [625, 625, 625] });
    const far = way({ id: 4, n: 'Calle Lejana', p: line([0, 0, 0], -57.4), l: [600, 600, 600] });
    const noName = way({ id: 5, n: '', c: 6, p: line([0, 0, 0], -57.4995), l: [600, 600, 600] });
    const dry = way({ id: 6, n: 'Calle Seca', p: line([0, 0, 0], -57.5005), l: [700, 700, 700] });
    const bridge = way({ id: 7, n: 'Puente', b: 1, p: line([0, 0, 0], -57.5001), l: [500, 500, 500] });
    const res = nearbyFlooded([near, nearSameName, maybe, far, noName, dry, bridge], ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential'], -25.2, -57.5, 800, P, true);
    expect(res.map((r) => r.key)).toEqual(['Av. Cercana', 'sin nombre (calle)', 'Calle Posible']);
    expect(res[0]?.status).toBe('probable');
    expect(res[2]?.status).toBe('possible');
    const s = roadsSentences(res);
    expect(s.probable).toContain('Av. Cercana');
    expect(s.probable).toContain('sin nombre');
    expect(s.possible).toContain('Calle Posible');
    expect(`${s.probable} ${s.possible}`).not.toContain('Calle Lejana');
    expect(`${s.probable} ${s.possible}`).not.toContain('Calle Seca');
  });
  it('sin calles con agua cerca no inventa ninguna', () => {
    const dry = way({ p: line([0, 0, 0]), l: [700, 700, 700] });
    const res = nearbyFlooded([dry], ['residential'], -25.2, -57.5, 800, P, true);
    expect(res).toEqual([]);
    expect(roadsSentences(res)).toEqual({ probable: null, possible: null, rain: null });
  });
});

describe('datos publicados de S24 cumplen los contratos de la web', () => {
  const pub = path.join(__dirname, '..', '..', '..', 'data', 'published', 'v1');
  const read = (p: string) => JSON.parse(readFileSync(path.join(pub, p), 'utf8'));
  it('manifest de escenarios (con terreno y calibración), perfil del agua y calles', () => {
    expect(scenarioManifestSchema.safeParse(read('scenarios/manifest.json')).success).toBe(true);
    expect(waterProfileSchema.safeParse(read('scenarios/water-profile.json')).success).toBe(true);
    expect(pilotRoadsSchema.safeParse(read('roads/pilot-roads.json')).success).toBe(true);
  });
  it('el nivel de conexión de las calles viene del mismo raster que el escenario', () => {
    const m = read('scenarios/manifest.json');
    const r = read('roads/pilot-roads.json');
    expect(r.terrain_sha256).toBe(m.file.sha256);
  });
});
