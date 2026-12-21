/**
 * Rango de fechas «desde / hasta» de la vista ciudadana y de /escenarios (S20). Funciones puras.
 * El mapa y la respuesta muestran la fecha «hasta» (o la que se esté reproduciendo con ▶).
 */
import { addDays, diffDays } from '../scenarios/trend';

export interface DateRange {
  from: string;
  to: string;
}

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const isIsoDate = (v: string | null | undefined): v is string => !!v && ISO_DATE.test(v) && !Number.isNaN(Date.parse(v));

/** Hasta este tamaño de rango (días) se avanza de a 1 día; más allá, de a 7. */
export const DAILY_MAX_SPAN_DAYS = 21;
export const WEEK_STEP = 7;

/** Lleva una fecha al intervalo [min, max]. */
export const clampDate = (d: string, min: string, max: string): string => (d < min ? min : d > max ? max : d);

export function clampRange(r: DateRange, today: string, max: string): DateRange {
  const from = clampDate(r.from, today, max);
  const to = clampDate(r.to, today, max);
  return to < from ? { from: to, to } : { from, to };
}

/** Cambia «desde»: si queda después de «hasta», «hasta» lo acompaña. */
export function setFrom(r: DateRange, v: string, today: string, max: string): DateRange {
  const from = clampDate(v, today, max);
  return { from, to: r.to < from ? from : r.to };
}
/** Cambia «hasta»: si queda antes de «desde», «desde» lo acompaña. */
export function setTo(r: DateRange, v: string, today: string, max: string): DateRange {
  const to = clampDate(v, today, max);
  return { from: r.from > to ? to : r.from, to };
}

export interface QuickRange {
  id: string;
  label: string;
  /** El atajo fija «desde» = hoy y «hasta» = esta fecha. */
  to: string;
}

const lastDayOfMonth = (year: number, month1: number): string => {
  const d = new Date(Date.UTC(year, month1, 0));
  return d.toISOString().slice(0, 10);
};

const MONTH_LABEL: Record<number, string> = { 1: 'enero', 2: 'febrero', 3: 'marzo' };

/** Próximo fin de enero/febrero/marzo estrictamente posterior a hoy. */
export function endOfMonths(today: string): { month: number; date: string }[] {
  const y = Number(today.slice(0, 4));
  return [1, 2, 3].map((m) => {
    const thisYear = lastDayOfMonth(y, m);
    return { month: m, date: thisYear > today ? thisYear : lastDayOfMonth(y + 1, m) };
  });
}

/** Atajos disponibles: solo los que caen dentro de [hoy, max]. «Fin de …» solo si la perspectiva llega hasta ahí. */
export function quickRanges(today: string, max: string): QuickRange[] {
  const out: QuickRange[] = [
    { id: 'hoy', label: 'Hoy', to: today },
    { id: '3d', label: 'En 3 días', to: addDays(today, 3) },
    { id: '1s', label: 'En 1 semana', to: addDays(today, 7) },
    { id: '2s', label: 'En 2 semanas', to: addDays(today, 14) },
  ];
  for (const e of endOfMonths(today)) out.push({ id: `fin-${e.month}`, label: `Fin de ${MONTH_LABEL[e.month] ?? ''}`, to: e.date });
  return out.filter((q) => q.to <= max);
}

/** Atajo que corresponde al rango (desde = hoy y hasta = su fecha), o null si ninguno coincide. */
export function matchingQuick(r: DateRange, today: string, quicks: readonly QuickRange[]): QuickRange | null {
  if (r.from !== today) return null;
  return quicks.find((q) => q.to === r.to) ?? null;
}

export function atajoRange(q: QuickRange, today: string): DateRange {
  return { from: today, to: q.to };
}

/** Fechas que recorre ▶: de a 1 día si el rango dura ≤ 21 días, de a 7 si es más largo; siempre termina en «hasta». */
export function playbackDates(r: DateRange): string[] {
  const span = diffDays(r.from, r.to);
  if (span <= 0) return [r.from];
  const step = span <= DAILY_MAX_SPAN_DAYS ? 1 : WEEK_STEP;
  const out: string[] = [];
  for (let k = 0; k < span; k += step) out.push(addDays(r.from, k));
  out.push(r.to);
  return out;
}

/** Siguiente fecha a mostrar después de `current`; null si ya se llegó al final. */
export function nextPlaybackDate(current: string, r: DateRange): string | null {
  return playbackDates(r).find((d) => d > current) ?? null;
}

/** ¿Hay algo que animar? (rango de más de un día) */
export const canPlay = (r: DateRange): boolean => diffDays(r.from, r.to) > 0;

/** Posición (1-based) de la fecha mostrada entre las que recorre ▶, para «paso 3 de 8». */
export function playbackPosition(current: string, r: DateRange): { index: number; total: number } {
  const all = playbackDates(r);
  const i = all.findIndex((d) => d >= current);
  return { index: i === -1 ? all.length : i + 1, total: all.length };
}
