import type { GlofasForecast, GlofasSeries, PressLevels, Series } from './contracts';

/** Estación DMH → punto GloFAS publicado (`glofas/{punto}.json`). Ver pipelines/config/glofas_points.yml. */
export const STATION_GLOFAS_POINT: Record<string, string> = {
  'dmh-2000086033': 'bahia-negra',
  'dmh-2000086010': 'fuerte-olimpo',
  'dmh-2000086088': 'vallemi',
  'dmh-2000086134': 'concepcion',
  'dmh-2000086183': 'rosario',
  'dmh-2000086218': 'asuncion',
  'dmh-2000086211': 'villeta',
  'dmh-2000086254': 'alberdi',
  'dmh-2000086255': 'pilar',
};

/** El gráfico arranca en el inicio del año del evento (el hueco de datos oficiales va de 2026-01 a 2026-12-05). */
export const MODEL_CHART_FROM = '2026-01-01';

export interface PressPoint {
  date: string;
  value: number;
  verified: boolean | null;
  outlet: string;
  url: string;
}

export interface ModelChartModel {
  dates: string[];
  dmh: (number | null)[];
  press: (PressPoint | null)[];
  glofasOperational: (number | null)[];
  forecast: { p10: (number | null)[]; p50: (number | null)[]; p90: (number | null)[] };
  forecastStart: string | null;
}

function dayRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

/** Une, sobre un eje diario común, el nivel DMH, la prensa (serie aparte), el caudal GloFAS y su pronóstico. Sin interpolar. */
export function buildModelChart(
  level: Series,
  glofas: GlofasSeries,
  forecast: GlofasForecast | null,
  press: PressLevels | null,
  from: string = MODEL_CHART_FROM,
): ModelChartModel {
  const lv = new Map(level.observations.map((o) => [o.date, o.value]));
  const gl = new Map([...glofas.operational, ...glofas.reanalysis].map(([d, v]) => [d, v]));
  const fc = new Map((forecast?.rows ?? []).map((r) => [r[0], r]));
  const pr = new Map<string, PressPoint>();
  for (const r of press?.records ?? []) {
    pr.set(r.reading_date, { date: r.reading_date, value: r.level_m, verified: r.quote_verified, outlet: r.outlet, url: r.url });
  }
  const lastDates = [
    ...level.observations.slice(-1).map((o) => o.date),
    ...glofas.operational.slice(-1).map((r) => r[0]),
    ...(forecast?.rows ?? []).slice(-1).map((r) => r[0]),
    ...(press?.records ?? []).slice(-1).map((r) => r.reading_date),
  ].sort();
  const to = lastDates[lastDates.length - 1] ?? from;
  const dates = dayRange(from, to);
  return {
    dates,
    dmh: dates.map((d) => lv.get(d) ?? null),
    press: dates.map((d) => pr.get(d) ?? null),
    glofasOperational: dates.map((d) => (fc.has(d) ? null : (gl.get(d) ?? null))),
    forecast: {
      p10: dates.map((d) => fc.get(d)?.[3] ?? null),
      p50: dates.map((d) => fc.get(d)?.[5] ?? null),
      p90: dates.map((d) => fc.get(d)?.[7] ?? null),
    },
    forecastStart: forecast?.rows[0]?.[0] ?? null,
  };
}
