/**
 * Ayudante ÚNICO de la perspectiva estacional: /me-llega-el-agua (texto, color y mapa) y /escenarios leen el mismo
 * artefacto (`outlook/{estación}.json`) a través de estas funciones, para que todo sea coherente.
 */
import type { Outlook, OutlookRow } from '../contracts';
import type { LevelEstimate } from '../scenarios/model';
import { diffDays } from '../scenarios/trend';

export type OutlookMode = 'probable' | 'pesimista';

export const OUTLOOK_NOTICE =
  'Experimental, no oficial, solo de referencia, puede fallar. El modelo se reentrena cada día con los datos nuevos y va mejorando.';
/** Más allá de esta antigüedad (días) de la corrida, la perspectiva se considera vencida y no se usa. */
export const OUTLOOK_MAX_AGE_DAYS = 7;

export type PublishedOutlook = Outlook & { status: 'published'; rows: OutlookRow[] };

/** La perspectiva solo se usa si está publicada, con filas y no está vencida respecto de `today`. */
export function usableOutlook(o: Outlook | null | undefined, today: string): PublishedOutlook | null {
  if (!o || o.status !== 'published' || !o.rows || o.rows.length === 0) return null;
  if (diffDays(o.generated_at.slice(0, 10), today) > OUTLOOK_MAX_AGE_DAYS) return null;
  return o as PublishedOutlook;
}

export function outlookEnd(o: PublishedOutlook): string {
  return (o.rows[o.rows.length - 1] as OutlookRow)[0];
}

export interface OutlookLevel {
  level: LevelEstimate;
  p10: number;
  p50: number;
  p90: number;
  horizonDays: number;
  /** Horizonte largo: la evaluación es más débil. */
  longRange: boolean;
}

/** Nivel de la perspectiva para una fecha. `probable`: mediana con banda p10–p90; `pesimista`: el p90 («peor caso razonable»). */
export function outlookLevelOn(o: PublishedOutlook, date: string, mode: OutlookMode = 'probable'): OutlookLevel | null {
  const row = o.rows.find((r) => r[0] === date);
  if (!row) return null;
  const [, h, p10, p50, p90] = row;
  const level: LevelEstimate = mode === 'pesimista' ? { central: p90, low: p90, high: p90 } : { central: p50, low: p10, high: p90 };
  return { level, p10, p50, p90, horizonDays: h, longRange: h > (o.long_range_from_days ?? 110) };
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const m2 = (n: number) => n.toFixed(2).replace('.', ',');

/** «Para el 28 de febrero, lo más probable es que el río en Asunción esté en X m (entre Y y Z); en el peor caso razonable, W m.» */
export function outlookSentence(date: string, l: OutlookLevel): string {
  const [, m, d] = date.split('-');
  const when = `${Number(d)} de ${MONTHS[Number(m) - 1] ?? ''}`;
  return `Para el ${when}, lo más probable es que el río en Asunción esté en torno a ${m2(l.p50)} m (entre ${m2(l.p10)} y ${m2(l.p90)} m); en el peor caso razonable, ${m2(l.p90)} m.`;
}
