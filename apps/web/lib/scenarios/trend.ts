import type { TrendBandRow, TrendError } from '../contracts';

const DAY_MS = 86_400_000;

export function dayNumber(date: string): number {
  return Math.round(Date.parse(`${date}T00:00:00Z`) / DAY_MS);
}
export function addDays(date: string, n: number): string {
  return new Date((dayNumber(date) + n) * DAY_MS).toISOString().slice(0, 10);
}
export function diffDays(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}
/** Fecha de hoy en Asunción (YYYY-MM-DD) para un instante dado. */
export function todayInAsuncion(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Recta por mínimos cuadrados sobre x=0..n-1, evaluada en x=n-1+h. */
export function extrapolateLinear(values: readonly number[], h: number): number {
  const n = values.length;
  if (n < 2) throw new Error('se necesitan al menos 2 valores');
  const xm = (n - 1) / 2;
  const ym = values.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  values.forEach((y, x) => {
    sxy += (x - xm) * (y - ym);
    sxx += (x - xm) * (x - xm);
  });
  const slope = sxy / sxx;
  return ym + slope * (n - 1 + h - xm);
}

export function bandRow(trend: TrendError, windowDays: 3 | 7, h: number): TrendBandRow | null {
  const rows = trend.windows[String(windowDays) as '3' | '7'];
  return rows.find((r) => r.h === h) ?? null;
}

export interface Obs {
  date: string;
  value: number;
}

export type TrendResult =
  | { ok: true; central: number; low: number; high: number; horizonDays: number; lastDate: string; slopePerDay: number }
  | { ok: false; reason: string };

export const MAX_HORIZON_DAYS = 14;

/**
 * Tendencia observada: recta sobre los últimos `windowDays` días consecutivos hasta la última observación,
 * extrapolada a `target`. La banda suma los cuantiles empíricos p10/p90 del error del backtest para ese horizonte.
 */
export function trendProjection(obs: readonly Obs[], windowDays: 3 | 7, target: string, trend: TrendError): TrendResult {
  const last = obs[obs.length - 1];
  if (!last) return { ok: false, reason: 'No hay observaciones publicadas.' };
  const h = diffDays(last.date, target);
  if (h < 0) return { ok: false, reason: 'La fecha elegida es anterior a la última observación.' };
  if (h > MAX_HORIZON_DAYS) {
    return { ok: false, reason: `La tendencia solo se estima hasta ${MAX_HORIZON_DAYS} días después de la última observación (${last.date}).` };
  }
  const byDate = new Map(obs.map((o) => [o.date, o.value]));
  const values: number[] = [];
  for (let k = windowDays - 1; k >= 0; k--) {
    const v = byDate.get(addDays(last.date, -k));
    if (v === undefined) return { ok: false, reason: `Faltan datos en los últimos ${windowDays} días: no se puede ajustar la tendencia.` };
    values.push(v);
  }
  if (h === 0) return { ok: true, central: last.value, low: last.value, high: last.value, horizonDays: 0, lastDate: last.date, slopePerDay: extrapolateLinear(values, 1) - extrapolateLinear(values, 0) };
  const row = bandRow(trend, windowDays, h);
  if (!row) return { ok: false, reason: `Sin banda de error calculada para ${h} días.` };
  const central = extrapolateLinear(values, h);
  return {
    ok: true,
    central,
    low: central + row.p10,
    high: central + row.p90,
    horizonDays: h,
    lastDate: last.date,
    slopePerDay: extrapolateLinear(values, 1) - extrapolateLinear(values, 0),
  };
}

/** Serie proyectada día a día (h=1..hasta) para graficar la banda. */
export function projectionPath(obs: readonly Obs[], windowDays: 3 | 7, upTo: string, trend: TrendError): { date: string; central: number; low: number; high: number }[] {
  const last = obs[obs.length - 1];
  if (!last) return [];
  const out: { date: string; central: number; low: number; high: number }[] = [];
  for (let h = 1; h <= Math.min(MAX_HORIZON_DAYS, diffDays(last.date, upTo)); h++) {
    const r = trendProjection(obs, windowDays, addDays(last.date, h), trend);
    if (!r.ok) break;
    out.push({ date: addDays(last.date, h), central: r.central, low: r.low, high: r.high });
  }
  return out;
}
