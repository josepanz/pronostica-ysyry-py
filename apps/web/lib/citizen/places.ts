/** Lugares guardados: solo en localStorage del navegador; nunca se envían a un servidor. */
export const MAX_PLACES = 5;
export const STORAGE_KEY = 'pronostica-ysyry-py:lugares:v1';
export const NAME_MAX = 30;

export interface SavedPlace {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

export interface KeyValueStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

const valid = (p: unknown): p is SavedPlace => {
  if (typeof p !== 'object' || p === null) return false;
  const o = p as Record<string, unknown>;
  return (
    typeof o.id === 'string' &&
    typeof o.name === 'string' &&
    typeof o.lat === 'number' && Number.isFinite(o.lat) && Math.abs(o.lat) <= 90 &&
    typeof o.lon === 'number' && Number.isFinite(o.lon) && Math.abs(o.lon) <= 180
  );
};

/** Lugares guardados a partir del texto crudo del almacenamiento (descarta lo corrupto). */
export function parsePlaces(raw: string | null): SavedPlace[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(valid).slice(0, MAX_PLACES) : [];
  } catch {
    return [];
  }
}

export function loadPlaces(store: KeyValueStore | null): SavedPlace[] {
  if (!store) return [];
  try {
    return parsePlaces(store.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
}

/** true si se pudo guardar (puede fallar con modo privado o cuota llena). */
export function savePlaces(store: KeyValueStore | null, places: readonly SavedPlace[]): boolean {
  if (!store) return false;
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(places.slice(0, MAX_PLACES)));
    return true;
  } catch {
    return false;
  }
}

export type AddResult = { ok: true; places: SavedPlace[] } | { ok: false; reason: string };

export function addPlace(places: readonly SavedPlace[], name: string, lat: number, lon: number, id: string): AddResult {
  const clean = name.trim().replace(/\s+/g, ' ').slice(0, NAME_MAX);
  if (!clean) return { ok: false, reason: 'Poné un nombre, por ejemplo «Mi casa».' };
  if (places.length >= MAX_PLACES) return { ok: false, reason: `Podés guardar hasta ${MAX_PLACES} lugares. Quitá uno para agregar otro.` };
  if (places.some((p) => p.name.toLowerCase() === clean.toLowerCase())) return { ok: false, reason: 'Ya tenés un lugar con ese nombre.' };
  return { ok: true, places: [...places, { id, name: clean, lat, lon }] };
}

export const removePlace = (places: readonly SavedPlace[], id: string): SavedPlace[] => places.filter((p) => p.id !== id);

/** Dos puntos a menos de ~10 m se consideran el mismo lugar. */
export const samePlace = (a: { lat: number; lon: number }, b: { lat: number; lon: number }): boolean =>
  Math.abs(a.lat - b.lat) < 0.0001 && Math.abs(a.lon - b.lon) < 0.0001;
