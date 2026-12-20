import { describe, expect, it } from 'vitest';
import { formatDistance, haversineMeters, nearest } from '@/lib/geo/haversine';
import { distanceToSegmentMeters, nearestWater, type HydroFeature } from '@/lib/geo/hydro';
import {
  cellSizeMeters,
  findDemFile,
  hornSlopeDegrees,
  metersPerDegree,
  sampleDem,
  type RasterReader,
} from '@/lib/geo/dem';

describe('haversine', () => {
  it('0 para el mismo punto', () => {
    expect(haversineMeters(-25.28, -57.63, -25.28, -57.63)).toBe(0);
  });
  it('1° de latitud ≈ 111,2 km', () => {
    expect(haversineMeters(-25, -57, -26, -57)).toBeGreaterThan(111_000);
    expect(haversineMeters(-25, -57, -26, -57)).toBeLessThan(111_400);
  });
  it('Asunción–Encarnación ≈ 280–300 km', () => {
    const d = haversineMeters(-25.2867, -57.647, -27.33, -55.867) / 1000;
    expect(d).toBeGreaterThan(270);
    expect(d).toBeLessThan(310);
  });
  it('nearest y formato', () => {
    const items = [
      { id: 'a', lat: -25.3, lon: -57.6 },
      { id: 'b', lat: -27.3, lon: -55.8 },
    ];
    expect(nearest(-25.29, -57.64, items)?.item.id).toBe('a');
    expect(nearest(0, 0, [])).toBeNull();
    expect(formatDistance(420)).toBe('420 m');
    expect(formatDistance(4200)).toBe('4,2 km');
    expect(formatDistance(42_000)).toBe('42 km');
  });
});

describe('conversión arcsec → metros', () => {
  it('1" de latitud ≈ 30,8 m y de longitud ≈ 28 m en lat -25', () => {
    const m = metersPerDegree(-25);
    expect(m.lat / 3600).toBeGreaterThan(30.7);
    expect(m.lat / 3600).toBeLessThan(30.85);
    expect(m.lon / 3600).toBeGreaterThan(27.9);
    expect(m.lon / 3600).toBeLessThan(28.1);
  });
});

describe('pendiente de Horn', () => {
  it('terreno plano = 0°', () => {
    expect(hornSlopeDegrees([5, 5, 5, 5, 5, 5, 5, 5, 5], 30, 30, null)).toBeCloseTo(0, 10);
  });
  it('rampa de 1 m por celda hacia el este con celda de 30 m ≈ atan(1/30)', () => {
    const w = [0, 1, 2, 0, 1, 2, 0, 1, 2];
    expect(hornSlopeDegrees(w, 30, 30, null)).toBeCloseTo((Math.atan(1 / 30) * 180) / Math.PI, 8);
  });
  it('rampa hacia el norte (filas de arriba más altas)', () => {
    const w = [2, 2, 2, 1, 1, 1, 0, 0, 0];
    expect(hornSlopeDegrees(w, 30, 30, null)).toBeCloseTo((Math.atan(1 / 30) * 180) / Math.PI, 8);
  });
  it('45° cuando el desnivel iguala la celda', () => {
    expect(hornSlopeDegrees([0, 30, 60, 0, 30, 60, 0, 30, 60], 30, 30, null)).toBeCloseTo(45, 8);
  });
  it('nodata o NaN → null', () => {
    expect(hornSlopeDegrees([0, 1, 2, 0, -9999, 2, 0, 1, 2], 30, 30, -9999)).toBeNull();
    expect(hornSlopeDegrees([0, 1, 2, 0, NaN, 2, 0, 1, 2], 30, 30, null)).toBeNull();
  });
});

/** Raster sintético en memoria: elevación = base + stepPerCol * col. */
function syntheticReader(opts: { nodataAt?: [number, number]; step?: number } = {}): RasterReader {
  const width = 11;
  const height = 11;
  const step = opts.step ?? 3;
  const value = (c: number, r: number): number =>
    opts.nodataAt && opts.nodataAt[0] === c && opts.nodataAt[1] === r ? -32768 : 100.4 + step * c;
  return {
    width,
    height,
    bbox: [-58, -26, -58 + (11 * 1) / 3600, -26 + (11 * 1) / 3600],
    nodata: -32768,
    async readWindow(x0, y0, x1, y1) {
      const out: number[] = [];
      for (let r = y0; r < y1; r++) for (let c = x0; c < x1; c++) out.push(value(c, r));
      return out;
    },
  };
}

describe('sampleDem', () => {
  it('fuera del bbox', async () => {
    expect(await sampleDem(syntheticReader(), -20, -50)).toEqual({ status: 'outside' });
  });
  it('elevación redondeada a 1 m y pendiente entera', async () => {
    const reader = syntheticReader({ step: 3 });
    const mid = -26 + (5.5 / 3600) * 1; // fila 5 desde abajo → fila 5 desde arriba
    const lon = -58 + 5.5 / 3600;
    const s = await sampleDem(reader, mid, lon);
    expect(s.status).toBe('ok');
    if (s.status === 'ok') {
      expect(s.pixel.col).toBe(5);
      expect(s.elevationM).toBe(Math.round(100.4 + 3 * 5));
      const { dx } = cellSizeMeters(reader.bbox, reader.width, reader.height, mid);
      expect(s.slopeDeg).toBe(Math.round((Math.atan(3 / dx) * 180) / Math.PI));
    }
  });
  it('borde del recorte: elevación sí, pendiente null con nota', async () => {
    const s = await sampleDem(syntheticReader(), -26 + 5.5 / 3600, -58 + 0.1 / 3600);
    expect(s.status === 'ok' && s.slopeDeg).toBeNull();
    expect(s.status === 'ok' && s.slopeNote).toMatch(/borde/);
  });
  it('celda central nodata', async () => {
    const reader = syntheticReader({ nodataAt: [5, 5] });
    expect(await sampleDem(reader, -26 + 5.5 / 3600, -58 + 5.5 / 3600)).toEqual({ status: 'nodata' });
  });
  it('vecino nodata: elevación sí, pendiente null', async () => {
    const reader = syntheticReader({ nodataAt: [6, 5] });
    const s = await sampleDem(reader, -26 + 5.5 / 3600, -58 + 5.5 / 3600);
    expect(s.status).toBe('ok');
    expect(s.status === 'ok' && s.slopeDeg).toBeNull();
  });
  it('findDemFile elige por bbox', () => {
    const f = { path: 'a', bbox: [0, 0, 1, 1] as [number, number, number, number], source_tiles: [], sha256: '', width: 1, height: 1 };
    expect(findDemFile([f], 0.5, 0.5)).toBe(f);
    expect(findDemFile([f], 2, 2)).toBeUndefined();
  });
});

describe('hidrografía: distancia punto-segmento', () => {
  const A: [number, number] = [-57.0, -25.0];
  const B: [number, number] = [-56.99, -25.0]; // segmento E-O de ~1,0 km
  it('0 sobre el segmento y en los extremos', () => {
    expect(distanceToSegmentMeters(-25.0, -56.995, A, B)).toBeLessThan(0.01);
    expect(distanceToSegmentMeters(-25.0, -57.0, A, B)).toBeLessThan(0.01);
  });
  it('perpendicular: 0,001° de latitud ≈ 110,6 m', () => {
    const d = distanceToSegmentMeters(-25.001, -56.995, A, B);
    expect(d).toBeGreaterThan(110);
    expect(d).toBeLessThan(111.5);
  });
  it('más allá del extremo usa la distancia al extremo (clamp)', () => {
    const d = distanceToSegmentMeters(-25.0, -57.01, A, B);
    expect(d).toBeCloseTo(haversineMeters(-25.0, -57.01, -25.0, -57.0), -1);
  });
  it('segmento degenerado = distancia al punto', () => {
    expect(distanceToSegmentMeters(-25.001, -57.0, A, A)).toBeGreaterThan(110);
  });
});

describe('hidrografía: curso de agua más cercano', () => {
  const f = (id: string, kind: HydroFeature['properties']['kind'], name: string | undefined, geometry: HydroFeature['geometry']): HydroFeature => ({
    type: 'Feature',
    properties: { id, kind, ...(name ? { name } : {}) },
    geometry,
  });
  const features: HydroFeature[] = [
    f('way/1', 'stream', 'Arroyo A', { type: 'LineString', coordinates: [[-57.0, -25.0], [-56.99, -25.0]] }),
    f('way/2', 'river', undefined, { type: 'LineString', coordinates: [[-57.0, -25.01], [-56.99, -25.01]] }),
    f('way/3', 'water', 'Laguna L', { type: 'Polygon', coordinates: [[[-57.1, -25.1], [-57.09, -25.1], [-57.09, -25.09], [-57.1, -25.1]]] }),
  ];
  it('elige el más cercano con tipo y nombre', () => {
    const n = nearestWater(-25.002, -56.995, features);
    expect(n?.id).toBe('way/1');
    expect(n?.kind).toBe('stream');
    expect(n?.name).toBe('Arroyo A');
    expect(n?.meters).toBeGreaterThan(220);
    expect(n?.meters).toBeLessThan(223);
  });
  it('sin nombre → null; polígonos se miden por el borde', () => {
    expect(nearestWater(-25.0095, -56.995, features)?.name).toBeNull();
    const n = nearestWater(-25.0951, -57.095, features); // dentro de la laguna, cerca del borde sur
    expect(n?.id).toBe('way/3');
    expect(n?.name).toBe('Laguna L');
  });
  it('lista vacía → null; el descarte por bbox no cambia el resultado', () => {
    expect(nearestWater(-25, -57, [])).toBeNull();
    const many = [...features, ...Array.from({ length: 50 }, (_, i) =>
      f(`way/x${i}`, 'ditch', undefined, { type: 'LineString', coordinates: [[-56.0 + i * 0.01, -24.0], [-55.9 + i * 0.01, -24.0]] }))];
    expect(nearestWater(-25.002, -56.995, many)?.id).toBe('way/1');
  });
});
