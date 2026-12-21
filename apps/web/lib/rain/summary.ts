/**
 * Ayudantes puros compartidos por los bloques de lluvia de las pantallas técnicas (ficha del punto, estaciones, /pronostico).
 * Los umbrales y la clasificación viven en `lib/citizen/rain.ts` (una sola definición); acá solo se resume.
 */
import { classifyRainDay, type PlaceRainDay } from '../citizen/rain';

export interface RainSummary {
  /** Días considerados (los primeros n del pronóstico). */
  days: PlaceRainDay[];
  /** Suma de la lluvia diaria pronosticada (mm); los días sin dato no suman. */
  totalMm: number;
  /** Días sin dato de cantidad. */
  missing: number;
  heavyDays: PlaceRainDay[];
  veryHeavyDays: PlaceRainDay[];
  /** Día con más lluvia pronosticada (null si no hay ningún dato). */
  wettest: PlaceRainDay | null;
}

export function summarizeRain(all: readonly PlaceRainDay[], n: number): RainSummary {
  const days = all.slice(0, Math.max(0, n));
  let totalMm = 0;
  let missing = 0;
  let wettest: PlaceRainDay | null = null;
  for (const d of days) {
    if (d.mm === null) {
      missing++;
      continue;
    }
    totalMm += d.mm;
    if (!wettest || d.mm > (wettest.mm ?? -1)) wettest = d;
  }
  const levels = days.map((d) => ({ d, c: classifyRainDay(d) }));
  return {
    days,
    totalMm,
    missing,
    heavyDays: levels.filter((x) => x.c === 'heavy' || x.c === 'very-heavy').map((x) => x.d),
    veryHeavyDays: levels.filter((x) => x.c === 'very-heavy').map((x) => x.d),
    wettest,
  };
}

const round5 = (n: number): number => (n < 10 ? Math.round(n) : Math.round(n / 5) * 5);

/** «En los próximos 16 días se pronostican ~85 mm en total; 2 días de lluvia fuerte (…).» */
export function rainSummarySentence(s: RainSummary): string {
  const n = s.days.length;
  if (n === 0) return 'Sin pronóstico de lluvia.';
  const total = s.totalMm < 1 ? 'casi nada de lluvia en total' : `~${round5(s.totalMm)} mm en total`;
  const heavy =
    s.heavyDays.length === 0
      ? 'ningún día de lluvia fuerte'
      : `${s.heavyDays.length} ${s.heavyDays.length === 1 ? 'día' : 'días'} de lluvia fuerte${s.veryHeavyDays.length ? ` (${s.veryHeavyDays.length} muy fuerte${s.veryHeavyDays.length === 1 ? '' : 's'})` : ''}`;
  return `En los próximos ${n} ${n === 1 ? 'día' : 'días'} se pronostican ${total}; ${heavy}.`;
}

/** Centro de Gran Asunción usado para el resumen de lluvia (el mismo punto que el aviso diario de Telegram: `pipelines/.../notify.py`, RAIN_POINT). */
export const GRAN_ASUNCION = { lat: -25.28, lon: -57.63 } as const;
