import type { RainSeries, Series } from './contracts';

/** Estaciones cuyo punto cae dentro del área de lluvia publicada (bbox piloto). */
export const STATION_RAIN_AREA: Record<string, string> = { 'dmh-2000086218': 'gran-asuncion-limpio' };

export interface AlignedDay {
  date: string;
  levelM: number | null;
  rainMm: number | null;
}

/** Eje diario continuo del tramo en que ambas series tienen dato publicado; null donde falta (no se interpola). */
export function alignRainLevel(level: Series, rain: RainSeries): AlignedDay[] {
  const lv = new Map(level.observations.map((o) => [o.date, o.value]));
  const rn = new Map(rain.observations.map((o) => [o.date, o.value]));
  const dates = [...lv.keys(), ...rn.keys()].sort();
  const both = dates.filter((d) => lv.has(d) && rn.has(d));
  const first = both[0];
  const last = both[both.length - 1];
  if (!first || !last) return [];
  const out: AlignedDay[] = [];
  for (let t = Date.parse(`${first}T00:00:00Z`); t <= Date.parse(`${last}T00:00:00Z`); t += 86_400_000) {
    const d = new Date(t).toISOString().slice(0, 10);
    out.push({ date: d, levelM: lv.get(d) ?? null, rainMm: rn.get(d) ?? null });
  }
  return out;
}
