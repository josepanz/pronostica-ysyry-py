/**
 * Búsqueda de lugares de Paraguay SIN conexión (S27): departamento, distrito, ciudad, barrio o localidad, sobre el índice estático
 * `places/index.json` (OpenStreetMap, ODbL). Sin acentos ni mayúsculas, con tolerancia a una letra mal escrita.
 * El texto que escribís NO sale del navegador (a diferencia de la búsqueda de direcciones con Nominatim).
 */
import type { PlacesIndex } from '../contracts';

export type PlaceKind = 'departamento' | 'distrito' | 'ciudad' | 'barrio' | 'localidad';

export interface PlaceHit {
  name: string;
  kind: PlaceKind;
  department: string;
  lat: number;
  lon: number;
  /** [sur, oeste, norte, este] (solo departamentos y distritos). */
  bbox: [number, number, number, number] | null;
  score: number;
}

/** Minúsculas, sin acentos ni signos, espacios simples. «Ñeembucú» → «neembucu». */
export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .trim();
}

/** Distancia de edición acotada (corta si supera `max`). */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min((prev[j] as number) + 1, (cur[j - 1] as number) + 1, (prev[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length] as number;
}

/** Con el mismo nombre (Concepción, Pilar…) se prefiere la ciudad: es lo que casi siempre se busca; el departamento y el distrito siguen en la lista. */
const KIND_BONUS: Record<PlaceKind, number> = { ciudad: 6, departamento: 5, distrito: 4, barrio: 2, localidad: 0 };

interface Entry {
  key: string;
  words: string[];
  kind: PlaceKind;
  name: string;
  dept: string;
  deptKey: string;
  lat: number;
  lon: number;
  bbox: [number, number, number, number] | null;
}

export interface PlaceSearcher {
  search(query: string, limit?: number): PlaceHit[];
  size: number;
}

export function createPlaceSearcher(index: PlacesIndex): PlaceSearcher {
  const kinds = index.types as PlaceKind[];
  const entries: Entry[] = index.items.map((r) => {
    const name = r[0];
    const dept = index.departments[r[2]] ?? '';
    const key = normalize(name);
    return { key, words: key.split(' '), kind: kinds[r[1]] ?? 'localidad', name, dept, deptKey: normalize(dept), lat: r[3], lon: r[4], bbox: (r[5] as Entry['bbox'] | undefined) ?? null };
  });

  function score(e: Entry, q: string, qw: string[]): number {
    // Los tokens que coinciden con el departamento (p. ej. «pilar neembucu») no cuentan contra el nombre.
    let rest = qw;
    let deptHit = 0;
    if (qw.length > 1) {
      const dw = e.deptKey.split(' ');
      const kept = qw.filter((w) => !(w.length >= 3 && dw.some((d) => d.startsWith(w))));
      if (kept.length > 0 && kept.length < qw.length) {
        rest = kept;
        deptHit = 8;
      }
    }
    const rq = rest.join(' ');
    let s = 0;
    if (e.key === rq) s = 100;
    else if (e.key.startsWith(rq)) s = 80 - Math.min(10, e.key.length - rq.length);
    else if (rest.every((w) => e.words.some((x) => x.startsWith(w)))) s = 60;
    else if (rq.length >= 3 && e.key.includes(rq)) s = 40;
    else if (rq.length >= 4) {
      const tol = rq.length >= 8 ? 2 : 1;
      const d = editDistance(e.key, rq, tol);
      if (d <= tol) s = 30 - d * 5;
      else if (rest.length === e.words.length && rest.every((w, i) => editDistance(e.words[i] as string, w, w.length >= 7 ? 2 : 1) <= (w.length >= 7 ? 2 : 1))) s = 22;
    }
    if (s === 0) return 0;
    void q;
    return s + deptHit + KIND_BONUS[e.kind];
  }

  return {
    size: entries.length,
    search(query, limit = 8) {
      const q = normalize(query);
      if (q.length < 2) return [];
      const qw = q.split(' ');
      const hits: PlaceHit[] = [];
      for (const e of entries) {
        const s = score(e, q, qw);
        if (s > 0) hits.push({ name: e.name, kind: e.kind, department: e.dept, lat: e.lat, lon: e.lon, bbox: e.bbox, score: s });
      }
      hits.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'es'));
      return hits.slice(0, limit);
    },
  };
}

/** «Pilar · ciudad · Ñeembucú» (el departamento se omite si el lugar es el propio departamento). */
export function describeHit(h: PlaceHit): string {
  return h.kind === 'departamento' ? `${h.name} · departamento` : `${h.name} · ${h.kind}${h.department ? ` · ${h.department}` : ''}`;
}
