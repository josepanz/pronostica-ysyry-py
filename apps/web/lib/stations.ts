import type { Series, Station } from './contracts';
import { haversineMeters } from './geo/haversine';

/** Estación destacada en la home (la de referencia del producto). */
export const HIGHLIGHT_STATION_ID = 'dmh-2000086218';

export function hasLocation(s: Station): s is Station & { location: NonNullable<Station['location']> } {
  return s.location !== null;
}

export function countWithoutLocation(stations: readonly Station[]): number {
  return stations.filter((s) => s.location === null).length;
}

/** Orden estable de la tabla: río (sin dato al final) y nombre, con orden alfabético del español. */
export function sortStations(stations: readonly Station[]): Station[] {
  const collator = new Intl.Collator('es', { sensitivity: 'base' });
  return [...stations].sort((a, b) => {
    if (a.river === null && b.river !== null) return 1;
    if (a.river !== null && b.river === null) return -1;
    return collator.compare(a.river ?? '', b.river ?? '') || collator.compare(a.name, b.name);
  });
}

/** Agrupa por río (respeta el orden recibido); las sin río van juntas al final. */
export function groupByRiver(stations: readonly Station[]): [string, Station[]][] {
  const groups = new Map<string, Station[]>();
  for (const s of stations) {
    const k = s.river ?? 'sin dato';
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  return [...groups];
}

/** Estación con ubicación publicada más cercana (las que no tienen ubicación nunca participan). */
export function nearestLocated(
  stations: readonly Station[],
  lat: number,
  lon: number,
): { station: Station; meters: number } | null {
  let best: { station: Station; meters: number } | null = null;
  for (const s of stations) {
    if (!hasLocation(s)) continue;
    const meters = haversineMeters(lat, lon, s.location.lat, s.location.lon);
    if (best === null || meters < best.meters) best = { station: s, meters };
  }
  return best;
}

const ANUARIO_RE = /^dmh-anuario-hidrologico-(\d{4})$/;

/** Años de anuario DMH presentes en la serie, ascendentes. */
export function anuarioYears(series: Pick<Series, 'observations'>): number[] {
  const years = new Set<number>();
  for (const o of series.observations) {
    const m = ANUARIO_RE.exec(o.source_dataset);
    if (m?.[1]) years.add(Number(m[1]));
  }
  return [...years].sort((a, b) => a - b);
}

/** "2021–2023, 2025" para listas de años (rangos consecutivos colapsados). */
export function formatYearRanges(years: readonly number[]): string {
  const out: string[] = [];
  let i = 0;
  while (i < years.length) {
    let j = i;
    while (j + 1 < years.length && years[j + 1] === (years[j] ?? 0) + 1) j++;
    out.push(j > i ? `${years[i]}–${years[j]}` : `${years[i]}`);
    i = j + 1;
  }
  return out.join(', ');
}

/** Observaciones por calidad (para avisar cuántas son `suspect` / `estimated`). */
export function countByQuality(series: Pick<Series, 'observations'>): { raw: number; suspect: number; estimated: number } {
  const c = { raw: 0, suspect: 0, estimated: 0 };
  for (const o of series.observations) c[o.quality]++;
  return c;
}
