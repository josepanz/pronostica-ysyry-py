/** Búsqueda de lugares de referencia por nombre (S28): sin acentos ni mayúsculas, todas las palabras, orden simple. */
import type { PoiData } from '../contracts';

export interface PoiResult {
  name: string;
  category: string;
  /** «Barrio, Ciudad» más cercanos (aproximado); '' si no hay. */
  locality: string;
  lat: number;
  lon: number;
}

export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .trim();
}

const STOP = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'en', 'y']);
export const MIN_QUERY = 3;

interface Indexed {
  name: string;
  rest: string;
}
const cache = new WeakMap<PoiData, Indexed[]>();

function index(data: PoiData): Indexed[] {
  let idx = cache.get(data);
  if (!idx) {
    idx = data.points.map((p) => ({
      name: normalize(`${p[0]} ${p[5]}`),
      rest: normalize(`${data.categories[p[1]]?.label ?? ''} ${p[4] >= 0 ? (data.localities[p[4]] ?? '') : ''}`),
    }));
    cache.set(data, idx);
  }
  return idx;
}

/** Ordena: nombre que empieza con la consulta, luego palabras en el nombre, luego en el tipo o la localidad. */
export function searchPoi(data: PoiData, query: string, limit = 8): PoiResult[] {
  const q = normalize(query);
  if (q.length < MIN_QUERY) return [];
  const words = q.split(' ').filter((w) => !STOP.has(w));
  if (!words.length) return [];
  const idx = index(data);
  const hits: { i: number; score: number }[] = [];
  for (let i = 0; i < idx.length; i++) {
    const { name, rest } = idx[i] as Indexed;
    let score = 0;
    let inName = 0;
    let ok = true;
    for (const w of words) {
      const n = ` ${name}`.indexOf(` ${w}`);
      if (n >= 0) {
        score += n === 0 ? 30 : 20;
        inName++;
      } else if (name.includes(w)) {
        score += 10;
        inName++;
      } else if (rest.includes(w)) score += 4;
      else {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    if (name.startsWith(q)) score += 50;
    else if (!inName) score -= 10;
    hits.push({ i, score });
  }
  hits.sort((a, b) => b.score - a.score || (idx[a.i] as Indexed).name.length - (idx[b.i] as Indexed).name.length || a.i - b.i);
  return hits.slice(0, limit).map(({ i }) => {
    const p = data.points[i]!;
    return { name: p[0], category: data.categories[p[1]]?.label ?? '', locality: p[4] >= 0 ? (data.localities[p[4]] ?? '') : '', lon: p[2], lat: p[3] };
  });
}
