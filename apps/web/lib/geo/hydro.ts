import { metersPerDegree } from './dem';

export type HydroKind = 'river' | 'stream' | 'canal' | 'drain' | 'ditch' | 'water';

export interface HydroProps {
  id: string;
  kind: HydroKind;
  name?: string;
}
type Pos = readonly [number, number]; // [lon, lat]
export type HydroGeometry =
  | { type: 'LineString'; coordinates: Pos[] }
  | { type: 'Polygon'; coordinates: Pos[][] }
  | { type: 'MultiPolygon'; coordinates: Pos[][][] };
export interface HydroFeature {
  type: 'Feature';
  properties: HydroProps;
  geometry: HydroGeometry;
}
export interface HydroCollection {
  type: 'FeatureCollection';
  features: HydroFeature[];
}

export const HYDRO_KIND_LABEL: Record<HydroKind, string> = {
  river: 'río',
  stream: 'arroyo',
  canal: 'canal',
  drain: 'drenaje',
  ditch: 'zanja',
  water: 'espejo de agua (borde)',
};

/** Distancia (m) de un punto a un segmento, en un plano local equirrectangular centrado en el punto. */
export function distanceToSegmentMeters(lat: number, lon: number, a: Pos, b: Pos): number {
  const m = metersPerDegree(lat);
  const ax = (a[0] - lon) * m.lon;
  const ay = (a[1] - lat) * m.lat;
  const bx = (b[0] - lon) * m.lon;
  const by = (b[1] - lat) * m.lat;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

function lines(g: HydroGeometry): Pos[][] {
  if (g.type === 'LineString') return [g.coordinates];
  if (g.type === 'Polygon') return g.coordinates;
  return g.coordinates.flat();
}

export interface NearestWater {
  meters: number;
  kind: HydroKind;
  name: string | null;
  id: string;
}

/**
 * Curso de agua más cercano (distancia al segmento más próximo; los polígonos de agua se miden por su borde).
 * Descarta rápido las entidades cuyo bbox ya está más lejos que la mejor distancia.
 */
export function nearestWater(lat: number, lon: number, features: readonly HydroFeature[]): NearestWater | null {
  const m = metersPerDegree(lat);
  let best: NearestWater | null = null;
  for (const f of features) {
    const parts = lines(f.geometry);
    if (best !== null) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const part of parts) {
        for (const [x, y] of part) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
      const dx = Math.max(minX - lon, 0, lon - maxX) * m.lon;
      const dy = Math.max(minY - lat, 0, lat - maxY) * m.lat;
      if (Math.hypot(dx, dy) >= best.meters) continue;
    }
    for (const part of parts) {
      for (let i = 1; i < part.length; i++) {
        const d = distanceToSegmentMeters(lat, lon, part[i - 1]!, part[i]!);
        if (best === null || d < best.meters) {
          best = { meters: d, kind: f.properties.kind, name: f.properties.name ?? null, id: f.properties.id };
        }
      }
    }
  }
  return best;
}
