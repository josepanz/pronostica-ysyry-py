import type { ReconstructedSeries } from './contracts';

export type Obs = ReconstructedSeries['observations'][number];

export const MAX_COMPARE_YEARS = 5;
/** Año de referencia (no bisiesto) para alinear los días del año. */
const REF_YEAR = 2001;

/** Índice 0–364 del día dentro del año (29 de febrero → se descarta para alinear años bisiestos). */
export function dayIndex(date: string): number | null {
  const mm = Number(date.slice(5, 7));
  const dd = Number(date.slice(8, 10));
  if (mm === 2 && dd === 29) return null;
  return Math.round((Date.UTC(REF_YEAR, mm - 1, dd) - Date.UTC(REF_YEAR, 0, 1)) / 86_400_000);
}

/** Etiquetas «1 ene»… para los 365 días del año de referencia. */
export function dayLabels(): string[] {
  const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  return Array.from({ length: 365 }, (_, i) => {
    const d = new Date(Date.UTC(REF_YEAR, 0, 1 + i));
    return `${d.getUTCDate()} ${months[d.getUTCMonth()]}`;
  });
}

export function availableYears(obs: readonly Obs[]): number[] {
  const set = new Set<number>();
  for (const o of obs) set.add(Number(o[0].slice(0, 4)));
  return [...set].sort((a, b) => a - b);
}

export interface YearSeries {
  year: number;
  /** Nivel observado por la DMH, por día del año (null = sin lectura de la DMH ese día). */
  observed: (number | null)[];
  /** Nivel reconstruido (proxy Puerto Pilcomayo o interpolación), por día del año. */
  reconstructed: (number | null)[];
}

export function buildYearSeries(obs: readonly Obs[], years: readonly number[]): YearSeries[] {
  const wanted = new Set(years);
  const out = new Map<number, YearSeries>();
  for (const y of years) out.set(y, { year: y, observed: Array<number | null>(365).fill(null), reconstructed: Array<number | null>(365).fill(null) });
  for (const o of obs) {
    const y = Number(o[0].slice(0, 4));
    if (!wanted.has(y)) continue;
    const idx = dayIndex(o[0]);
    if (idx === null) continue;
    const s = out.get(y);
    if (!s) continue;
    if (o[2] === 'd') s.observed[idx] = o[1];
    else s.reconstructed[idx] = o[1];
  }
  return years.map((y) => out.get(y) as YearSeries);
}

export interface Peak {
  year: number;
  max: number;
  date: string;
  /** El día del máximo es lectura de la DMH ('d') o reconstrucción ('p', 'i', 'r'). */
  quality: Obs[2];
  min: number;
  days: number;
  partial: boolean;
}

export function peaksOf(obs: readonly Obs[], years: readonly number[], today: string): Peak[] {
  const out: Peak[] = [];
  for (const y of years) {
    let best: Obs | null = null;
    let min = Infinity;
    let days = 0;
    for (const o of obs) {
      if (Number(o[0].slice(0, 4)) !== y) continue;
      days++;
      if (!best || o[1] > best[1]) best = o;
      if (o[1] < min) min = o[1];
    }
    if (best) out.push({ year: y, max: best[1], date: best[0], quality: best[2], min, days, partial: Number(today.slice(0, 4)) === y || days < 300 });
  }
  return out;
}

export function toggleYear(selected: readonly number[], year: number, max = MAX_COMPARE_YEARS): number[] {
  if (selected.includes(year)) return selected.filter((y) => y !== year);
  if (selected.length >= max) return [...selected];
  return [...selected, year].sort((a, b) => a - b);
}

export const QUALITY_WORD: Record<Obs[2], string> = {
  d: 'observado (DMH)',
  p: 'reconstruido (Puerto Pilcomayo + offset)',
  r: 'reconstruido (prensa)',
  i: 'reconstruido (interpolado)',
};
