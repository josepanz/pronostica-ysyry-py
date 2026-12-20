import type { EvalMetric, EvalPeriodName, EvalSubset, Evaluation } from './contracts';

export const MODEL_LABEL: Record<string, string> = {
  persistence: 'Persistencia',
  persistence_trend: 'Persistencia con tendencia',
  moving_average: 'Media móvil',
  ridge_lags: 'Ridge con rezagos',
  ar: 'Autorregresivo (AR)',
  hist_gradient_boosting: 'HistGradientBoosting',
  ridge_lags_capped: 'Ridge con rezagos limitados',
  ridge_diff_capped: 'Ridge en diferencias',
  ar_capped: 'AR con rezagos limitados',
  hgb_capped: 'HistGradientBoosting con rezagos limitados',
  hgb_diff_capped: 'HistGradientBoosting en diferencias',
};

export const SUBSET_LABEL: Record<EvalSubset, string> = {
  all: 'Todos los casos',
  crecida: 'Crecida (nivel alto)',
  normal: 'Normal',
};

export function modelLabel(id: string): string {
  return MODEL_LABEL[id] ?? id;
}

export function formatNum(value: number | null, digits = 3): string {
  return value === null ? 'n/d' : value.toFixed(digits).replace('.', ',');
}

export function formatPct(value: number | null): string {
  return value === null ? 'n/d' : `${(value * 100).toFixed(0)} %`;
}

export function select(ev: Evaluation, period: EvalPeriodName, subset: EvalSubset): EvalMetric[] {
  return ev.metrics.filter((m) => m.period === period && m.subset === subset);
}

export function horizons(ev: Evaluation): number[] {
  return [...ev.protocol.horizons_days].sort((a, b) => a - b);
}

export function modelIds(ev: Evaluation): string[] {
  return ev.models.map((m) => m.id);
}

export function find(metrics: EvalMetric[], model: string, horizon: number): EvalMetric | undefined {
  return metrics.find((m) => m.model === model && m.horizon === horizon);
}

/** Mejor modelo (menor MAE; empate → id) por horizonte, sin contar la persistencia como "modelo". */
export function bestByHorizon(metrics: EvalMetric[], hs: number[]): Map<number, EvalMetric> {
  const out = new Map<number, EvalMetric>();
  for (const h of hs) {
    const c = metrics
      .filter((m) => m.horizon === h && m.model !== 'persistence')
      .sort((a, b) => a.mae - b.mae || a.model.localeCompare(b.model));
    if (c[0]) out.set(h, c[0]);
  }
  return out;
}

export interface MaeChartModel {
  horizons: number[];
  series: { model: string; label: string; values: (number | null)[] }[];
}

/** Una serie por modelo, valor `null` si no hay métrica (la línea no se une). */
export function buildMaeChartModel(ev: Evaluation, period: EvalPeriodName, subset: EvalSubset): MaeChartModel {
  const hs = horizons(ev);
  const metrics = select(ev, period, subset);
  return {
    horizons: hs,
    series: modelIds(ev).map((id) => ({
      model: id,
      label: modelLabel(id),
      values: hs.map((h) => find(metrics, id, h)?.mae ?? null),
    })),
  };
}

export const SKIP_REASON_LABEL = {
  missing_input: 'orígenes con huecos en los 28 días previos',
  missing_truth: 'pares origen–horizonte sin observación real que comparar',
  beyond_period_end: 'pares origen–horizonte cuya verdad cae fuera del período evaluado',
} as const;
