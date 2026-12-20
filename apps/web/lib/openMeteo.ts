import { z } from 'zod';
import { OPEN_METEO_URL } from './config';

export const FORECAST_LABEL = 'Pronóstico de lluvia (Open-Meteo) — no es un pronóstico del nivel del río';
export const OPEN_METEO_ATTRIBUTION = 'Weather data by Open-Meteo.com (CC BY 4.0)';
export const OPEN_METEO_LINK = 'https://open-meteo.com/';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Solo lo que usamos del cuerpo de respuesta; los campos de cabecera de Open-Meteo (lat, lon, etc.) se ignoran. */
const responseSchema = z.object({
  daily: z
    .object({
      time: z.array(date),
      precipitation_sum: z.array(z.number().nullable()),
      precipitation_probability_max: z.array(z.number().nullable()),
    })
    .strict(),
  daily_units: z.object({ precipitation_sum: z.string() }).loose(),
});

export interface ForecastDay {
  date: string;
  precipitationMm: number | null;
  probabilityPct: number | null;
}
export type ForecastResult =
  | { status: 'ok'; days: ForecastDay[] }
  | { status: 'error'; message: string };

export function buildForecastUrl(lat: number, lon: number, base: string = OPEN_METEO_URL): string {
  const q = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    daily: 'precipitation_sum,precipitation_probability_max',
    forecast_days: '7',
    timezone: 'America/Asuncion',
  });
  return `${base}?${q.toString()}`;
}

export function parseForecast(json: unknown): ForecastResult {
  const parsed = responseSchema.safeParse(json);
  if (!parsed.success) return { status: 'error', message: 'La respuesta de Open-Meteo no tiene el formato esperado.' };
  const { daily, daily_units } = parsed.data;
  if (daily_units.precipitation_sum !== 'mm') {
    return { status: 'error', message: `Unidad inesperada (${daily_units.precipitation_sum}); se esperaba mm.` };
  }
  const n = daily.time.length;
  if (daily.precipitation_sum.length !== n || daily.precipitation_probability_max.length !== n) {
    return { status: 'error', message: 'La respuesta de Open-Meteo tiene series de distinto largo.' };
  }
  return {
    status: 'ok',
    days: daily.time.map((d, i) => ({
      date: d,
      precipitationMm: daily.precipitation_sum[i] ?? null,
      probabilityPct: daily.precipitation_probability_max[i] ?? null,
    })),
  };
}

const cache = new Map<string, Promise<ForecastResult>>();

/** Consulta por punto con caché en memoria (clave: coordenadas a ~1 km). Las fallas no se cachean. */
export function fetchForecast(
  lat: number,
  lon: number,
  fetchImpl: typeof fetch = fetch,
  base: string = OPEN_METEO_URL,
): Promise<ForecastResult> {
  const key = `${base}|${lat.toFixed(2)}|${lon.toFixed(2)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const p = (async (): Promise<ForecastResult> => {
    try {
      const response = await fetchImpl(buildForecastUrl(lat, lon, base));
      if (!response.ok) return { status: 'error', message: `Open-Meteo respondió HTTP ${response.status}.` };
      return parseForecast(await response.json());
    } catch (error) {
      return { status: 'error', message: `No se pudo consultar Open-Meteo (${error instanceof Error ? error.message : 'error'}).` };
    }
  })();
  cache.set(key, p);
  void p.then((r) => {
    if (r.status === 'error') cache.delete(key);
  });
  return p;
}

export function clearForecastCache(): void {
  cache.clear();
}
