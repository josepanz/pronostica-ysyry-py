/**
 * Ríos Paraná y Pilcomayo/Chaco (S29): ubicaciones aproximadas para estaciones DMH sin coordenadas publicadas, escala argentina
 * vecina (INA, con sus niveles de alerta/evacuación oficiales) y tendencia corta. No estima agua en ningún terreno.
 */
import type { Station, UpstreamStationSummary } from '../contracts';
import { haversineMeters } from '../geo/haversine';
import { addDays, diffDays } from '../scenarios/trend';

/** La DMH no publica coordenadas de estas estaciones: se usa el centro de la localidad homónima según OSM (places/index.json). */
export const APPROX_STATION_LOCATIONS: Readonly<Record<string, { lat: number; lon: number; place: string }>> = {
  'dmh-2000086253': { lat: -27.3344, lon: -57.6376, place: 'Cerrito (Ñeembucú)' },
  'dmh-2000086258': { lat: -27.2427, lon: -58.5417, place: 'Paso de Patria' },
  'dmh-2000086263': { lat: -27.3876, lon: -57.2871, place: 'Panchito López' },
  'dmh-2000086295': { lat: -27.3192, lon: -56.3323, place: 'San Cosme y Damián' },
  'dmh-2000086067': { lat: -22.3708, lon: -62.5163, place: 'Pozo Hondo' },
};

export const APPROX_NOTE = (place: string) => `Ubicación aproximada: la DMH no publica las coordenadas de la regla; se usa la localidad de ${place} (OpenStreetMap).`;

/** Copia de la lista con ubicación aproximada (marcada como tal) donde la fuente no la publica. No modifica las publicadas. */
export function withApproxLocations(stations: readonly Station[]): Station[] {
  return stations.map((s) => {
    const a = s.location ? undefined : APPROX_STATION_LOCATIONS[s.id];
    return a ? { ...s, location: { lat: a.lat, lon: a.lon, precision: 'approximate' as const, note: APPROX_NOTE(a.place) } } : s;
  });
}

/** Hasta esta distancia (km) una escala argentina se considera «enfrente o al lado» de la estación DMH. */
export const PAIR_MAX_KM = 40;

export function pairedGauge(station: Station, gauges: readonly UpstreamStationSummary[]): { gauge: UpstreamStationSummary; km: number } | null {
  if (!station.location) return null;
  let best: { gauge: UpstreamStationSummary; km: number } | null = null;
  for (const g of gauges) {
    if (g.river !== 'Paraná' || !g.location) continue;
    const km = haversineMeters(station.location.lat, station.location.lon, g.location.lat, g.location.lon) / 1000;
    if (km <= PAIR_MAX_KM && (!best || km < best.km)) best = { gauge: g, km };
  }
  return best;
}

export interface ShortTrend {
  /** Cambio en metros entre la última lectura y la de hace ≈ 7 días. */
  change: number;
  days: number;
  word: 'subiendo' | 'bajando' | 'casi sin cambios';
}

/** Menos de 5 cm en una semana es «casi sin cambios». Sin lectura de hace 5 a 10 días no se afirma nada. */
export function shortTrend(points: readonly (readonly [string, number])[]): ShortTrend | null {
  const last = points[points.length - 1];
  if (!last) return null;
  const target = addDays(last[0], -7);
  const prev = [...points]
    .filter(([d]) => diffDays(d, last[0]) >= 5 && diffDays(d, last[0]) <= 10)
    .sort((a, b) => Math.abs(diffDays(a[0], target)) - Math.abs(diffDays(b[0], target)))[0];
  if (!prev) return null;
  const change = Math.round((last[1] - prev[1]) * 100) / 100;
  return { change, days: diffDays(prev[0], last[0]), word: change > 0.05 ? 'subiendo' : change < -0.05 ? 'bajando' : 'casi sin cambios' };
}

export function trendText(t: ShortTrend | null): string {
  if (!t) return 'Sin datos suficientes para decir si sube o baja.';
  const cm = Math.round(Math.abs(t.change) * 100);
  return t.word === 'casi sin cambios' ? `Casi sin cambios en los últimos ${t.days} días.` : `Viene ${t.word}: ${cm} cm en los últimos ${t.days} días.`;
}
