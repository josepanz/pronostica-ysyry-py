import { addDays, diffDays } from '../scenarios/trend';

export interface CitizenQuery {
  lat: number | null;
  lon: number | null;
  /** Fecha YYYY-MM-DD ya validada (no anterior a hoy). */
  date: string | null;
  name: string | null;
}

const num = (v: string | null, min: number, max: number): number | null => {
  if (v === null || v.trim() === '') return null;
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};

/** `?lat=…&lon=…&fecha=…&n=…`. Valores inválidos se descartan; fechas pasadas se llevan a hoy; tope un año. */
export function parseCitizenQuery(search: string, today: string): CitizenQuery {
  const q = new URLSearchParams(search);
  const lat = num(q.get('lat'), -90, 90);
  const lon = num(q.get('lon'), -180, 180);
  const f = q.get('fecha');
  let date: string | null = null;
  if (f && /^\d{4}-\d{2}-\d{2}$/.test(f) && !Number.isNaN(Date.parse(f))) {
    const d = diffDays(today, f);
    date = d < 0 ? today : d > 365 ? addDays(today, 365) : f;
  }
  const n = q.get('n')?.trim().slice(0, 30) || null;
  return { lat: lat !== null && lon !== null ? lat : null, lon: lat !== null && lon !== null ? lon : null, date, name: n };
}

export function serializeCitizenQuery(c: { lat?: number | null; lon?: number | null; date?: string | null; name?: string | null }): string {
  const q = new URLSearchParams();
  if (c.lat != null && c.lon != null) {
    q.set('lat', c.lat.toFixed(5));
    q.set('lon', c.lon.toFixed(5));
  }
  if (c.date) q.set('fecha', c.date);
  if (c.name) q.set('n', c.name);
  return q.toString();
}
