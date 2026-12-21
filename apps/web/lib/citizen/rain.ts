/**
 * Lluvia por lugar (S20): pronóstico Open-Meteo a 16 días, consultado desde el navegador del usuario.
 * Funciones puras (URL, parseo, umbrales, frases) + un fetch con caché en memoria.
 * Atribución: Weather data by Open-Meteo.com (CC BY 4.0).
 */
import { z } from 'zod';
import { OPEN_METEO_URL } from '../config';
import { addDays, diffDays } from '../scenarios/trend';

export const RAIN_HORIZON_DAYS = 16;

/**
 * Umbrales de «lluvia fuerte». NO son umbrales oficiales de Paraguay: la DMH no publica un criterio numérico único
 * (sus avisos recientes hablan de acumulados de 40–150 mm). Se usan referencias generales citadas, rotuladas como tales:
 *  - 20 mm en un día: «día de precipitación muy fuerte» (índice R20mm, ETCCDI/WMO: etccdi.pacificclimate.org).
 *  - 50 mm en un día: orden de magnitud de los acumulados de los avisos de la DMH; criterio propio para «muy fuerte».
 *  - 7,6 mm/h: lluvia «fuerte» por intensidad (clasificación de la AMS, citada en Wikipedia «Rain»).
 *  - 50 % de probabilidad: «más probable que no»; criterio propio para no avisar con probabilidades bajas.
 */
export const RAIN_THRESHOLDS = {
  heavyDayMm: 20,
  veryHeavyDayMm: 50,
  heavyHourMm: 7.6,
  likelyPct: 50,
} as const;

export const RAIN_THRESHOLD_NOTE =
  'Umbrales generales, no oficiales: 20 mm en un día (índice R20mm de ETCCDI/OMM), 50 mm en un día (orden de los avisos recientes de la DMH, criterio propio), 7,6 mm por hora (clasificación de la AMS) y probabilidad de al menos 50 %. La DMH no publica un umbral local único.';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const numOrNull = z.array(z.number().nullable());
const schema = z.object({
  daily: z.object({ time: z.array(date), precipitation_sum: numOrNull, precipitation_probability_max: numOrNull }).loose(),
  daily_units: z.object({ precipitation_sum: z.string() }).loose(),
  hourly: z.object({ time: z.array(z.string()), precipitation: numOrNull }).loose(),
});

export interface PlaceRainDay {
  date: string;
  mm: number | null;
  probabilityPct: number | null;
  /** Máximo de lluvia en una hora del día (mm/h). */
  maxHourMm: number | null;
}
export type PlaceRainResult = { status: 'ok'; days: PlaceRainDay[] } | { status: 'error'; message: string };

export function buildRainUrl(lat: number, lon: number, base: string = OPEN_METEO_URL): string {
  const q = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    daily: 'precipitation_sum,precipitation_probability_max',
    hourly: 'precipitation',
    forecast_days: String(RAIN_HORIZON_DAYS),
    timezone: 'America/Asuncion',
  });
  return `${base}?${q.toString()}`;
}

export function parseRain(json: unknown): PlaceRainResult {
  const p = schema.safeParse(json);
  if (!p.success) return { status: 'error', message: 'La respuesta de Open-Meteo no tiene el formato esperado.' };
  const { daily, daily_units, hourly } = p.data;
  if (daily_units.precipitation_sum !== 'mm') return { status: 'error', message: `Unidad inesperada (${daily_units.precipitation_sum}); se esperaba mm.` };
  const n = daily.time.length;
  if (daily.precipitation_sum.length !== n || daily.precipitation_probability_max.length !== n || hourly.precipitation.length !== hourly.time.length) {
    return { status: 'error', message: 'La respuesta de Open-Meteo tiene series de distinto largo.' };
  }
  const maxHour = new Map<string, number>();
  hourly.time.forEach((t, i) => {
    const v = hourly.precipitation[i];
    if (v === null || v === undefined) return;
    const d = t.slice(0, 10);
    maxHour.set(d, Math.max(maxHour.get(d) ?? 0, v));
  });
  return {
    status: 'ok',
    days: daily.time.map((d, i) => ({
      date: d,
      mm: daily.precipitation_sum[i] ?? null,
      probabilityPct: daily.precipitation_probability_max[i] ?? null,
      maxHourMm: maxHour.get(d) ?? null,
    })),
  };
}

const cache = new Map<string, Promise<PlaceRainResult>>();

/** Una consulta por lugar (~1 km) y sesión. Las fallas no se cachean ni se reemplazan con valores inventados. */
export function fetchPlaceRain(lat: number, lon: number, fetchImpl: typeof fetch = fetch, base: string = OPEN_METEO_URL): Promise<PlaceRainResult> {
  const key = `${base}|${lat.toFixed(2)}|${lon.toFixed(2)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const p = (async (): Promise<PlaceRainResult> => {
    try {
      const r = await fetchImpl(buildRainUrl(lat, lon, base));
      if (!r.ok) return { status: 'error', message: `Open-Meteo respondió HTTP ${r.status}.` };
      return parseRain(await r.json());
    } catch (e) {
      return { status: 'error', message: `No se pudo consultar Open-Meteo (${e instanceof Error ? e.message : 'error'}).` };
    }
  })();
  cache.set(key, p);
  void p.then((r) => {
    if (r.status === 'error') cache.delete(key);
  });
  return p;
}
export const clearPlaceRainCache = (): void => cache.clear();

export type RainLevel = 'none' | 'light' | 'heavy' | 'very-heavy';

/** Clasificación del día con los umbrales de arriba. «heavy» exige además probabilidad ≥ 50 % cuando la fuente la da. */
export function classifyRainDay(d: PlaceRainDay): RainLevel {
  const mm = d.mm ?? 0;
  const likely = d.probabilityPct === null || d.probabilityPct >= RAIN_THRESHOLDS.likelyPct;
  const intense = (d.maxHourMm ?? 0) >= RAIN_THRESHOLDS.heavyHourMm;
  if (likely && mm >= RAIN_THRESHOLDS.veryHeavyDayMm) return 'very-heavy';
  if (likely && (mm >= RAIN_THRESHOLDS.heavyDayMm || intense)) return 'heavy';
  return mm >= 1 ? 'light' : 'none';
}

const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const weekday = (d: string): string => DAYS[new Date(`${d}T00:00:00Z`).getUTCDay()] ?? '';
const round5 = (n: number): number => (n < 10 ? Math.round(n) : Math.round(n / 5) * 5);

/** «jueves: 70 % de probabilidad, ~45 mm» */
export function rainDaySentence(d: PlaceRainDay): string {
  const p = d.probabilityPct === null ? 'sin probabilidad publicada' : `${d.probabilityPct} % de probabilidad`;
  const mm = d.mm === null ? 'sin dato de cantidad' : d.mm < 1 ? 'casi nada de lluvia' : `~${round5(d.mm)} mm`;
  return `${weekday(d.date)}: ${p}, ${mm}`;
}

/** Último día cubierto por el pronóstico (hoy + 15 si se pidieron 16 días). */
export function rainWindowEnd(days: readonly PlaceRainDay[]): string | null {
  return days.length ? (days[days.length - 1] as PlaceRainDay).date : null;
}

export function rainForRange(days: readonly PlaceRainDay[], from: string, to: string): PlaceRainDay[] {
  return days.filter((d) => d.date >= from && d.date <= to);
}

/** ¿La fecha cae dentro de la ventana de pronóstico? */
export const inRainWindow = (today: string, date: string): boolean => {
  const k = diffDays(today, date);
  return k >= 0 && k < RAIN_HORIZON_DAYS;
};
export const rainWindowLastDay = (today: string): string => addDays(today, RAIN_HORIZON_DAYS - 1);
