/**
 * Estaciones automáticas de nivel de la DMH (S33). No tienen cero de escala ni niveles de alerta: solo sirven para decir
 * cuánto marca, si sube o baja y de qué fecha es. Nunca dan un veredicto sobre el agua en un lugar.
 */
import type { AutoStation, Series } from '../contracts';
import { haversineMeters } from '../geo/haversine';
import { addDays, diffDays } from '../scenarios/trend';

export const AUTO_STALE_DAYS = 2;
/** Más lejos que esto (km) una automática no se ofrece como referencia del lugar. */
export const NEAR_AUTO_KM = 100;

export const isStaleReading = (date: string | null | undefined, today: string): boolean => !date || diffDays(date, today) > AUTO_STALE_DAYS;

export const riverLabel = (river: string): string => (river.startsWith('Lago') ? river : `Río ${river}`);

export function changeText(cm: number | null): string {
  if (cm === null) return 'sin dato de variación';
  if (cm === 0) return 'sin cambio en el día';
  return `${cm > 0 ? 'subió' : 'bajó'} ${Math.abs(cm)} cm en el día`;
}

export const statusText = (s: AutoStation, today: string): string => {
  if (s.status === 'maintenance') return 'En mantenimiento';
  if (!s.latest) return 'Sin lectura';
  return isStaleReading(s.latest.date, today) ? 'Desactualizada' : 'Al día';
};

/**
 * Automática con lectura vigente más cercana, de un río que no sea el Paraguay (sobre el Paraguay se usan las convencionales,
 * que tienen cero y serie larga).
 */
export function nearestAuto(autos: readonly AutoStation[], lat: number, lon: number, today: string): { station: AutoStation; km: number } | null {
  let best: { station: AutoStation; km: number } | null = null;
  for (const s of autos) {
    if (s.river === 'Paraguay' || !s.latest || isStaleReading(s.latest.date, today)) continue;
    const km = haversineMeters(lat, lon, s.location.lat, s.location.lon) / 1000;
    if (km <= NEAR_AUTO_KM && (!best || km < best.km)) best = { station: s, km };
  }
  return best;
}

/** Lectura automática de la misma ciudad, solo si es de una fecha posterior a la convencional. Puede diferir: no la reemplaza. */
export function newerCompanion(autos: readonly AutoStation[], stationId: string, conventionalDate: string | null | undefined): AutoStation | null {
  const a = autos.find((s) => s.companion_station_id === stationId);
  return a?.latest && (!conventionalDate || a.latest.date > conventionalDate) ? a : null;
}

export const COMPANION_NOTE = 'Es otro aparato de la DMH: puede no coincidir con la escala convencional y no se usa en los cálculos.';

/** La serie acumulada con la forma que dibuja el gráfico de las estaciones. */
export function autoSeries(s: AutoStation): Series {
  const gaps: Series['gaps'] = [];
  s.observations.forEach((o, i) => {
    const prev = s.observations[i - 1];
    if (prev && diffDays(prev.date, o.date) > 1) gaps.push({ from: addDays(prev.date, 1), to: addDays(o.date, -1) });
  });
  return {
    station_id: s.id,
    unit: 'm',
    time_resolution: 'P1D',
    timezone_original: 'America/Asuncion',
    observations: s.observations.map((o) => ({ date: o.date, value: o.value, quality: 'raw', source_dataset: 'dmh-nivel-automatica', raw_value: `${o.value} m`, first_seen_at: o.first_seen_at })),
    gaps,
    revisions: [],
  };
}

export const AUTO_RIVER_ORDER = ['Jejuí', 'Aguaray', 'Ypané', 'Tebicuary', 'Lago Ypacaraí', 'Yukyry', 'Yhaguy', 'Paraguay'];

export function groupByAutoRiver(autos: readonly AutoStation[]): [string, AutoStation[]][] {
  const rank = (r: string) => (AUTO_RIVER_ORDER.indexOf(r) + 1 || AUTO_RIVER_ORDER.length + 1);
  return [...new Set(autos.map((s) => s.river))].sort((a, b) => rank(a) - rank(b)).map((r) => [r, autos.filter((s) => s.river === r)]);
}
