/**
 * Lenguaje simple para la vista ciudadana «¿Me llega el agua?».
 * No calcula nada nuevo del río: reutiliza estimateLevel (DMH / tendencia), waterBand y classifyConnect.
 * Solo agrega (a) la elección de fuente por fecha, (b) un margen de seguridad para el «verde»,
 * (c) textos, referencias históricas y equivalencias cotidianas.
 */
import type { ScenarioGauge, ScenarioPreset, TrendError } from '../contracts';
import { estimateLevel } from '../scenarios/estimate';
import { classifyConnect, connectMargin, waterBand, type LevelEstimate, type WaterBand } from '../scenarios/model';
import { MAX_HORIZON_DAYS, addDays, diffDays, type Obs } from '../scenarios/trend';

/** Para el «verde» el terreno debe quedar al menos esto (m) por encima de la zona «posible». */
export const SAFETY_MARGIN_M = 1.0;

export type Tone = 'safe' | 'near' | 'likely' | 'unknown';

export const TONE_TITLE: Record<Tone, string> = {
  safe: 'No le llegaría el agua del río',
  near: 'Podría llegar cerca. Estate atento y preparate',
  likely: 'Es probable que le llegue el agua del río',
  unknown: 'Sin datos suficientes',
};

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** «24 de diciembre» */
export function dayMonth(date: string): string {
  const [, m, d] = date.split('-');
  return `${Number(d)} de ${MONTHS[Number(m) - 1] ?? ''}`;
}
/** «jueves 24 de diciembre» */
export function longDate(date: string): string {
  const wd = DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()] ?? '';
  return `${wd} ${dayMonth(date)}`;
}
/** «24 dic» */
export function shortDate(date: string): string {
  const [, m, d] = date.split('-');
  return `${Number(d)} ${(MONTHS[Number(m) - 1] ?? '').slice(0, 3)}`;
}

export const meters = (n: number, digits = 2): string => n.toFixed(digits).replace('.', ',');
export const round05 = (n: number): number => Math.round(n * 2) / 2;

/* ---------- Nivel del río para una fecha ---------- */

export interface RiverInput {
  date: string;
  today: string;
  observations: readonly Obs[];
  presets: readonly ScenarioPreset[];
  trend: TrendError | null;
  windowDays?: 3 | 7;
}

export type RiverForDate =
  | {
      ok: true;
      source: 'dmh' | 'tendencia';
      level: LevelEstimate;
      /** Texto corto de la fuente, para mostrar a la gente. */
      sourceText: string;
      /** Avisos propios de esta estimación (p. ej. nivel fuera de lo visto). */
      cautions: string[];
      daysAhead: number;
    }
  | { ok: false; kind: 'horizon' | 'insufficient'; reason: string };

/** DMH si su pronóstico cubre ese día; si no, tendencia de los últimos 7 días con su banda; más allá de 14 días: nada. */
export function riverForDate(i: RiverInput): RiverForDate {
  const daysAhead = diffDays(i.today, i.date);
  if (daysAhead > MAX_HORIZON_DAYS) {
    return { ok: false, kind: 'horizon', reason: 'Más allá de 2 semanas nadie puede estimarlo con datos; ni nosotros ni el pronóstico oficial.' };
  }
  const base = { date: i.date, today: i.today, windowDays: i.windowDays ?? 7, manualLevel: null, presetId: null, observations: i.observations, presets: i.presets, trend: i.trend } as const;
  const dmh = estimateLevel({ ...base, source: 'dmh' });
  if (dmh.ok) {
    const p = i.presets.find((x) => x.kind === 'projection' && x.target_date === i.date);
    const issued = p?.issued_on ? ` (emitido el ${dayMonth(p.issued_on)})` : '';
    return { ok: true, source: 'dmh', level: dmh.level, sourceText: `Pronóstico oficial de la DMH${issued}`, cautions: [], daysAhead };
  }
  const tr = estimateLevel({ ...base, source: 'tendencia' });
  if (!tr.ok) return { ok: false, kind: 'insufficient', reason: tr.reason };
  const cautions: string[] = [];
  const record = i.presets.filter((p) => p.kind === 'observed_peak').reduce((a, p) => Math.max(a, p.level_m), 0);
  if (daysAhead === 0) {
    // Hoy es un dato observado: no hay extrapolación que advertir.
  } else if (record > 0 && tr.level.high > record) {
    cautions.push(`La tendencia llegaría a niveles más altos que la gran crecida de 1983 (${meters(record)} m). Una tendencia así de fuerte suele frenarse: tomalo con mucha cautela.`);
  } else if (i.trend && tr.level.central > i.trend.training.max_level_m) {
    cautions.push('Este nivel es más alto que todo lo que vio el cálculo de errores (datos 2021–2025): la incertidumbre real puede ser mayor que la banda.');
  }
  return {
    ok: true,
    source: 'tendencia',
    level: tr.level,
    sourceText: `Estimación propia (no oficial): tendencia de los últimos ${base.windowDays} días`,
    cautions,
    daysAhead,
  };
}

/* ---------- Respuesta por lugar ---------- */

export type PlaceTerrain = { status: 'ok'; connectLevel: number } | { status: 'outside' } | { status: 'nodata' } | { status: 'error'; message: string };

export type PlaceAnswer =
  | { tone: 'safe' | 'near' | 'likely'; band: WaterBand; marginCentral: number; marginMin: number; marginMax: number }
  | { tone: 'unknown'; why: 'outside' | 'nodata' | 'river' | 'error'; detail: string };

/** Clasificación en lenguaje simple (verde/amarillo/rojo) a partir del relieve y la banda del agua. */
export function classifyPlain(connectLevel: number, band: WaterBand): 'safe' | 'near' | 'likely' {
  const c = classifyConnect(connectLevel, band);
  if (c === 'connected') return 'likely';
  if (c === 'possible') return 'near';
  return connectLevel > band.high + SAFETY_MARGIN_M ? 'safe' : 'near';
}

export function answerForPlace(gauge: ScenarioGauge, river: RiverForDate, terrain: PlaceTerrain, lat: number): PlaceAnswer {
  if (terrain.status === 'outside') return { tone: 'unknown', why: 'outside', detail: 'Fuera del área que podemos calcular (Gran Asunción y Limpio).' };
  if (terrain.status === 'nodata') return { tone: 'unknown', why: 'nodata', detail: 'No hay dato de relieve en ese punto.' };
  if (terrain.status === 'error') return { tone: 'unknown', why: 'error', detail: terrain.message };
  if (!river.ok) return { tone: 'unknown', why: 'river', detail: river.reason };
  const band = waterBand(gauge, river.level, lat);
  const m = connectMargin(terrain.connectLevel, band);
  return { tone: classifyPlain(terrain.connectLevel, band), band, marginCentral: m.central, marginMin: m.min, marginMax: m.max };
}

/* ---------- Referencias históricas ---------- */

export interface HistoricRef {
  year: number;
  level: number;
  /** «la gran crecida de 1983 (9,01 m)» */
  text: string;
}

export function historicRefs(presets: readonly ScenarioPreset[]): HistoricRef[] {
  return presets
    .filter((p) => p.kind === 'observed_peak')
    .flatMap((p) => {
      const y = /(\d{4})/.exec(p.label)?.[1];
      if (!y) return [];
      const year = Number(y);
      const text = year === 1983 ? `la gran crecida de 1983 (${meters(p.level_m)} m)` : `la crecida de ${year} (${meters(p.level_m)} m)`;
      return [{ year, level: p.level_m, text }];
    })
    .sort((a, b) => a.level - b.level);
}

/** Qué tan lejos puede estar la referencia para decir «parecido a». */
export const SIMILAR_WITHIN_M = 0.75;

export function nearestReference(level: number, presets: readonly ScenarioPreset[]): { kind: 'similar' | 'below' | 'above' | 'none'; ref?: HistoricRef; sentence: string } {
  const refs = historicRefs(presets);
  if (refs.length === 0) return { kind: 'none', sentence: '' };
  let best = refs[0] as HistoricRef;
  for (const r of refs) if (Math.abs(r.level - level) < Math.abs(best.level - level)) best = r;
  if (Math.abs(best.level - level) <= SIMILAR_WITHIN_M) return { kind: 'similar', ref: best, sentence: `Eso es parecido a ${best.text}.` };
  const lowest = refs[0] as HistoricRef;
  const highest = refs[refs.length - 1] as HistoricRef;
  if (level < lowest.level) return { kind: 'below', ref: lowest, sentence: `Eso es más bajo que las crecidas grandes de referencia (la menor de la lista es ${lowest.text}).` };
  return { kind: 'above', ref: highest, sentence: `Eso sería más alto que ${highest.text}, la mayor crecida de referencia.` };
}

/* ---------- Equivalencia cotidiana ---------- */

/** Equivalencia aproximada para una altura en metros (se redondea a 0,5 m). */
export function everydayEquivalent(m: number): string {
  const r = round05(Math.abs(m));
  if (r < 0.5) return 'menos que la altura de un escalón alto';
  if (r === 0.5) return 'como la altura de una silla';
  if (r === 1) return 'como la altura de la cintura de un adulto';
  if (r === 1.5) return 'como el pecho de un adulto';
  if (r === 2) return 'como la altura de una persona';
  if (r === 2.5) return 'un poco más que la altura de una persona';
  if (r <= 3.5) return 'como un piso de una casa';
  const floors = round05(r / 3);
  return `como ${meters(floors, 1).replace(',0', '')} pisos de una casa`;
}

export function gapSentence(marginCentral: number): string {
  const r = round05(marginCentral);
  if (Math.abs(marginCentral) < 0.25) return 'El agua llegaría aproximadamente al mismo nivel que tu lugar.';
  const txt = meters(Math.abs(r), 1).replace(',0', '');
  const unit = Math.abs(r) === 1 ? 'metro' : 'metros';
  if (marginCentral > 0) return `Al agua le faltarían aproximadamente ${txt} ${unit} para llegar a tu lugar (${everydayEquivalent(r)}).`;
  return `El agua podría superar ese punto por aproximadamente ${txt} ${unit} (${everydayEquivalent(r)}).`;
}

/* ---------- Frases ---------- */

export function riverSentence(date: string, level: LevelEstimate, last: { date: string; value: number } | null, today: string): string {
  const hoy = last === null ? '' : last.date === today ? ` (hoy está en ${meters(last.value)} m)` : ` (el último dato, del ${dayMonth(last.date)}, es ${meters(last.value)} m)`;
  const same = Math.abs(level.high - level.low) < 0.005;
  const rango = same ? `estar en ${meters(level.central)} metros` : `estar entre ${meters(level.low)} y ${meters(level.high)} metros`;
  return `Para el ${dayMonth(date)}, el río en Asunción podría ${rango}${hoy}.`;
}

/** Temporada: en Asunción los picos suelen darse entre abril y julio; 1983 fue el 29 de mayo. */
export const SEASON_TEXT =
  'Como referencia de temporada: en Asunción los picos anuales del río suelen darse entre abril y julio. La gran crecida de 1983 tuvo su pico el 29 de mayo.';

export const NOT_ONLY_RIVER = 'Esto es solo por el río. Las calles se pueden anegar con lluvias fuertes aunque el río no llegue.';

export const BIG_DISCLAIMER_HEAD = 'EXPERIMENTAL · NO OFICIAL · SOLO DE REFERENCIA · PUEDE FALLAR.';
export const BIG_DISCLAIMER_BODY =
  'Esto es una estimación con datos públicos y el relieve del terreno. No sabe de diques, desagües ni rellenos. Ante cualquier duda seguí a la DMH, la SEN y tu municipalidad. Emergencias: 911.';
export const BIG_DISCLAIMER = `${BIG_DISCLAIMER_HEAD} ${BIG_DISCLAIMER_BODY}`;

export const PREPARE_LIST: readonly string[] = [
  'Poné en un bolso tus documentos y tus remedios.',
  'Subí las cosas de valor (electrodomésticos, papeles, ropa) a lugares altos.',
  'Armá un plan: a dónde ir y cómo, con tu familia o vecinos.',
  'Si entra agua, cortá la luz antes de tocar cualquier cosa.',
  'Seguí los avisos oficiales de la DMH, la SEN y tu municipalidad.',
];

/** Fechas de hoy a +14 días. */
export function nextDays(today: string, n = MAX_HORIZON_DAYS): string[] {
  return Array.from({ length: n + 1 }, (_, k) => addDays(today, k));
}
