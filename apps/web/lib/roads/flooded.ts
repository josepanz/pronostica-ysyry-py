/**
 * Calles y rutas probablemente anegadas (S24).
 *
 * Un vértice de calle (OSM, con el nivel de conexión del terreno publicado en `pilot-roads.json`) está con agua si ese nivel es
 * menor o igual a la cota del agua de su latitud: la MISMA tabla (`lut`) que dibuja el mapa y que usa el texto de cada lugar.
 * - «probable»: con el nivel más probable (el azul del mapa).
 * - «posible»: solo en el peor caso razonable (el rayado ámbar).
 * Un tramo está anegado si sus dos extremos lo están. Los puentes y túneles no se marcan.
 * Con celdas de 30 m no se resuelven cordones ni terraplenes angostos: es una orientación, no un parte de transitabilidad.
 */
import type { RoadWay } from '../contracts';
import { lutAt } from '../scenarios/waterParams';
import type { WaterParams } from '../scenarios/waterLayer';

export type FloodLut = Pick<WaterParams, 'lut' | 'lutSouth' | 'lutNorth'>;
export type RoadStatus = 'probable' | 'possible';

export interface LineFeature {
  type: 'Feature';
  properties: { status: RoadStatus | 'rain'; name: string };
  geometry: { type: 'LineString'; coordinates: [number, number][] };
}
export interface FloodedRoads {
  type: 'FeatureCollection';
  features: LineFeature[];
}

/** Estado de un vértice: 'probable' | 'possible' | null (sin agua o sin dato). */
export function vertexStatus(levelDm: number, lat: number, p: FloodLut): RoadStatus | null {
  if (levelDm < 0) return null;
  const level = levelDm / 10;
  const s = lutAt(p, lat);
  if (level <= s.central) return 'probable';
  return level <= s.worst ? 'possible' : null;
}

/** Corridas de tramos anegados de una calle: lista de [estado, índices de vértice consecutivos]. */
export function floodedRuns(w: RoadWay, p: FloodLut, includePossible: boolean): { status: RoadStatus; from: number; to: number }[] {
  if (w.b) return [];
  const st = w.p.map((pt, i) => {
    const s = vertexStatus(w.l[i] ?? -1, pt[1], p);
    return s === 'possible' && !includePossible ? null : s;
  });
  const out: { status: RoadStatus; from: number; to: number }[] = [];
  let i = 0;
  while (i < st.length - 1) {
    const a = st[i];
    const b = st[i + 1];
    if (!a || !b) {
      i++;
      continue;
    }
    const status: RoadStatus = a === 'probable' && b === 'probable' ? 'probable' : 'possible';
    let j = i + 1;
    while (j < st.length - 1) {
      const n1 = st[j];
      const n2 = st[j + 1];
      if (!n1 || !n2) break;
      const ns: RoadStatus = n1 === 'probable' && n2 === 'probable' ? 'probable' : 'possible';
      if (ns !== status) break;
      j++;
    }
    out.push({ status, from: i, to: j });
    i = j;
  }
  return out;
}

export function floodedFeatures(ways: readonly RoadWay[], p: FloodLut, includePossible: boolean): FloodedRoads {
  const features: LineFeature[] = [];
  for (const w of ways) {
    for (const r of floodedRuns(w, p, includePossible)) {
      features.push({ type: 'Feature', properties: { status: r.status, name: w.n }, geometry: { type: 'LineString', coordinates: w.p.slice(r.from, r.to + 1) } });
    }
  }
  return { type: 'FeatureCollection', features };
}

const M_PER_DEG_LAT = 110574;
const M_PER_DEG_LON_EQ = 111320;
export function distM(lat: number, lon: number, lat2: number, lon2: number): number {
  const dy = (lat2 - lat) * M_PER_DEG_LAT;
  const dx = (lon2 - lon) * M_PER_DEG_LON_EQ * Math.cos((((lat + lat2) / 2) * Math.PI) / 180);
  return Math.hypot(dx, dy);
}

export interface NearbyRoad {
  /** Clave de agrupación: el nombre, o «sin nombre (clase)». */
  key: string;
  name: string;
  /** Clase OSM en español («ruta», «avenida/calle principal», «calle»). */
  kind: string;
  /** 'probable' / 'possible': río. 'rain': posible anegamiento por lluvia (hondonada del relieve + lluvia fuerte), NO es el río. */
  status: RoadStatus | 'rain';
  distM: number;
  /** Aproximadamente cuántos metros de la calle quedan anegados dentro del radio. */
  lengthM: number;
  radarSeen?: boolean;
}

const KIND_LABEL: Record<string, string> = {
  motorway: 'autopista',
  trunk: 'ruta',
  primary: 'ruta o avenida principal',
  secondary: 'calle principal',
  tertiary: 'calle colectora',
  unclassified: 'camino',
  residential: 'calle',
  living_street: 'calle',
};
export const kindLabel = (cls: string): string => KIND_LABEL[cls] ?? 'calle';

/**
 * Calles con agua a menos de `radiusM` del lugar, agrupadas por nombre (una calle larga cuenta una vez; la peor condición gana).
 * `seenByRadar(way, from, to)` marca los tramos donde la última pasada del radar también vio agua (opcional).
 */
export function nearbyFlooded(
  ways: readonly RoadWay[],
  classes: readonly string[],
  lat: number,
  lon: number,
  radiusM: number,
  p: FloodLut,
  includePossible: boolean,
  seenByRadar?: (w: RoadWay, from: number, to: number) => boolean,
): NearbyRoad[] {
  return nearbyRuns(ways, classes, lat, lon, radiusM, (w) => floodedRuns(w, p, includePossible), seenByRadar);
}

/** Igual que `nearbyFlooded` pero con cualquier criterio de tramos anegados (`runsOf`): lo comparten el río y la lluvia. */
export function nearbyRuns(
  ways: readonly RoadWay[],
  classes: readonly string[],
  lat: number,
  lon: number,
  radiusM: number,
  runsOf: (w: RoadWay, index: number) => { status: RoadStatus | 'rain'; from: number; to: number }[],
  seenByRadar?: (w: RoadWay, from: number, to: number) => boolean,
): NearbyRoad[] {
  const degLat = radiusM / M_PER_DEG_LAT + 0.0006;
  const degLon = radiusM / (M_PER_DEG_LON_EQ * Math.cos((lat * Math.PI) / 180)) + 0.0006;
  const groups = new Map<string, NearbyRoad>();
  for (let wi = 0; wi < ways.length; wi++) {
    const w = ways[wi] as RoadWay;
    if (w.b) continue;
    // descarte rápido por caja
    let near = false;
    for (const pt of w.p) {
      if (Math.abs(pt[1] - lat) <= degLat && Math.abs(pt[0] - lon) <= degLon) {
        near = true;
        break;
      }
    }
    if (!near) continue;
    for (const r of runsOf(w, wi)) {
      let best = Infinity;
      let length = 0;
      for (let i = r.from; i <= r.to; i++) {
        const pt = w.p[i] as [number, number];
        const d = distM(lat, lon, pt[1], pt[0]);
        if (d <= radiusM) {
          best = Math.min(best, d);
          const nx = w.p[i + 1];
          if (i < r.to && nx) length += distM(pt[1], pt[0], nx[1], nx[0]);
        }
      }
      if (!Number.isFinite(best)) continue;
      const cls = classes[w.c] ?? 'residential';
      const kind = kindLabel(cls);
      const name = w.n || '';
      const key = name || `sin nombre (${kind})`;
      const radarSeen = seenByRadar ? seenByRadar(w, r.from, r.to) : false;
      const cur = groups.get(key);
      if (!cur) groups.set(key, { key, name, kind, status: r.status, distM: best, lengthM: length, radarSeen });
      else {
        cur.distM = Math.min(cur.distM, best);
        cur.lengthM += length;
        if (r.status === 'probable' || (r.status === 'possible' && cur.status === 'rain')) cur.status = r.status;
        cur.radarSeen = cur.radarSeen || radarSeen;
      }
    }
  }
  const rank = { probable: 0, possible: 1, rain: 2 } as const;
  return [...groups.values()].sort((a, b) => rank[a.status] - rank[b.status] || a.distM - b.distM);
}

const rd = (m: number) => (m < 100 ? 'a menos de 100 m' : m < 1000 ? `a unos ${Math.round(m / 50) * 50} m` : `a ${(m / 1000).toFixed(1).replace('.', ',')} km`);

/** «Calles cerca con agua: Av. X (a unos 300 m), …» — por separado lo probable y lo posible. */
export function roadsSentences(list: readonly NearbyRoad[], maxNames = 5): { probable: string | null; possible: string | null; rain: string | null } {
  const fmt = (xs: NearbyRoad[]): string => {
    const named = xs.filter((x) => x.name);
    const unnamed = xs.filter((x) => !x.name);
    const parts = named.slice(0, maxNames).map((x) => `${x.name} (${rd(x.distM)}${x.radarSeen ? ', el radar también vio agua' : ''})`);
    const rest = named.length - parts.length + (unnamed.length > 0 ? 1 : 0);
    if (unnamed.length > 0) parts.push(`${unnamed.length === 1 ? '1 tramo' : `${unnamed.length} tramos`} sin nombre en OSM (${rd(Math.min(...unnamed.map((u) => u.distM)))})`);
    else if (rest > 0) parts.push(`y ${rest} más`);
    return parts.join(', ');
  };
  const pr = list.filter((x) => x.status === 'probable');
  const po = list.filter((x) => x.status === 'possible');
  const ra = list.filter((x) => x.status === 'rain');
  return { probable: pr.length ? fmt(pr) : null, possible: po.length ? fmt(po) : null, rain: ra.length ? fmt(ra) : null };
}

/** Tramos con agua vistos por el radar: un vértice sobre una celda de agua observada (clase 1 o 2) en la pasada elegida. */
export function radarSeenFn(maskAt: (lat: number, lon: number) => boolean): (w: RoadWay, from: number, to: number) => boolean {
  return (w, from, to) => {
    for (let i = from; i <= to; i++) {
      const pt = w.p[i] as [number, number];
      if (maskAt(pt[1], pt[0])) return true;
    }
    return false;
  };
}
