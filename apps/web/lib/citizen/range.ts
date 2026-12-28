/**
 * Rango de fechas «desde / hasta» de la vista ciudadana y de /escenarios (S20, retrospectiva en S22). Funciones puras.
 * El mapa y la respuesta muestran la fecha «hasta» (o la que se esté reproduciendo con ▶).
 * Límites: `min` = la fecha más antigua con un nivel usable (serie reconstruida/medida; sin datos, hoy) y `max` = fin de lo publicado.
 */
import type { LevelHistory } from '../history/level';
import { addDays, diffDays } from '../scenarios/trend';

export interface DateRange {
  from: string;
  to: string;
}

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const isIsoDate = (v: string | null | undefined): v is string => !!v && ISO_DATE.test(v) && !Number.isNaN(Date.parse(v));

/** Hasta este tamaño de rango (días, un año) se avanza de a 1 día, sin saltear; más allá, por mes. */
export const DAILY_MAX_SPAN_DAYS = 366;
/** Más allá de ~10 años: de a 3 meses (de lo contrario serían más de 1.400 cuadros para 1910–hoy). */
export const MONTHLY_MAX_SPAN_DAYS = 3650;

export type PlaybackStep = { unit: 'day'; n: number } | { unit: 'month'; n: number };
export function playbackStep(spanDays: number): PlaybackStep {
  if (spanDays <= DAILY_MAX_SPAN_DAYS) return { unit: 'day', n: 1 };
  return { unit: 'month', n: spanDays <= MONTHLY_MAX_SPAN_DAYS ? 1 : 3 };
}
export function stepLabel(spanDays: number): string {
  const s = playbackStep(spanDays);
  if (s.unit === 'day') return 'de a un día';
  return s.n === 1 ? 'de a un mes' : 'de a tres meses';
}
/** Aclaración en lenguaje simple cuando ▶ no puede ir día por día; vacía si va de a un día. */
export function stepNote(spanDays: number): string {
  const s = playbackStep(spanDays);
  if (s.unit === 'day') return '';
  return s.n === 1 ? 'Para rangos de más de un año avanza de a un mes.' : 'Para rangos de más de diez años avanza de a tres meses.';
}

/** Suma `n` meses calendario (día del mes acotado al último día del mes de destino). */
export function addMonths(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const idx = y * 12 + (m - 1) + n;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${String(ny).padStart(4, '0')}-${String(nm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** Lleva una fecha al intervalo [min, max]. */
export const clampDate = (d: string, min: string, max: string): string => (d < min ? min : d > max ? max : d);

export function clampRange(r: DateRange, min: string, max: string): DateRange {
  const from = clampDate(r.from, min, max);
  const to = clampDate(r.to, min, max);
  return to < from ? { from: to, to } : { from, to };
}

/** Cambia «desde»: si queda después de «hasta», «hasta» lo acompaña. */
export function setFrom(r: DateRange, v: string, min: string, max: string): DateRange {
  const from = clampDate(v, min, max);
  return { from, to: r.to < from ? from : r.to };
}
/** Cambia «hasta»: si queda antes de «desde», «desde» lo acompaña. */
export function setTo(r: DateRange, v: string, min: string, max: string): DateRange {
  const to = clampDate(v, min, max);
  return { from: r.from > to ? to : r.from, to };
}

export interface QuickRange {
  id: string;
  label: string;
  from: string;
  to: string;
  /** Regla del atajo, para el texto de ayuda (`title`). */
  rule?: string;
  /** `future` (desde hoy hacia adelante) o `past` (retrospectiva). */
  group: 'future' | 'past';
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

/** Atajos hacia el futuro: solo los que caen dentro de [hoy, max]. «Fin de …» solo si la perspectiva llega hasta ahí. */
export function quickRanges(today: string, max: string): QuickRange[] {
  const out: QuickRange[] = [
    { id: 'hoy', label: 'Hoy', from: today, to: today, group: 'future' },
    { id: '3d', label: 'En 3 días', from: today, to: addDays(today, 3), group: 'future' },
    { id: '1s', label: 'En 1 semana', from: today, to: addDays(today, 7), group: 'future' },
    { id: '2s', label: 'En 2 semanas', from: today, to: addDays(today, 14), group: 'future' },
  ];
  for (const e of endOfMonths(today)) out.push({ id: `fin-${e.month}`, label: `Fin de ${MONTH_LABEL[e.month] ?? ''}`, from: today, to: e.date, group: 'future' });
  return out.filter((q) => q.to <= max);
}

/** Años de crecida que ofrece el atajo «Pico …» (solo si la serie tiene ese año). Fuente: crecidas citadas en el proyecto. */
export const PEAK_YEARS: readonly number[] = [1983, 1992, 2014, 2019];
/** Días antes y después del máximo del año que abarca el atajo «Pico …» (rango de 20 días: ▶ va de a un día). */
export const PEAK_HALF_WINDOW_DAYS = 10;

export interface PastQuickInput {
  today: string;
  /** Fecha más antigua elegible. */
  min: string;
  history?: LevelHistory | null;
  /** Inicio de la ventana del evento 2026 del radar (`sar/manifest.json → event_window_start`). */
  eventStart?: string | null;
}

/**
 * Atajos hacia el pasado. Reglas (documentadas en docs/methodology/flood-simulation.md):
 * - «Hace 1 semana» / «Hace 1 mes»: de hoy − 7 (o − 30) días hasta hoy.
 * - «Inicio de la crecida (1 oct)»: desde el inicio de la ventana del evento 2026 que usa el radar (`event_window_start`) hasta hoy.
 *   Es una convención del proyecto, no un umbral hidrológico.
 * - «Pico AAAA»: ±10 días alrededor del máximo diario de ese año en la serie de nivel (medida o reconstruida), solo si la serie lo tiene.
 * Solo se ofrecen los que caen dentro de [min, hoy].
 */
export function pastQuickRanges(i: PastQuickInput): QuickRange[] {
  const out: QuickRange[] = [
    { id: 'p-1s', label: 'Hace 1 semana', from: addDays(i.today, -7), to: i.today, rule: 'De hace 7 días hasta hoy.', group: 'past' },
    { id: 'p-1m', label: 'Hace 1 mes', from: addDays(i.today, -30), to: i.today, rule: 'De hace 30 días hasta hoy.', group: 'past' },
  ];
  if (i.eventStart) {
    out.push({
      id: 'p-evento',
      label: `Inicio de la crecida (${Number(i.eventStart.slice(8))} ${MONTH_SHORT[Number(i.eventStart.slice(5, 7))] ?? ''})`,
      from: i.eventStart,
      to: i.today,
      rule: 'Desde el inicio de la ventana del evento 2026 que usa el radar satelital hasta hoy. Es una convención del proyecto, no un umbral hidrológico.',
      group: 'past',
    });
  }
  for (const year of PEAK_YEARS) {
    const pk = i.history?.peakOfYear(year);
    if (!pk) continue;
    const from = addDays(pk.date, -PEAK_HALF_WINDOW_DAYS);
    const to = addDays(pk.date, PEAK_HALF_WINDOW_DAYS);
    out.push({ id: `p-pico-${year}`, label: `Pico ${year}`, from, to, rule: `±${PEAK_HALF_WINDOW_DAYS} días alrededor del máximo de ${year} en la serie (${pk.date}, ${pk.value.toFixed(2).replace('.', ',')} m${pk.quality === 'd' ? '' : ', reconstruido'}).`, group: 'past' });
  }
  return out.filter((q) => q.from >= i.min && q.to <= i.today);
}

const MONTH_SHORT: Record<number, string> = { 1: 'ene', 2: 'feb', 3: 'mar', 4: 'abr', 5: 'may', 6: 'jun', 7: 'jul', 8: 'ago', 9: 'sep', 10: 'oct', 11: 'nov', 12: 'dic' };

/** Atajo que corresponde al rango (mismo desde y mismo hasta), o null si ninguno coincide. */
export function matchingQuick(r: DateRange, quicks: readonly QuickRange[]): QuickRange | null {
  return quicks.find((q) => q.from === r.from && q.to === r.to) ?? null;
}

export function atajoRange(q: QuickRange): DateRange {
  return { from: q.from, to: q.to };
}

/**
 * Fechas que recorre ▶: de a 1 día si el rango dura hasta un año (366 días), más allá de a 1 mes (de a 3 si pasa de ~10 años);
 * siempre empieza en «desde» y termina en «hasta».
 */
export function playbackDates(r: DateRange): string[] {
  const span = diffDays(r.from, r.to);
  if (span <= 0) return [r.from];
  const step = playbackStep(span);
  const out: string[] = [];
  for (let k = 0; ; k++) {
    const d = step.unit === 'day' ? addDays(r.from, k * step.n) : addMonths(r.from, k * step.n);
    if (d >= r.to) break;
    out.push(d);
  }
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
