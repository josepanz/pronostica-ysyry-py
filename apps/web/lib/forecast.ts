import type { Forecast, ForecastInput, ForecastValue, Series } from './contracts';
import { formatNum } from './evaluation';

export const FORECAST_NOTICE =
  'Pronóstico experimental de nivel en la escala hidrométrica de la estación. No es una alerta oficial ni indica profundidad de agua en ningún barrio.';

export const UNCALIBRATED_LABEL = 'intervalo no calibrado';

const DAY_MS = 86_400_000;
const toMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
const toDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export interface ForecastChartModel {
  dates: string[];
  observed: (number | null)[];
  p50: (number | null)[];
  /** p10 y ancho de la banda (p90 − p10) para apilar y sombrear solo el ancho. */
  bandLow: (number | null)[];
  bandWidth: (number | null)[];
}

/** Últimos `recentDays` días de observaciones + los días pronosticados, en un eje diario continuo. */
export function buildForecastChartModel(series: Series, fc: Forecast, recentDays = 30): ForecastChartModel {
  const origin = toMs(fc.origin_date);
  const start = origin - (recentDays - 1) * DAY_MS;
  const byDate = new Map(series.observations.map((o) => [o.date, o.value]));
  const byValid = new Map(fc.values.map((v) => [v.valid_date, v]));
  const last = fc.values.reduce((m, v) => Math.max(m, toMs(v.valid_date)), origin);
  const m: ForecastChartModel = { dates: [], observed: [], p50: [], bandLow: [], bandWidth: [] };
  for (let t = start; t <= last; t += DAY_MS) {
    const d = toDate(t);
    const v = byValid.get(d);
    m.dates.push(d);
    m.observed.push(t <= origin ? (byDate.get(d) ?? null) : null);
    // el p50 arranca en el último valor observado para que la línea punteada salga de lo medido
    m.p50.push(v ? v.p50 : d === fc.origin_date ? (byDate.get(d) ?? null) : null);
    m.bandLow.push(v ? v.p10 : null);
    m.bandWidth.push(v ? v.p90 - v.p10 : null);
  }
  return m;
}

export interface SkillRow {
  lead: number;
  model: string | null;
  mase: number | null;
  coverage: number | null;
  published: boolean;
  calibrated: boolean | null;
  note: string | null;
}

/** Una fila por horizonte con habilidad de backtest, cobertura en test y por qué (no) se publicó. */
export function skillRows(fc: Forecast): SkillRow[] {
  const cov = new Map(fc.skill_summary.coverage_test.map((c) => [c.lead_days, c.coverage]));
  const val = new Map<number, ForecastValue>(fc.values.map((v) => [v.lead_days, v]));
  const held = new Map(fc.guards.horizons_withheld.map((h) => [h.lead_days, h.reason]));
  return fc.skill_summary.mase_backtest.map((s) => {
    const v = val.get(s.lead_days);
    return {
      lead: s.lead_days,
      model: s.model_id,
      mase: s.mase,
      coverage: cov.get(s.lead_days) ?? null,
      published: v !== undefined,
      calibrated: v ? v.interval_calibrated : null,
      note: held.get(s.lead_days) ?? null,
    };
  });
}

export interface VerifiedRow {
  origin: string;
  valid: string;
  lead: number;
  p50: number;
  observed: number;
  error: number;
  inside: boolean;
}

export interface VerificationSummary {
  n: number;
  mae: number | null;
  coverage: number | null;
}

export function verifiedRows(archive: Forecast[]): VerifiedRow[] {
  return archive.flatMap((fc) =>
    (fc.verification?.items ?? []).map((i) => ({
      origin: fc.origin_date,
      valid: i.valid_date,
      lead: i.lead_days,
      p50: i.error + i.observed,
      observed: i.observed,
      error: i.error,
      inside: i.inside_interval,
    })),
  );
}

export function summarizeVerification(rows: VerifiedRow[]): VerificationSummary {
  if (rows.length === 0) return { n: 0, mae: null, coverage: null };
  return {
    n: rows.length,
    mae: rows.reduce((s, r) => s + Math.abs(r.error), 0) / rows.length,
    coverage: rows.filter((r) => r.inside).length / rows.length,
  };
}

export function anyUncalibrated(fc: Forecast): boolean {
  return fc.values.some((v) => !v.interval_calibrated);
}

export function formatBand(v: ForecastValue): string {
  return `${formatNum(v.p10, 2)} – ${formatNum(v.p90, 2)} m`;
}

function whenText(days: number): string {
  return days === 0 ? 'de hoy' : days === 1 ? 'de ayer' : `de hace ${days} días`;
}

function inputText(i: ForecastInput): string {
  const times = i.days_before.map(whenText);
  return `${i.name} (${times.length > 1 ? `${times.slice(0, -1).join(', ')} y ${times[times.length - 1]}` : times[0]})`;
}

/** «Usa: nivel de hoy + Concepción (de hoy y de hace 3 días) + …», en lenguaje simple. */
export function usesSentence(v: ForecastValue): string {
  return ['Usa: nivel de hoy y de los días anteriores de esta estación', ...(v.inputs ?? []).map(inputText)].join(' + ') + '.';
}

/** Plazos consecutivos que usan exactamente lo mismo, agrupados para no repetir la frase. */
export function usesByHorizon(fc: Forecast): { from: number; to: number; text: string }[] {
  const out: { from: number; to: number; text: string }[] = [];
  for (const v of fc.values) {
    const text = usesSentence(v);
    const last = out[out.length - 1];
    if (last && last.text === text && last.to === v.lead_days - 1) last.to = v.lead_days;
    else out.push({ from: v.lead_days, to: v.lead_days, text });
  }
  return out;
}
