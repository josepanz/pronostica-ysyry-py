import type { FreshnessStatus, Series, Station } from './contracts';

/** Estaciones del río Paraguay de aguas arriba (norte) a aguas abajo (sur), según el curso del río. */
export const PARAGUAY_RIVER_ORDER = [
  'Cáceres - Brasil', 'Puerto Ladario - Brasil', 'Puerto Murtinho - Brasil', 'Bahía Negra', 'Fuerte Olimpo', 'Isla Margarita',
  'Vallemi', 'Concepción', 'Puerto Antequera', 'Rosario', 'Asunción', 'Ita Enramada', 'Villeta', 'Alberdi', 'Pilar', 'Humaitá',
] as const;

const DAY_MS = 86_400_000;
/** Debajo de este cambio en 7 días se dice «estable» (3 cm: dentro del ruido de lectura de una escala). */
export const STABLE_BAND_M = 0.03;

export type Trend = 'up' | 'down' | 'flat';

export interface CityRow {
  id: string;
  name: string;
  abroad: boolean;
  latest: { date: string; value: number } | null;
  change7d: { delta: number; from: string } | null;
  trend: Trend | null;
  freshness: FreshnessStatus;
}

export function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Variación a 7 días SOLO si existe la lectura exacta de 7 días antes: no se interpola. */
export function change7d(series: Pick<Series, 'observations'> | null, latest: { date: string; value: number } | null): { delta: number; from: string } | null {
  if (!series || !latest) return null;
  const from = shiftDate(latest.date, -7);
  const prev = series.observations.find((o) => o.date === from);
  return prev ? { delta: Math.round((latest.value - prev.value) * 100) / 100, from } : null;
}

export function trendOf(delta: number): Trend {
  if (delta > STABLE_BAND_M) return 'up';
  if (delta < -STABLE_BAND_M) return 'down';
  return 'flat';
}

export function cityName(name: string): { name: string; abroad: boolean } {
  const abroad = / - Brasil$/.test(name);
  return { name: name.replace(/ - Brasil$/, ''), abroad };
}

export function buildCityRows(stations: readonly Station[], seriesById: Readonly<Record<string, Pick<Series, 'observations'> | null>>): CityRow[] {
  const rows: CityRow[] = [];
  for (const name of PARAGUAY_RIVER_ORDER) {
    const s = stations.find((x) => x.name === name && x.river === 'Paraguay');
    if (!s) continue;
    const change = change7d(seriesById[s.id] ?? null, s.latest);
    const c = cityName(s.name);
    rows.push({ id: s.id, name: c.name, abroad: c.abroad, latest: s.latest, change7d: change, trend: change ? trendOf(change.delta) : null, freshness: s.freshness.status });
  }
  return rows;
}
