/**
 * Calles con posible anegamiento por LLUVIA (S24), aparte del río.
 *
 * Regla: un tramo de calle (OSM) está «con posible anegamiento por lluvia» si sus dos extremos caen en una hondonada del relieve
 * (raster de S20, celda o vecina a ≤ 2 celdas ≈ 60 m) Y para la fecha elegida hay lluvia fuerte:
 *  - OBSERVADA (S23): hoy o ayer, la estación automática de la DMH más cercana (≤ 25 km) que transmita al día midió ≥ 20 mm (R20mm);
 *  - PRONOSTICADA (Open-Meteo, umbrales de `classifyRainDay`): el día es «fuerte» o «muy fuerte».
 * No modela el desagüe (la red pluvial oficial no es pública) ni la lluvia real en la calle: es susceptibilidad del relieve + lluvia fuerte.
 */
import type { RoadWay } from '../contracts';
import { RAIN_THRESHOLDS, classifyRainDay, type PlaceRainDay } from '../citizen/rain';
import type { NearbyChoice } from '../emas/nearby';
import { kmText } from '../emas/nearby';
import { pondingClassAt, type PondingRaster } from '../pluvial/raster';
import { addDays } from '../scenarios/trend';
import { distM, type LineFeature, type FloodedRoads } from './flooded';

export const PONDING_WINDOW_CELLS = 2;

export interface RainTrigger {
  kind: 'observed' | 'forecast';
  /** Frase para mostrar: de dónde sale la lluvia fuerte. */
  text: string;
}

/**
 * ¿Hay lluvia fuerte para `date`? Observada (hoy/ayer en la estación al día más cercana) tiene prioridad sobre el pronóstico.
 * `days`: pronóstico Open-Meteo del lugar (null si no cargó). Devuelve null si no hay lluvia fuerte o no hay dato: nunca se inventa.
 */
export function rainTrigger(date: string, today: string, emas: NearbyChoice | null, days: readonly PlaceRainDay[] | null): RainTrigger | null {
  const live = emas?.used?.live;
  if (live && emas?.used) {
    const mm = date === today ? live.today_mm : date === addDays(today, -1) ? live.yesterday_mm : null;
    if (mm !== null && mm !== undefined && mm >= RAIN_THRESHOLDS.heavyDayMm) {
      return { kind: 'observed', text: `la estación ${emas.used.station.name} de la DMH (a ${kmText(emas.used.km)}) midió ${Math.round(mm)} mm ${date === today ? 'hoy' : 'ayer'}` };
    }
  }
  const d = days?.find((x) => x.date === date);
  if (d) {
    const c = classifyRainDay(d);
    if (c === 'heavy' || c === 'very-heavy') return { kind: 'forecast', text: `se pronostica lluvia ${c === 'very-heavy' ? 'muy fuerte' : 'fuerte'} (Open-Meteo)` };
  }
  return null;
}

/** Clase máxima de hondonada (0/1/2) en la ventana de ±2 celdas de cada vértice, por calle. */
export function pondingPerVertex(ways: readonly RoadWay[], r: PondingRaster): Uint8Array[] {
  const stepLat = (r.bbox[3] - r.bbox[1]) / r.height;
  const stepLon = (r.bbox[2] - r.bbox[0]) / r.width;
  return ways.map((w) => {
    const out = new Uint8Array(w.p.length);
    w.p.forEach(([lon, lat], i) => {
      let best = 0;
      for (let dy = -PONDING_WINDOW_CELLS; dy <= PONDING_WINDOW_CELLS && best < 2; dy++) {
        for (let dx = -PONDING_WINDOW_CELLS; dx <= PONDING_WINDOW_CELLS && best < 2; dx++) {
          const c = pondingClassAt(r, lat + dy * stepLat, lon + dx * stepLon);
          if (c === 1 || c === 2) best = Math.max(best, c);
        }
      }
      out[i] = best;
    });
    return out;
  });
}

/** Corridas de tramos en hondonada (ambos extremos con clase ≥ 1). Los puentes no se marcan. */
export function pluvialRuns(w: RoadWay, pond: Uint8Array): { status: 'rain'; from: number; to: number }[] {
  if (w.b) return [];
  const out: { status: 'rain'; from: number; to: number }[] = [];
  let i = 0;
  while (i < w.p.length - 1) {
    if ((pond[i] ?? 0) > 0 && (pond[i + 1] ?? 0) > 0) {
      let j = i + 1;
      while (j < w.p.length - 1 && (pond[j + 1] ?? 0) > 0) j++;
      out.push({ status: 'rain', from: i, to: j });
      i = j;
    } else i++;
  }
  return out;
}

export function pluvialFeatures(ways: readonly RoadWay[], pond: readonly Uint8Array[]): FloodedRoads {
  const features: LineFeature[] = [];
  ways.forEach((w, wi) => {
    for (const r of pluvialRuns(w, pond[wi] as Uint8Array)) {
      features.push({ type: 'Feature', properties: { status: 'rain', name: w.n }, geometry: { type: 'LineString', coordinates: w.p.slice(r.from, r.to + 1) } });
    }
  });
  return { type: 'FeatureCollection', features };
}

/** Distancia mínima (m) de un punto a los vértices de tramos en hondonada: para pruebas y ordenar. */
export const nearestPondingVertexM = (w: RoadWay, pond: Uint8Array, lat: number, lon: number): number =>
  w.p.reduce((m, p, i) => ((pond[i] ?? 0) > 0 ? Math.min(m, distM(lat, lon, p[1], p[0])) : m), Infinity);
