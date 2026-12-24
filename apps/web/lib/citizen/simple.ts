/**
 * Lenguaje simple para la vista ciudadana «¿Me llega el agua?».
 * No calcula nada nuevo del río: reutiliza estimateLevel (DMH / tendencia), waterBand y classifyConnect.
 * Solo agrega (a) la elección de fuente por fecha, (b) un margen de seguridad para el «verde»,
 * (c) textos, referencias históricas y equivalencias cotidianas.
 */
import type { Outlook, ScenarioGauge, ScenarioPreset, TrendBandRow, TrendError } from '../contracts';
import { pastLevel, pastSentence, type LevelHistory, type PastSource } from '../history/level';
import { OUTLOOK_NOTICE, outlookEnd, outlookLevelOn, outlookSentence, stationLevelsOn, usableOutlook, type OutlookMode } from '../outlook/shared';
import { estimateLevel } from '../scenarios/estimate';
import { connectMargin, waterBand, type LevelEstimate, type WaterBand } from '../scenarios/model';
import { MAX_HORIZON_DAYS, addDays, diffDays, trendProjection, type Obs } from '../scenarios/trend';

/** Para el «verde» el terreno debe quedar al menos esto (m) por encima del peor caso razonable. */
export const SAFETY_MARGIN_M = 1.0;

export type Tone = 'safe' | 'near' | 'likely' | 'unknown';

/** Para la perspectiva (> 14 días) el «verde» exige además este margen extra sobre el p90: es conservadora a propósito. */
export const OUTLOOK_EXTRA_MARGIN_M = 0.5;

export const TONE_TITLE: Record<Tone, string> = {
  safe: 'No le llegaría el agua del río, ni en el peor caso razonable',
  near: 'Con lo más probable no llega, pero queda cerca. Estate atento y preparate',
  likely: 'Con lo más probable, el agua del río sí le llega',
  unknown: 'Sin datos suficientes',
};

/** Título de la respuesta; para la perspectiva se aclara que es muy incierta. */
export function toneTitleFor(tone: Tone, perspective: boolean, past = false): string {
  if (past && tone !== 'unknown') {
    if (tone === 'safe') return 'Ese día no le llegó el agua del río, ni contando la incertidumbre';
    if (tone === 'near') return 'Ese día el agua del río no llegó, pero quedó cerca';
    return 'Ese día el agua del río sí llegó';
  }
  if (!perspective || tone === 'unknown') return TONE_TITLE[tone];
  if (tone === 'safe') return 'Según la perspectiva, no le llegaría ni en el peor caso razonable (muy incierto)';
  if (tone === 'near') return 'Según la perspectiva, con lo más probable no llega pero queda cerca (muy incierto). Estate atento';
  return 'Según la perspectiva, con lo más probable sí le llega (muy incierto)';
}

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
  /** Perspectiva estacional publicada: se usa SOLO para fechas a más de 14 días. */
  outlook?: Outlook | null;
  outlookMode?: OutlookMode;
  /** Perspectivas de las otras estaciones (S27): el perfil del río las usa en vez de deducirlas de Asunción. */
  stationOutlooks?: Readonly<Record<string, Outlook | null | undefined>> | null;
  /** Serie histórica (DMH + reconstruida): para fechas anteriores a hoy (S22). Sin ella solo se usan las lecturas de la DMH. */
  history?: LevelHistory | null;
}

export type RiverSource = 'observado' | 'parana' | 'dmh' | 'dmh-sostenido' | 'amortiguada' | 'lineal' | 'perspectiva' | PastSource;

/** «río en Asunción 8,26 m» (o con rango «entre a y b m») para la cabecera de la simulación. */
export function levelSummary(l: LevelEstimate): string {
  return Math.abs(l.high - l.low) < 0.005 ? `río en Asunción ${meters(l.central)} m` : `río en Asunción ${meters(l.central)} m (entre ${meters(l.low)} y ${meters(l.high)})`;
}

/** Etiqueta corta de la fuente de un día, para el ▶ («medido», «reconstruido», «pronóstico»…). */
export function riverSourceTag(r: RiverForDate): string {
  if (!r.ok) return 'sin dato';
  switch (r.source) {
    case 'medido':
    case 'observado':
      return 'medido (DMH)';
    case 'reconstruido':
      return 'reconstruido';
    case 'interpolado':
      return 'reconstruido (interpolado)';
    case 'prensa':
      return 'prensa';
    case 'dmh':
      return r.scenario === 'pesimista' ? 'pronóstico DMH, caso pesimista' : 'pronóstico oficial DMH';
    case 'parana':
      return r.scenario === 'pesimista' ? 'Paraná, caso pesimista' : r.scenario === 'ritmo' ? 'Paraná, al ritmo de la semana' : r.daysAhead > 0 ? 'Paraná: última lectura, sin pronóstico' : 'Paraná, medido';
    case 'perspectiva':
      return r.scenario === 'pesimista' ? 'perspectiva, caso pesimista' : 'perspectiva';
    default:
      return r.scenario === 'pesimista' ? 'estimación propia, caso pesimista' : r.scenario === 'ritmo' ? 'estimación propia, al ritmo de la semana' : 'estimación propia';
  }
}

/** Escenario que elige la persona: alimenta TODA la simulación. */
export type CitizenScenario = 'probable' | 'pesimista' | 'ritmo';

export const SCENARIO_LABEL: Record<CitizenScenario, string> = {
  probable: 'Lo más probable',
  pesimista: 'Pesimista razonable (se superaría solo 1 de cada 10 veces)',
  ritmo: 'Si sigue subiendo al ritmo de la última semana',
};

/** Rótulo corto para cabeceras y textos compartidos (null para lo más probable). */
export function scenarioShortLabel(s: CitizenScenario): string | null {
  return s === 'pesimista' ? 'caso pesimista razonable (se superaría solo 1 de cada 10 veces)' : s === 'ritmo' ? 'si sigue subiendo al ritmo de la última semana' : null;
}

export type RiverForDate =
  | {
      ok: true;
      source: RiverSource;
      level: LevelEstimate;
      /** Texto corto de la fuente, para mostrar a la gente. */
      sourceText: string;
      /** Aclaración del supuesto usado (se muestra bajo el dato). */
      assumption: string | null;
      /** Avisos propios de esta estimación. */
      cautions: string[];
      daysAhead: number;
      /** Frase lista para mostrar (solo `perspectiva`). */
      sentence?: string;
      /** Aviso «menos confiable» de la perspectiva para esta fecha (pantalla, cabecera y exportación). */
      lowConfidence?: string;
      /** Escenario elegido, solo si no es el más probable (para rotular encabezados y exportaciones). */
      scenario?: Exclude<CitizenScenario, 'probable'>;
    }
  | { ok: false; kind: 'horizon' | 'insufficient' | 'nodata'; reason: string };

const NO_HORIZON = 'Más allá de 2 semanas nadie puede estimarlo con datos; ni nosotros ni el pronóstico oficial.';

const bandAt = (rows: readonly TrendBandRow[] | undefined, h: number): TrendBandRow | null => rows?.find((r) => r.h === h) ?? null;

/** Pronóstico oficial DMH vigente (no vencido), si hay. */
function activeDmh(presets: readonly ScenarioPreset[], today: string): ScenarioPreset | null {
  const p = presets.find((x) => x.kind === 'projection' && x.target_date);
  return p?.target_date && diffDays(today, p.target_date) >= 0 ? p : null;
}

/**
 * Regla de proyección ciudadana (más prudente que la tendencia lineal, que exagera a 2 semanas):
 * 1. hoy: nivel observado.
 * 2. hasta la fecha del pronóstico oficial DMH: interpolación lineal observado → DMH; banda 0 → p10/p90 del backtest
 *    (sin superar el rango de la DMH si lo trae).
 * 3. después de esa fecha: el último valor DMH se mantiene; la banda se ensancha con p10/p90 a h = días desde esa fecha.
 * 4. sin DMH vigente: tendencia de 7 días amortiguada (φ elegido por backtest 2021–2025).
 * El «peor caso» (tendencia lineal) va aparte en `worstCaseRiver` y nunca alimenta la respuesta principal.
 */
export function riverForDate(i: RiverInput): RiverForDate {
  const r = riverForDateRaw(i);
  // S24: la fecha acompaña al nivel para que la superficie del río use las lecturas de las otras estaciones de ese día.
  return r.ok ? { ...r, level: { ...r.level, date: i.date } } : r;
}

function riverForDateRaw(i: RiverInput): RiverForDate {
  const daysAhead = diffDays(i.today, i.date);
  if (daysAhead < 0) {
    // Pasado (S22): medido por la DMH → reconstruido con su σ → interpolado → sin dato. El futuro sigue igual, más abajo.
    const p = pastLevel(i.date, i.history ?? null, i.observations);
    if (!p.ok) return { ok: false, kind: 'nodata', reason: p.reason };
    return { ok: true, source: p.source, level: p.level, sourceText: p.sourceText, assumption: p.assumption, cautions: p.cautions, daysAhead, sentence: pastSentence(i.date, p) };
  }
  if (daysAhead > MAX_HORIZON_DAYS) {
    const o = usableOutlook(i.outlook, i.today);
    if (!o) return { ok: false, kind: 'horizon', reason: NO_HORIZON };
    const l = outlookLevelOn(o, i.date, i.outlookMode ?? 'probable');
    if (!l) return { ok: false, kind: 'horizon', reason: `La perspectiva publicada llega hasta el ${dayMonth(outlookEnd(o))}; para esa fecha no hay estimación.` };
    const cautions = [OUTLOOK_NOTICE, 'Perspectiva a meses: muy incierta. No sabe cuánto va a llover.'];
    if (l.longRange) cautions.push('Horizonte largo: la evaluación del modelo es más débil.');
    if (o.extrapolation?.flag) cautions.push(o.extrapolation.note);
    const stations = stationLevelsOn(i.stationOutlooks, i.date, i.today, i.outlookMode ?? 'probable');
    return {
      ok: true,
      source: 'perspectiva',
      level: stations ? { ...l.level, stations } : l.level,
      sourceText: `Perspectiva experimental, no oficial (${i.outlookMode === 'pesimista' ? 'caso pesimista razonable: percentil 90' : 'mediana con banda 10–90 %'})`,
      ...(i.outlookMode === 'pesimista' ? { scenario: 'pesimista' as const } : {}),
      assumption: 'Más allá de 2 semanas no hay pronóstico oficial: esto es una perspectiva estadística (años parecidos y estado actual del río y la cuenca), muy incierta.',
      cautions,
      daysAhead,
      sentence: outlookSentence(i.date, l),
      ...(l.lowConfidence ? { lowConfidence: l.lowConfidence } : {}),
    };
  }
  const last = i.observations[i.observations.length - 1];
  if (!last) return { ok: false, kind: 'insufficient', reason: 'No hay lecturas publicadas del río.' };
  if (diffDays(last.date, i.date) < 0) return { ok: false, kind: 'insufficient', reason: 'La fecha es anterior a la última lectura.' };
  if (i.date === last.date) {
    return { ok: true, source: 'observado', level: { central: last.value, low: last.value, high: last.value }, sourceText: `Lectura observada del ${dayMonth(last.date)}`, assumption: null, cautions: [], daysAhead };
  }
  const h = diffDays(last.date, i.date);
  const w7 = i.trend?.windows['7'];
  const dmh = activeDmh(i.presets, i.today);

  if (dmh?.target_date) {
    const [rlo, rhi] = dmh.range_m ?? [dmh.level_m, dmh.level_m];
    const total = diffDays(last.date, dmh.target_date);
    const issued = dmh.issued_on ? ` (emitido el ${dayMonth(dmh.issued_on)})` : '';
    const rangeNote = dmh.range_m && dmh.range_verified === false ? 'El rango del pronóstico oficial lo informó la coordinación del proyecto y no figura en la nota consultada.' : null;
    if (i.date === dmh.target_date) {
      return { ok: true, source: 'dmh', level: { central: dmh.level_m, low: rlo, high: rhi }, sourceText: `Según el pronóstico oficial de la DMH${issued}`, assumption: rangeNote, cautions: [], daysAhead };
    }
    if (total > 0 && diffDays(i.date, dmh.target_date) > 0) {
      const f = h / total;
      const central = last.value + f * (dmh.level_m - last.value);
      const row = bandAt(w7, h);
      if (!row) return { ok: false, kind: 'insufficient', reason: `Sin banda de error calculada para ${h} días.` };
      // La banda no supera la incertidumbre propia de la DMH.
      const low = central + Math.max(row.p10, rlo - dmh.level_m);
      const high = central + Math.min(row.p90, rhi - dmh.level_m);
      return { ok: true, source: 'dmh', level: { central, low, high }, sourceText: `Según el pronóstico oficial de la DMH${issued}: se acerca de la lectura de hoy a ${meters(dmh.level_m)} m el ${dayMonth(dmh.target_date)}`, assumption: rangeNote, cautions: [], daysAhead };
    }
    // Después del horizonte de la DMH: el último valor oficial se mantiene.
    const hh = diffDays(dmh.target_date, i.date);
    const row = bandAt(w7, hh);
    if (!row) return { ok: false, kind: 'insufficient', reason: `Sin banda de error calculada para ${hh} días.` };
    return {
      ok: true,
      source: 'dmh-sostenido',
      level: { central: dmh.level_m, low: rlo + row.p10, high: rhi + row.p90 },
      sourceText: `Estimación propia (no oficial) a partir del último pronóstico de la DMH (${dayMonth(dmh.target_date)}, ${meters(dmh.level_m)} m)`,
      assumption: `Después del ${dayMonth(dmh.target_date)} no hay pronóstico oficial: suponemos que el río se mantiene cerca de ese nivel. Podría seguir subiendo o empezar a bajar.${rangeNote ? ` ${rangeNote}` : ''}`,
      cautions: [],
      daysAhead,
    };
  }

  // Sin pronóstico oficial vigente: tendencia de 7 días amortiguada.
  const tr = i.trend ? trendProjection(i.observations, 7, i.date, i.trend) : null;
  if (!tr || !tr.ok) return { ok: false, kind: 'insufficient', reason: tr && !tr.ok ? tr.reason : 'Falta el archivo de error de la tendencia (backtest).' };
  const d = i.trend?.damped;
  const row = bandAt(d?.bands, h);
  if (!d || !row) {
    // Contrato viejo sin bloque amortiguado: se cae a la recta, avisando.
    const lin = linearRiver(i);
    return lin.ok ? { ...lin, cautions: [...lin.cautions, 'No hay cálculo de tendencia amortiguada publicado: se usa la recta, que puede exagerar.'] } : lin;
  }
  let sum = 0;
  for (let k = 1; k <= h; k++) sum += d.phi ** k;
  const central = last.value + tr.slopePerDay * sum;
  return {
    ok: true,
    source: 'amortiguada',
    level: { central, low: central + row.p10, high: central + row.p90 },
    sourceText: 'Estimación propia (no oficial): tendencia de los últimos 7 días, que se va frenando',
    assumption: `No hay pronóstico oficial vigente para esa fecha: suponemos que el ritmo de subida o bajada actual se va frenando (factor ${String(d.phi).replace('.', ',')}, elegido con datos 2021–2025).`,
    cautions: [],
    daysAhead,
  };
}

function linearRiver(i: RiverInput): RiverForDate {
  const daysAhead = diffDays(i.today, i.date);
  const est = estimateLevel({ source: 'tendencia', date: i.date, today: i.today, windowDays: 7, manualLevel: null, presetId: null, observations: i.observations, presets: i.presets, trend: i.trend });
  if (!est.ok) return { ok: false, kind: 'insufficient', reason: est.reason };
  return { ok: true, source: 'lineal', level: est.level, sourceText: 'Tendencia lineal de los últimos 7 días, sin freno (poco probable)', assumption: null, cautions: [], daysAhead };
}

/**
 * «Peor caso»: la recta de los últimos 7 días sin freno. Solo para el interruptor secundario;
 * la respuesta principal (verde/amarillo/rojo) nunca lo usa.
 */
export function worstCaseRiver(i: RiverInput): RiverForDate {
  const daysAhead = diffDays(i.today, i.date);
  if (daysAhead < 0) return { ok: false, kind: 'insufficient', reason: 'El peor caso se calcula solo hacia adelante.' };
  if (daysAhead > MAX_HORIZON_DAYS) return { ok: false, kind: 'horizon', reason: NO_HORIZON };
  const r = linearRiver(i);
  if (!r.ok) return r;
  const record = i.presets.filter((p) => p.kind === 'observed_peak').reduce((a, p) => Math.max(a, p.level_m), 0);
  const cautions: string[] = [];
  if (record > 0 && r.level.high > record) {
    cautions.push(`Supera la gran crecida de 1983 (${meters(record)} m). Es poco probable pero posible.`);
  } else if (i.trend && r.level.central > i.trend.training.max_level_m) {
    cautions.push('Es más alto que todo lo que vio el cálculo de errores (datos 2021–2025): la incertidumbre real puede ser mayor.');
  }
  return { ...r, level: { ...r.level, date: i.date }, cautions, scenario: 'ritmo' };
}

const RITMO_HORIZON = 'Este escenario solo se puede calcular para las próximas 2 semanas.';

/**
 * Nivel del río según el escenario elegido (alimenta toda la simulación).
 * - `probable`: `riverForDate` tal cual.
 * - `pesimista`: p90 («se superaría solo 1 de cada 10 veces»). >14 días: el p90 de la perspectiva; ≤14 días: el extremo alto de la banda.
 *   Hoy (lectura observada) y el pasado (medido/reconstruido) no cambian.
 * - `ritmo`: recta de 7 días sin freno (`worstCaseRiver`), solo hasta 14 días.
 */
export function riverForScenario(i: RiverInput, scenario: CitizenScenario): RiverForDate {
  const daysAhead = diffDays(i.today, i.date);
  if (scenario === 'probable' || daysAhead < 0) return riverForDate({ ...i, outlookMode: 'probable' });
  if (scenario === 'ritmo') {
    if (daysAhead > MAX_HORIZON_DAYS) return { ok: false, kind: 'horizon', reason: RITMO_HORIZON };
    if (daysAhead === 0) return riverForDate({ ...i, outlookMode: 'probable' });
    return worstCaseRiver(i);
  }
  if (daysAhead > MAX_HORIZON_DAYS) return riverForDate({ ...i, outlookMode: 'pesimista' });
  const r = riverForDate({ ...i, outlookMode: 'probable' });
  if (!r.ok || r.source === 'observado') return r;
  const hi = r.level.high;
  const note = 'Caso pesimista razonable: el nivel alto de la banda, que se superaría solo 1 de cada 10 veces.';
  return {
    ...r,
    level: { ...r.level, central: hi, low: hi, high: hi },
    sourceText: `${r.sourceText} · caso pesimista razonable (percentil 90)`,
    assumption: r.assumption ? `${note} ${r.assumption}` : note,
    scenario: 'pesimista',
  };
}

/* ---------- Respuesta por lugar ---------- */

export type PlaceTerrain =
  | { status: 'ok'; connectLevel: number; /** Altura del DSM en el punto (m s.n.m.), si se pudo leer. */ elevation?: number | null }
  | { status: 'outside' }
  | { status: 'nodata' }
  | { status: 'error'; message: string };

export type PlaceAnswer =
  | {
      tone: 'safe' | 'near' | 'likely';
      band: WaterBand;
      marginCentral: number;
      marginMin: number;
      marginMax: number;
      /** ¿El agua del nivel más probable llega al lugar? (la misma cota que pinta el mapa en azul) */
      reachesCentral: boolean;
      /** ¿Llega en el peor caso razonable? (la misma cota del rayado ámbar) */
      reachesWorst: boolean;
      /** Altura del agua sobre el relieve del DSM en el punto, si llega (m); si no hay altura de DSM, mínimo conocido. */
      depthCentralM: number | null;
      depthWorstM: number | null;
    }
  | { tone: 'unknown'; why: 'outside' | 'nodata' | 'river' | 'error'; detail: string };

/**
 * Regla 🟢🟡🔴 (única, usada por texto, color de marcador y tira de días):
 * 🔴 `likely`: el agua del nivel MÁS PROBABLE llega (conexión ≤ cota central) — es lo que pinta el mapa en azul.
 * 🟡 `near`:   con lo más probable no llega, pero sí en el peor caso razonable (conexión ≤ cota alta + incertidumbre),
 *              o el margen sobre ese peor caso es menor que `SAFETY_MARGIN_M`.
 * 🟢 `safe`:   el terreno queda más de `SAFETY_MARGIN_M` por encima del peor caso razonable.
 */
export function classifyPlain(connectLevel: number, band: WaterBand): 'safe' | 'near' | 'likely' {
  if (connectLevel <= band.central) return 'likely';
  return connectLevel > band.high + SAFETY_MARGIN_M ? 'safe' : 'near';
}

/** `opts.band`: banda del agua ya calculada (Paraná y último tramo, S31); `opts.covered`: dónde hay mapa, para el texto de «fuera». */
export function answerForPlace(gauge: ScenarioGauge, river: RiverForDate, terrain: PlaceTerrain, lat: number, opts: { band?: WaterBand | null; covered?: string } = {}): PlaceAnswer {
  if (terrain.status === 'outside') return { tone: 'unknown', why: 'outside', detail: `El mapa de inundación por el río todavía no cubre esta zona (hoy solo ${opts.covered ?? 'Gran Asunción y Limpio'}). Más abajo ves la estación del río más cercana y la lluvia.` };
  if (terrain.status === 'nodata') return { tone: 'unknown', why: 'nodata', detail: 'No hay dato de relieve en ese punto.' };
  if (terrain.status === 'error') return { tone: 'unknown', why: 'error', detail: terrain.message };
  if (!river.ok) return { tone: 'unknown', why: 'river', detail: river.reason };
  const band = opts.band ?? waterBand(gauge, river.level, lat);
  const m = connectMargin(terrain.connectLevel, band);
  let tone = classifyPlain(terrain.connectLevel, band);
  // Perspectiva (> 14 días): conservadora. El verde exige un margen extra sobre el peor caso razonable.
  if (river.source === 'perspectiva' && tone === 'safe' && terrain.connectLevel <= band.high + SAFETY_MARGIN_M + OUTLOOK_EXTRA_MARGIN_M) tone = 'near';
  const ground = terrain.elevation ?? terrain.connectLevel;
  const reachesCentral = terrain.connectLevel <= band.central;
  const reachesWorst = terrain.connectLevel <= band.high;
  return {
    tone,
    band,
    marginCentral: m.central,
    marginMin: m.min,
    marginMax: m.max,
    reachesCentral,
    reachesWorst,
    depthCentralM: reachesCentral ? Math.max(0, band.central - ground) : null,
    depthWorstM: reachesWorst ? Math.max(0, band.high - ground) : null,
  };
}

/** «unos 40 cm» / «unos 1,3 m» / «menos de 10 cm». El DSM incluye edificios y árboles: se redondea a propósito. */
export function depthText(m: number): string {
  if (m < 0.05) return 'menos de 10 cm';
  if (m < 1) return `unos ${Math.max(10, Math.round((m * 100) / 10) * 10)} cm`;
  return `unos ${meters(Math.round(m * 10) / 10, 1)} m`;
}

/** Primera línea de la tarjeta: respuesta sí/no para el caso MÁS PROBABLE (en pasado si la fecha ya pasó). */
export function centralVerdict(a: PlaceAnswer, perspective: boolean, past = false): string {
  if (a.tone === 'unknown') return a.why === 'outside' ? 'El mapa del río todavía no cubre esta zona' : a.why === 'river' && past ? 'Sin dato del río ese día' : 'Sin datos suficientes';
  if (past) {
    if (a.reachesCentral) return `Ese día el agua del río SÍ llegó a este lugar, ${depthText(a.depthCentralM ?? 0)}, según el relieve`;
    return 'Ese día el agua del río NO llegó a este lugar, según el relieve';
  }
  const pre = perspective ? 'Según la perspectiva (muy incierta), con' : 'Con';
  if (a.reachesCentral) return `${pre} lo más probable, el agua SÍ llega a este lugar, ${depthText(a.depthCentralM ?? 0)}`;
  return `${pre} lo más probable, el agua NO llega a este lugar`;
}

/** Segunda línea, aparte: el peor caso razonable (en pasado: contando la incertidumbre de la reconstrucción y del relieve). */
export function worstVerdict(a: PlaceAnswer, past = false): string {
  if (a.tone === 'unknown') return '';
  if (past) {
    if (a.reachesWorst) return `Contando la incertidumbre, ese día SÍ habría llegado, ${depthText(a.depthWorstM ?? 0)}.`;
    if (a.tone === 'near') return `Contando la incertidumbre, no habría llegado, pero quedó cerca (menos de ${meters(SAFETY_MARGIN_M, 0)} m de margen).`;
    return 'Contando la incertidumbre, tampoco habría llegado.';
  }
  if (a.reachesWorst) return `En el peor caso razonable: SÍ llega, ${depthText(a.depthWorstM ?? 0)}.`;
  if (a.tone === 'near') return `En el peor caso razonable no llega, pero queda cerca (menos de ${meters(SAFETY_MARGIN_M, 0)} m de margen).`;
  return 'En el peor caso razonable tampoco llega.';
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

export function gapSentence(marginCentral: number, past = false): string {
  const r = round05(marginCentral);
  if (Math.abs(marginCentral) < 0.25) return past ? 'El agua llegó aproximadamente al mismo nivel que tu lugar.' : 'El agua llegaría aproximadamente al mismo nivel que tu lugar.';
  const txt = meters(Math.abs(r), 1).replace(',0', '');
  const unit = Math.abs(r) === 1 ? 'metro' : 'metros';
  if (marginCentral > 0) return past ? `Al agua le faltaron aproximadamente ${txt} ${unit} para llegar a tu lugar (${everydayEquivalent(r)}).` : `Al agua le faltarían aproximadamente ${txt} ${unit} para llegar a tu lugar (${everydayEquivalent(r)}).`;
  return past ? `El agua superó ese punto por aproximadamente ${txt} ${unit} (${everydayEquivalent(r)}).` : `El agua podría superar ese punto por aproximadamente ${txt} ${unit} (${everydayEquivalent(r)}).`;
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
