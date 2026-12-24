/**
 * Fuente «Combinada» de /escenarios (S22): usa EXACTAMENTE el mismo ayudante que la vista ciudadana (`riverForDate`; el caso pesimista, con `riverForScenario`),
 * así la misma fecha da el mismo nivel, la misma banda y el mismo azul/ámbar en /me-llega-el-agua y en /escenarios.
 * Pasado: medido/reconstruido · hoy: observado · hasta 14 días: pronóstico DMH anclado / tendencia amortiguada · después: perspectiva.
 */
import { riverForScenario, riverSourceTag, riverSentence } from '../citizen/simple';
import { estimateLevel, type Estimate, type EstimateInput } from './estimate';

export function estimateAny(i: EstimateInput): Estimate {
  if (i.source !== 'combinada') return estimateLevel(i);
  const r = riverForScenario({ date: i.date, today: i.today, observations: i.observations, presets: i.presets, trend: i.trend, outlook: i.outlook, stationOutlooks: i.stationOutlooks, history: i.history }, i.outlookMode ?? 'probable');
  if (!r.ok) return { ok: false, reason: r.reason };
  const last = i.observations[i.observations.length - 1] ?? null;
  const notes = [`Fuente del nivel: ${r.sourceText}.`, ...(r.assumption ? [r.assumption] : []), ...r.cautions];
  return { ok: true, kind: 'combined', level: r.level, label: r.sentence ?? riverSentence(i.date, r.level, last, i.today), notes, tag: riverSourceTag(r), river: r, ...(r.lowConfidence ? { lowConfidence: r.lowConfidence } : {}) };
}
