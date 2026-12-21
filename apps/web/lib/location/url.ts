/** Parámetros de ubicación compartidos por TODAS las pantallas: `?lat=-25.28000&lon=-57.63000`. */
import type { LatLon } from './parse';

const num = (v: string | null, min: number, max: number): number | null => {
  if (v === null || v.trim() === '') return null;
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};

export function parseLocationQuery(search: string): LatLon | null {
  const q = new URLSearchParams(search);
  const lat = num(q.get('lat'), -90, 90);
  const lon = num(q.get('lon'), -180, 180);
  return lat !== null && lon !== null ? { lat, lon } : null;
}

export function appendLocation(q: URLSearchParams, p: LatLon | null | undefined): void {
  if (!p) return;
  q.set('lat', p.lat.toFixed(5));
  q.set('lon', p.lon.toFixed(5));
}

/** Enlace para compartir la ubicación en la pantalla actual (conserva el resto de los parámetros). */
export function shareLocationUrl(origin: string, pathname: string, search: string, p: LatLon): string {
  const q = new URLSearchParams(search);
  appendLocation(q, p);
  return `${origin}${pathname}?${q.toString()}`;
}
