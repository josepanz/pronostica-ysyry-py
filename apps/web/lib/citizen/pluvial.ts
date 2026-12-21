/**
 * Aviso de anegamiento por lluvia (S20), SEPARADO del riesgo del río.
 * Regla: el lugar está dentro de una hondonada del DSM (o a ≤ 2 celdas ≈ 60 m) Y se pronostica lluvia fuerte (umbrales en rain.ts).
 * Es un indicador de susceptibilidad: no modela la red pluvial (no es pública) y el DSM incluye edificios y árboles.
 */
import { fromArrayBuffer } from 'geotiff';
import type { PluvialManifest } from '../contracts';
import { dataUrl } from '../config';
import { classifyRainDay, type PlaceRainDay, type RainLevel } from './rain';

export type PondingClass = 0 | 1 | 2;
export interface PlacePonding {
  /** Clase de la celda del lugar. */
  here: PondingClass;
  /** Clase máxima en la ventana de 5×5 celdas alrededor (≈ 60 m). */
  near: PondingClass;
}
export type PondingResult = { status: 'ok'; ponding: PlacePonding } | { status: 'outside' } | { status: 'nodata' } | { status: 'error'; message: string };

export const PLUVIAL_NOTE =
  'Esto es solo un indicador de terreno bajo: el relieve del mapa (que incluye edificios y árboles) forma una hondonada donde el agua de lluvia podría juntarse. No sabemos si hay desagüe: la red pluvial oficial (municipalidad, ESSAP, MOPC) no es pública y no está modelada.';

const WINDOW_RADIUS = 2;

const images = new Map<string, Promise<Awaited<ReturnType<Awaited<ReturnType<typeof fromArrayBuffer>>['getImage']>>>>();

async function open(path: string) {
  let p = images.get(path);
  if (!p) {
    p = (async () => {
      const res = await fetch(dataUrl(path));
      if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
      return (await fromArrayBuffer(await res.arrayBuffer())).getImage();
    })();
    images.set(path, p);
    p.catch(() => images.delete(path));
  }
  return p;
}

/** Lee la clase de hondonada en el lugar y su entorno inmediato. */
export async function pondingAt(m: PluvialManifest, lat: number, lon: number): Promise<PondingResult> {
  const [w, s, e, n] = m.bbox;
  if (lon < w || lon > e || lat < s || lat > n) return { status: 'outside' };
  const col = Math.min(m.width - 1, Math.floor(((lon - w) / (e - w)) * m.width));
  const row = Math.min(m.height - 1, Math.floor(((n - lat) / (n - s)) * m.height));
  try {
    const image = await open(m.file.path);
    const x0 = Math.max(0, col - WINDOW_RADIUS);
    const y0 = Math.max(0, row - WINDOW_RADIUS);
    const x1 = Math.min(m.width, col + WINDOW_RADIUS + 1);
    const y1 = Math.min(m.height, row + WINDOW_RADIUS + 1);
    const win = (await image.readRasters({ window: [x0, y0, x1, y1], samples: [0], interleave: true })) as unknown as ArrayLike<number>;
    return summarizePonding(Array.from(win), x1 - x0, col - x0, row - y0, m.nodata);
  } catch (err) {
    return { status: 'error', message: err instanceof Error ? err.message : 'No se pudo leer la capa de hondonadas.' };
  }
}

/** Resume una ventana de clases (fila a fila): clase de la celda central y máxima del entorno. */
export function summarizePonding(values: readonly number[], width: number, cx: number, cy: number, nodata: number): PondingResult {
  const here = values[cy * width + cx];
  if (here === undefined || here === nodata) return { status: 'nodata' };
  let near = 0;
  for (const v of values) if (v !== nodata && v > near) near = v;
  const cls = (v: number): PondingClass => (v >= 2 ? 2 : v >= 1 ? 1 : 0);
  return { status: 'ok', ponding: { here: cls(here), near: cls(near) } };
}

export type PluvialLevel = 'none' | 'watch' | 'warning';

export interface PluvialAssessment {
  level: PluvialLevel;
  /** Peor lluvia del rango considerado. */
  rain: RainLevel;
  where: 'here' | 'near' | null;
  text: string;
}

/**
 * Evalúa el aviso con los días de lluvia pronosticados.
 * 'warning': hondonada en el lugar y lluvia muy fuerte (≥ 50 mm) o fuerte en una hondonada profunda; 'watch': hondonada en el lugar o cerca y lluvia fuerte.
 */
export function assessPluvial(p: PlacePonding | null, days: readonly PlaceRainDay[]): PluvialAssessment {
  const rank: Record<RainLevel, number> = { none: 0, light: 1, heavy: 2, 'very-heavy': 3 };
  let rain: RainLevel = 'none';
  for (const d of days) {
    const c = classifyRainDay(d);
    if (rank[c] > rank[rain]) rain = c;
  }
  if (!p || p.near === 0) return { level: 'none', rain, where: null, text: 'El lugar no está en una hondonada del relieve ni cerca de una.' };
  const where = p.here > 0 ? 'here' : 'near';
  const heavy = rank[rain] >= 2;
  if (!heavy) return { level: 'none', rain, where, text: 'Hay terreno bajo en este lugar o cerca, pero no se pronostica lluvia fuerte en esas fechas.' };
  const level: PluvialLevel = (where === 'here' && (rain === 'very-heavy' || p.here === 2)) ? 'warning' : 'watch';
  const place = where === 'here' ? 'el lugar está en una hondonada del relieve' : 'hay una hondonada del relieve a menos de 60 m';
  return {
    level,
    rain,
    where,
    text: `Riesgo de anegamiento por lluvia: ${place} y se pronostica lluvia ${rain === 'very-heavy' ? 'muy fuerte' : 'fuerte'}. Las calles y el terreno bajo se podrían llenar de agua aunque el río no llegue.`,
  };
}
