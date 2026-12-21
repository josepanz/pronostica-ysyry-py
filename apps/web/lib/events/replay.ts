/**
 * Replay diario de una crecida (S19) con la serie RECONSTRUIDA de Asunción. Funciones puras.
 *
 * Honestidad: antes de 2021 la DMH no publica la serie diaria; el nivel es el de Puerto Pilcomayo (INA, Argentina) + un offset de época
 * (`method.offset_old_m`), con su σ. El máximo DOCUMENTADO (tabla DMH / ANNP) es un dato aparte: se marca por separado y se informa
 * la diferencia con la reconstrucción, sin «corregir» una serie con la otra.
 */
import type { ReconstructedSeries } from '../contracts';

export interface ReplayPoint {
  date: string;
  level: number;
  sigma: number;
  low: number;
  high: number;
  /** `p` proxy, `i` interpolado, `d` medido DMH, `r` prensa. */
  quality: string;
}

export interface DocumentedPeak {
  date: string;
  value: number;
}

export interface ReplayModel {
  year: number;
  points: ReplayPoint[];
  /** Días del año sin valor en la serie (no se rellenan). */
  missingDays: number;
  reconstructedPeak: { date: string; value: number; sigma: number; plateauEnd: string };
  documented: DocumentedPeak | null;
  /** Nivel reconstruido en la fecha del máximo documentado (null si no hay). */
  reconstructedAtDocumented: number | null;
  /** reconstruido − documentado en esa fecha (negativo = la reconstrucción queda por debajo). */
  difference: number | null;
  /** Offset de época que se aplicó (`offset_old_m`) y el que implica el máximo anual publicado de ese año (si consta). */
  appliedOffset: number | null;
  impliedOffset: number | null;
  /** ¿El máximo documentado cae dentro de la banda ±σ de la reconstrucción? */
  documentedInsideBand: boolean | null;
}

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

export function buildReplayModel(recon: ReconstructedSeries, year: number, documented: DocumentedPeak | null): ReplayModel | null {
  const prefix = `${year}-`;
  const points: ReplayPoint[] = [];
  for (const [date, level, quality, sigma] of recon.observations) {
    if (!date.startsWith(prefix) || quality === 'd') continue;
    const s = sigma ?? 0;
    points.push({ date, level, sigma: s, low: level - s, high: level + s, quality });
  }
  if (points.length === 0) return null;
  points.sort((a, b) => (a.date < b.date ? -1 : 1));
  let peak = points[0]!;
  for (const p of points) if (p.level > peak.level) peak = p;
  let plateauEnd = peak.date;
  const start = points.findIndex((p) => p.date === peak.date);
  for (let i = start + 1; i < points.length && points[i]!.level === peak.level; i++) plateauEnd = points[i]!.date;
  const at = documented ? (points.find((p) => p.date === documented.date) ?? null) : null;
  const implied = (recon.method.offsets_implied_by_annual_extremes as { year: number; offset_from_max_m: number }[] | undefined)?.find((o) => o.year === year);
  return {
    year,
    points,
    missingDays: (isLeap(year) ? 366 : 365) - points.length,
    reconstructedPeak: { date: peak.date, value: peak.level, sigma: peak.sigma, plateauEnd },
    documented,
    reconstructedAtDocumented: at ? at.level : null,
    difference: documented && at ? at.level - documented.value : null,
    appliedOffset: typeof recon.method.offset_old_m === 'number' ? recon.method.offset_old_m : null,
    impliedOffset: implied ? implied.offset_from_max_m : null,
    documentedInsideBand: documented && at ? documented.value >= at.low && documented.value <= at.high : null,
  };
}

const m2 = (n: number) => n.toFixed(2).replace('.', ',');
export const fmtM = (n: number) => `${m2(n)} m`;
export const fmtSigned = (n: number) => `${n < 0 ? '−' : n > 0 ? '+' : ''}${m2(Math.abs(n))} m`;

/** Enlace a /escenarios con la crecida del año (fuente combinada: usa el nivel reconstruido en fechas pasadas). */
export function replayScenarioHref(from: string, to: string, shown: string): string {
  const q = new URLSearchParams({ fuente: 'combinada', fecha: shown, desde: from, hasta: to });
  return `/escenarios/?${q.toString()}`;
}
