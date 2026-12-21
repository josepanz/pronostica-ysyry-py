import { metersPerDegree } from './dem';

export type HydroKind = 'river' | 'stream' | 'canal' | 'drain' | 'ditch' | 'water' | 'culvert' | 'watercourse';
/** Polígonos administrativos/de gestión del MADES (SIAGUAPY): no son agua y nunca cuentan como «curso más cercano». */
export type BasinKind = 'cuenca' | 'unidad-hidrografica';

export interface HydroProps {
  id: string;
  kind: HydroKind | BasinKind;
  name?: string;
  /** Código de la fuente (cuencas: nivel otto más fino; unidades: número). */
  code?: string;
}
type Pos = readonly [number, number]; // [lon, lat]
export type HydroGeometry =
  | { type: 'LineString'; coordinates: Pos[] }
  | { type: 'MultiLineString'; coordinates: Pos[][] }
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
  culvert: 'alcantarilla',
  watercourse: 'curso de agua',
};

export function isBasinKind(k: string): k is BasinKind {
  return k === 'cuenca' || k === 'unidad-hidrografica';
}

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
  if (g.type === 'MultiLineString' || g.type === 'Polygon') return g.coordinates;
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
export function nearestWater(
  lat: number,
  lon: number,
  features: readonly HydroFeature[],
  opts: { namedOnly?: boolean } = {},
): NearestWater | null {
  const m = metersPerDegree(lat);
  let best: NearestWater | null = null;
  for (const f of features) {
    if (isBasinKind(f.properties.kind)) continue; // cuencas y unidades no son agua
    if (opts.namedOnly && !f.properties.name) continue;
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
          best = { meters: d, kind: f.properties.kind as HydroKind, name: f.properties.name ?? null, id: f.properties.id };
        }
      }
    }
  }
  return best;
}

function inRing(lat: number, lon: number, ring: readonly Pos[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Punto dentro de un Polygon/MultiPolygon (anillo exterior menos huecos). */
export function pointInGeometry(lat: number, lon: number, g: HydroGeometry): boolean {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polys.some((rings) => {
    const [outer, ...holes] = rings;
    return outer !== undefined && inRing(lat, lon, outer) && !holes.some((h) => inRing(lat, lon, h));
  });
}

export interface BasinHit {
  name: string;
  id: string;
  code: string | null;
}

/**
 * Polígono nombrado (cuenca o unidad hidrográfica) que contiene el punto. Con polígonos solapados (las cuencas MADES
 * repiten IDs) devuelve el primero con nombre; un polígono sin nombre no se publica como «cuenca desconocida».
 */
export function basinAt(lat: number, lon: number, features: readonly HydroFeature[]): BasinHit | null {
  for (const f of features) {
    if (!f.properties.name || !isBasinKind(f.properties.kind)) continue;
    if (pointInGeometry(lat, lon, f.geometry)) return { name: f.properties.name, id: f.properties.id, code: f.properties.code ?? null };
  }
  return null;
}
