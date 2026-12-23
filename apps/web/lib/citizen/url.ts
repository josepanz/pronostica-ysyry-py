import { addDays } from '../scenarios/trend';
import { appendLocation, parseLocationQuery } from '../location/url';
import type { CitizenScenario } from './simple';
import { clampDate, isIsoDate, type DateRange } from './range';

export interface CitizenQuery {
  lat: number | null;
  lon: number | null;
  /** Rango «desde / hasta» ya validado (entre `min` —por defecto hoy— y un año adelante). null si el enlace no trae fechas. */
  range: DateRange | null;
  /** Fecha que se estaba mostrando (dentro del rango). null = «hasta». */
  shown: string | null;
  name: string | null;
  scenario: CitizenScenario;
}

/**
 * `?lat=…&lon=…&desde=…&hasta=…&fecha=…&caso=pesimista|ritmo&n=…`.
 * Compatibilidad: un enlace viejo con solo `fecha` equivale a desde = hoy, hasta = fecha.
 * Valores inválidos se descartan; las fechas se llevan a [min, hoy + 1 año]. `min` (S22) es la fecha más antigua con un nivel
 * usable (serie reconstruida); sin ella, hoy (como antes).
 * Un `fecha` suelta del pasado equivale a ese solo día.
 */
export function parseCitizenQuery(search: string, today: string, min: string = today): CitizenQuery {
  const q = new URLSearchParams(search);
  const loc = parseLocationQuery(search);
  const max = addDays(today, 365);
  const fix = (v: string | null): string | null => (isIsoDate(v) ? clampDate(v, min, max) : null);
  const desde = fix(q.get('desde'));
  const hasta = fix(q.get('hasta'));
  const fecha = fix(q.get('fecha'));
  let range: DateRange | null = null;
  if (desde || hasta) {
    const to = hasta ?? fecha ?? desde ?? today;
    const from = desde ?? today;
    range = to < from ? { from: to, to } : { from, to };
  } else if (fecha) {
    range = fecha < today ? { from: fecha, to: fecha } : { from: today, to: fecha };
  }
  let shown: string | null = null;
  if (range && fecha && (desde || hasta)) shown = clampDate(fecha, range.from, range.to);
  const n = q.get('n')?.trim().slice(0, 30) || null;
  return { lat: loc?.lat ?? null, lon: loc?.lon ?? null, range, shown, name: n, scenario: q.get('caso') === 'ritmo' ? 'ritmo' : q.get('caso') === 'pesimista' ? 'pesimista' : 'probable' };
}

export function serializeCitizenQuery(c: { lat?: number | null; lon?: number | null; range?: DateRange | null; shown?: string | null; name?: string | null; scenario?: CitizenScenario }): string {
  const q = new URLSearchParams();
  appendLocation(q, c.lat != null && c.lon != null ? { lat: c.lat, lon: c.lon } : null);
  if (c.range) {
    q.set('desde', c.range.from);
    q.set('hasta', c.range.to);
    if (c.shown && c.shown !== c.range.to) q.set('fecha', c.shown);
  }
  if (c.scenario && c.scenario !== 'probable') q.set('caso', c.scenario);
  if (c.name) q.set('n', c.name);
  return q.toString();
}
