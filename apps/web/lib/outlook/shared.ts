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
  /** Aviso «menos confiable» si la fecha cae en un tramo donde el rango falló en las pruebas; null si no. */
  lowConfidence: string | null;
}

/** «Menos confiable…». Se redondea hacia abajo: nunca se promete más de lo que acertó. */
export function lowConfidenceText(coverage: number): string {
  return `Menos confiable: en las pruebas con años pasados, el rango acertó ${Math.floor(coverage * 10)} de cada 10 veces (debería ser 8).`;
}

/** Aviso para una fecha de una perspectiva (null si la fecha no está en un tramo poco confiable). */
export function lowConfidenceOn(o: Outlook | null | undefined, date: string): string | null {
  const r = o?.low_confidence_ranges?.find((x) => x.from <= date && date <= x.to);
  return r ? lowConfidenceText(r.coverage) : null;
}

/** Nivel de la perspectiva para una fecha. `probable`: mediana con banda p10–p90; `pesimista`: el p90 («peor caso razonable»). */
export function outlookLevelOn(o: PublishedOutlook, date: string, mode: OutlookMode = 'probable'): OutlookLevel | null {
  const row = o.rows.find((r) => r[0] === date);
  if (!row) return null;
  const [, h, p10, p50, p90] = row;
  const level: LevelEstimate = mode === 'pesimista' ? { central: p90, low: p90, high: p90 } : { central: p50, low: p10, high: p90 };
  return { level, p10, p50, p90, horizonDays: h, longRange: h > (o.long_range_from_days ?? 110), lowConfidence: lowConfidenceOn(o, date) };
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const m2 = (n: number) => n.toFixed(2).replace('.', ',');

/** «Para el 28 de febrero, lo más probable es que el río en Asunción esté en X m (entre Y y Z); en el peor caso razonable, W m.» */
export function outlookSentence(date: string, l: OutlookLevel): string {
  const [, m, d] = date.split('-');
  const when = `${Number(d)} de ${MONTHS[Number(m) - 1] ?? ''}`;
  return `Para el ${when}, lo más probable es que el río en Asunción esté en torno a ${m2(l.p50)} m (entre ${m2(l.p10)} y ${m2(l.p90)} m); en el peor caso razonable, ${m2(l.p90)} m.`;
}

/** Estaciones con perspectiva propia (S27). Asunción es el ancla del perfil: las demás la corrigen en su tramo. */
export const OUTLOOK_STATIONS: readonly { id: string; name: string }[] = [
  { id: 'dmh-2000086218', name: 'Asunción' },
  { id: 'dmh-2000086033', name: 'Bahía Negra' },
  { id: 'dmh-2000086010', name: 'Fuerte Olimpo' },
  { id: 'dmh-2000086088', name: 'Vallemí' },
  { id: 'dmh-2000086134', name: 'Concepción' },
  { id: 'dmh-2000086183', name: 'Rosario' },
  { id: 'dmh-2000086211', name: 'Villeta' },
  { id: 'dmh-2000086254', name: 'Alberdi' },
  { id: 'dmh-2000086255', name: 'Pilar' },
];
export const ANCHOR_STATION_ID = 'dmh-2000086218';

/**
 * Regla S27 (documentada en docs/methodology/flood-simulation.md): para una fecha de perspectiva, el nivel de cada estación del perfil
 * del río (distinta de Asunción) es el de SU PROPIA perspectiva publicada y vigente (mediana con banda p10–p90, o p90 en el caso pesimista);
 * si una estación no tiene perspectiva publicada, vencida, o no cubre la fecha, queda fuera y el perfil la deduce de Asunción (como antes).
 */
export function stationLevelsOn(outlooks: Readonly<Record<string, Outlook | null | undefined>> | null | undefined, date: string, today: string, mode: OutlookMode = 'probable'): Record<string, LevelEstimate> | undefined {
  if (!outlooks) return undefined;
  const out: Record<string, LevelEstimate> = {};
  for (const [id, o] of Object.entries(outlooks)) {
    if (id === ANCHOR_STATION_ID) continue;
    const u = usableOutlook(o ?? null, today);
    if (!u) continue;
    const l = outlookLevelOn(u, date, mode);
    if (l) out[id] = l.level;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Río Paraná (S29): perspectiva corta (45 días), aparte de las del perfil del río Paraguay. Algunas la retienen y dicen por qué. */
export const PARANA_OUTLOOK_STATIONS: readonly { id: string; name: string }[] = [
  { id: 'dmh-2000086248', name: 'Ciudad del Este' },
  { id: 'dmh-2000086261', name: 'Ayolas' },
  { id: 'dmh-2000086288', name: 'Itá Corá' },
  { id: 'dmh-2000086257', name: 'Itá Pirú' },
  { id: 'dmh-2000086297', name: 'Encarnación' },
  { id: 'dmh-2000086210', name: 'Salto del Guairá' },
];
export const isParanaOutlook = (id: string): boolean => PARANA_OUTLOOK_STATIONS.some((s) => s.id === id);
