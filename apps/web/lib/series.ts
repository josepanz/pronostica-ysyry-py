import type { Series, SeriesGap } from './contracts';

const DAY_MS = 86_400_000;

function toMs(date: string): number {
  return Date.parse(`${date}T00:00:00Z`);
}
function toDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export interface ChartModel {
  /** Eje diario continuo entre la primera y la última observación. */
  dates: string[];
  /** Valor por día; null donde no hay observación (la línea se corta). */
  values: (number | null)[];
  /** Huecos declarados en la serie, recortados al rango graficado. */
  gapRanges: SeriesGap[];
  missingDays: number;
}

export function buildChartModel(series: Series): ChartModel {
  const obs = series.observations;
  const first = obs[0];
  const last = obs[obs.length - 1];
  if (!first || !last) return { dates: [], values: [], gapRanges: [], missingDays: 0 };
  const byDate = new Map(obs.map((o) => [o.date, o.value]));
  const dates: string[] = [];
  const values: (number | null)[] = [];
  let missingDays = 0;
  for (let t = toMs(first.date); t <= toMs(last.date); t += DAY_MS) {
    const d = toDate(t);
    const v = byDate.get(d);
    dates.push(d);
    values.push(v ?? null);
    if (v === undefined) missingDays++;
  }
  const gapRanges = series.gaps
    .filter((g) => g.to >= first.date && g.from <= last.date)
    .map((g) => ({ from: g.from < first.date ? first.date : g.from, to: g.to > last.date ? last.date : g.to }));
  return { dates, values, gapRanges, missingDays };
}

/** "2026-12-20" → "20-12-2026" (formato de la fuente y de lectura local). */
export function formatDate(date: string): string {
  const [y, m, d] = date.split('-');
  return y && m && d ? `${d}-${m}-${y}` : date;
}

export function formatMeters(value: number): string {
  return `${value.toFixed(2).replace('.', ',')} m`;
}

/** Enlaces externos: solo http(s). */
export function safeHref(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}
