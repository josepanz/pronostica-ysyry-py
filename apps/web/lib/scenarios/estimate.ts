import type { Outlook, ScenarioPreset, TrendError } from '../contracts';
import type { RiverForDate } from '../citizen/simple';
import { pastLevel, pastSentence, type LevelHistory, type PastSource } from '../history/level';
import { OUTLOOK_NOTICE, outlookEnd, outlookLevelOn, outlookSentence, stationLevelsOn, usableOutlook, type OutlookMode } from '../outlook/shared';
import type { LevelEstimate } from './model';
import { MAX_HORIZON_DAYS, diffDays, trendProjection, type Obs } from './trend';

export type LevelSource = 'ultimo' | 'dmh' | 'tendencia' | 'manual' | 'preset' | 'perspectiva' | 'historico' | 'combinada';

export interface EstimateInput {
  source: LevelSource;
  /** Fecha objetivo YYYY-MM-DD (de hoy a +14 días). */
  date: string;
  today: string;
  windowDays: 3 | 7;
  manualLevel: number | null;
  presetId: string | null;
  observations: readonly Obs[];
  presets: readonly ScenarioPreset[];
  trend: TrendError | null;
  /** Perspectiva estacional publicada (fuente `perspectiva`). */
  outlook?: Outlook | null;
  outlookMode?: OutlookMode;
  /** Perspectivas de las otras estaciones (S27), para el perfil del río. */
  stationOutlooks?: Readonly<Record<string, Outlook | null | undefined>> | null;
  /** Serie histórica (DMH + reconstruida) para fechas anteriores a hoy (fuente `historico`, y tendencia/perspectiva con fecha pasada). */
  history?: LevelHistory | null;
}

export type Estimate =
  | { ok: true; level: LevelEstimate; label: string; notes: string[]; kind: 'observed' | 'official' | 'trend' | 'manual' | 'preset' | 'outlook' | 'historic' | 'combined'; /** Etiqueta corta de la fuente (fuente combinada). */ tag?: string; /** Respuesta del helper de la vista ciudadana (fuente combinada): permite el mismo veredicto por lugar. */ river?: Extract<RiverForDate, { ok: true }>; /** Fuente de un nivel histórico (`medido`/`reconstruido`…). */ pastSource?: PastSource; /** Aviso «menos confiable» de la perspectiva para la fecha. */ lowConfidence?: string }
  | { ok: false; reason: string };

const m2 = (n: number) => n.toFixed(2).replace('.', ',');

export const MANUAL_MIN = -2;
export const MANUAL_MAX = 15;

/** Nivel de una fecha pasada (histórico). Mismo ayudante que la vista ciudadana (`pastLevel`). */
function historicEstimate(i: EstimateInput): Estimate {
  const p = pastLevel(i.date, i.history ?? null, i.observations);
  if (!p.ok) return { ok: false, reason: p.reason };
  const notes = [...p.cautions];
  if (p.assumption) notes.unshift(p.assumption);
  return { ok: true, kind: 'historic', level: p.level, label: pastSentence(i.date, p), notes, pastSource: p.source };
}

export function estimateLevel(i: EstimateInput): Estimate {
  if (i.source === 'combinada') return { ok: false, reason: 'La fuente combinada se calcula con estimateAny (misma regla que ¿Me llega el agua?).' };
  const past = diffDays(i.today, i.date) < 0;
  if (i.source === 'historico') {
    if (!past && i.date !== i.today) return { ok: false, reason: 'La fuente «Histórico» es para hoy o fechas pasadas.' };
    return historicEstimate({ ...i, date: i.date });
  }
  // Una fecha pasada con tendencia o perspectiva se resuelve con el histórico (el ▶ cruza del pasado al futuro).
  if (past && (i.source === 'tendencia' || i.source === 'perspectiva')) return historicEstimate(i);
  switch (i.source) {
    case 'ultimo': {
      const last = i.observations[i.observations.length - 1];
      if (!last) return { ok: false, reason: 'No hay lecturas publicadas.' };
      return { ok: true, kind: 'observed', level: { central: last.value, low: last.value, high: last.value }, label: `Último nivel observado (${last.date}): ${m2(last.value)} m`, notes: [] };
    }
    case 'dmh': {
      const p = i.presets.find((x) => x.kind === 'projection' && x.target_date);
      if (!p || !p.target_date) return { ok: false, reason: 'No hay pronóstico oficial de la DMH cargado.' };
      if (diffDays(i.today, p.target_date) < 0) return { ok: false, reason: 'El pronóstico oficial cargado ya venció.' };
      if (i.date !== p.target_date) {
        return { ok: false, reason: `No hay pronóstico oficial de la DMH para esa fecha: el cargado cubre solo el ${p.target_date} (emitido el ${p.issued_on ?? 'sin fecha'}).` };
      }
      const [lo, hi] = p.range_m ?? [p.level_m, p.level_m];
      const notes = [`${p.source}. Consultado el ${p.accessed_on}.`];
      if (p.range_m && p.range_verified === false) notes.push('El rango proviene de la coordinación del proyecto y no pudo verificarse en el texto de la fuente consultada.');
      return { ok: true, kind: 'official', level: { central: p.level_m, low: lo, high: hi }, label: `Pronóstico oficial DMH para el ${p.target_date}: ${m2(p.level_m)} m (rango ${m2(lo)}–${m2(hi)})`, notes };
    }
    case 'tendencia': {
      if (!i.trend) return { ok: false, reason: 'Falta el archivo de error de la tendencia (backtest).' };
      const r = trendProjection(i.observations, i.windowDays, i.date, i.trend);
      if (!r.ok) return { ok: false, reason: r.reason };
      const notes = [
        'Extrapolación de tendencia: el río puede frenar o acelerar; no es un modelo hidrológico.',
        `Banda: cuantiles p10/p90 del error de la extrapolación lineal a ${r.horizonDays} días (backtest ${i.trend.training.from}–${i.trend.training.to}).`,
      ];
      if (r.central > i.trend.training.max_level_m) {
        notes.push(`Los datos de entrenamiento llegan a ${m2(i.trend.training.max_level_m)} m: este nivel está fuera de lo visto y la banda puede subestimar la incertidumbre.`);
      }
      return { ok: true, kind: 'trend', level: { central: r.central, low: r.low, high: r.high }, label: `Tendencia (${i.windowDays} días) a ${r.horizonDays} d: ${m2(r.central)} m (banda ${m2(r.low)}–${m2(r.high)})`, notes };
    }
    case 'perspectiva': {
      const o = usableOutlook(i.outlook, i.today);
      if (!o) return { ok: false, reason: 'No hay una perspectiva estacional vigente publicada.' };
      if (diffDays(i.today, i.date) < 0) return { ok: false, reason: 'La fecha es anterior a hoy.' };
      const l = outlookLevelOn(o, i.date, i.outlookMode ?? 'probable');
      if (!l) return { ok: false, reason: `La perspectiva publicada cubre hasta el ${outlookEnd(o)}.` };
      const notes = [OUTLOOK_NOTICE, 'Perspectiva a meses: muy incierta. No incluye pronóstico de lluvia; la banda p10–p90 sale del backtest histórico (ver /pronostico).'];
      if (l.longRange) notes.push('Horizonte largo: la evaluación es más débil y la incertidumbre real, mayor.');
      if (o.extrapolation?.flag) notes.push(o.extrapolation.note);
      const tag = i.outlookMode === 'pesimista' ? 'pesimista razonable (p90)' : 'probable (mediana, banda p10–p90)';
      const stations = stationLevelsOn(i.stationOutlooks, i.date, i.today, i.outlookMode ?? 'probable');
      return { ok: true, kind: 'outlook', level: stations ? { ...l.level, stations } : l.level, label: `Perspectiva experimental, ${tag}, para el ${i.date}: ${m2(l.level.central)} m. ${outlookSentence(i.date, l)}`, notes, ...(l.lowConfidence ? { lowConfidence: l.lowConfidence } : {}) };
    }
    case 'manual': {
      const v = i.manualLevel;
      if (v === null || !Number.isFinite(v) || v < MANUAL_MIN || v > MANUAL_MAX) return { ok: false, reason: `Ingresá un nivel entre ${MANUAL_MIN} y ${MANUAL_MAX} m.` };
      return { ok: true, kind: 'manual', level: { central: v, low: v, high: v }, label: `Nivel manual: ${m2(v)} m`, notes: [] };
    }
    case 'preset': {
      const p = i.presets.find((x) => x.id === i.presetId);
      if (!p) return { ok: false, reason: 'Elegí un preset.' };
      const [lo, hi] = p.range_m ?? [p.level_m, p.level_m];
      return { ok: true, kind: 'preset', level: { central: p.level_m, low: lo, high: hi }, label: `${p.label}: ${m2(p.level_m)} m`, notes: [`${p.source}. Consultado el ${p.accessed_on}.`] };
    }
  }
}

export function dateInHorizon(date: string, today: string): boolean {
  const d = diffDays(today, date);
  return d >= 0 && d <= MAX_HORIZON_DAYS;
}

/** Etiqueta corta de la fuente del cuadro mostrado (para el ▶ de /escenarios). */
export function estimateTag(e: Estimate): string {
  if (!e.ok) return 'sin dato';
  switch (e.kind) {
    case 'historic':
      return e.pastSource === 'medido' ? 'medido (DMH)' : e.pastSource === 'prensa' ? 'prensa' : e.pastSource === 'interpolado' ? 'reconstruido (interpolado)' : 'reconstruido';
    case 'observed':
      return 'medido (DMH)';
    case 'official':
      return 'pronóstico oficial DMH';
    case 'trend':
      return 'tendencia (estimación propia)';
    case 'outlook':
      return 'perspectiva';
    case 'manual':
      return 'nivel manual';
    case 'preset':
      return 'nivel de referencia';
    case 'combined':
      return e.tag ?? 'combinada';
  }
}
