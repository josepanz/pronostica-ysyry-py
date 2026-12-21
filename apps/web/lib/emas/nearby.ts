/**
 * Lluvia observada por las estaciones meteorológicas automáticas (EMAS) de la DMH (S23). Funciones puras.
 * Semántica y límites de los datos: docs/data-sources/dmh-emas.md.
 */
import type { EmasLatest, EmasLatestRow, EmasStation, EmasStatus } from '../contracts';
import { haversineMeters } from '../geo/haversine';

/** Radio dentro del cual una estación se considera «cerca» de un lugar. Criterio propio, no oficial. */
export const EMAS_NEAR_KM = 25;

export const EMAS_LABEL = 'medido por la DMH (estación automática)';
export const EMAS_ATTRIBUTION = 'Dirección de Meteorología e Hidrología (DMH), Paraguay — estaciones meteorológicas automáticas';
export const EMAS_RULE_NOTE = `Se usa la estación automática de la DMH más cercana, a ${EMAS_NEAR_KM} km o menos, que esté transmitiendo al día (última lectura de hace menos de 3 horas). Los totales son por día local de Paraguay (de 00:00 a 24:00) y suman las lecturas de ~10 minutos.`;
export const EMAS_CAVEAT =
  'Dato crudo de la estación, sin control de calidad. Cuando una estación no figura con lluvia, significa «sin lluvia registrada» (o que no transmitió): no se puede distinguir. Una estación mide un punto: a pocos kilómetros puede haber llovido distinto.';

export interface EmasJoined {
  station: EmasStation;
  live: EmasLatestRow | null;
}

export function joinEmas(stations: readonly EmasStation[], latest: EmasLatest | null): EmasJoined[] {
  const by = new Map((latest?.stations ?? []).map((r) => [r.code, r] as const));
  return stations.map((station) => ({ station, live: by.get(station.code) ?? null }));
}

/** «Al día» = clase «actualizado» del feed (última lectura de hace menos de 3 h). */
export const isFreshEmas = (j: EmasJoined): boolean => j.live?.status === 'actualizado';

export interface NearEmas extends EmasJoined {
  km: number;
}

export function nearEmas(lat: number, lon: number, all: readonly EmasJoined[], radiusKm: number = EMAS_NEAR_KM): NearEmas[] {
  return all
    .map((j) => ({ ...j, km: haversineMeters(lat, lon, j.station.lat, j.station.lon) / 1000 }))
    .filter((j) => j.km <= radiusKm)
    .sort((a, b) => a.km - b.km);
}

export interface NearbyChoice {
  /** Estación al día más cercana dentro del radio (la que se usa para «lluvia medida cerca»). */
  used: NearEmas | null;
  /** Estación más cercana dentro del radio que NO transmite al día, si es más cercana que `used` o no hay `used`. */
  closerStale: NearEmas | null;
}

export function chooseNearby(lat: number, lon: number, all: readonly EmasJoined[], radiusKm: number = EMAS_NEAR_KM): NearbyChoice {
  const near = nearEmas(lat, lon, all, radiusKm);
  const used = near.find(isFreshEmas) ?? null;
  const first = near[0] ?? null;
  return { used, closerStale: first && (!used || first.km < used.km) && !isFreshEmas(first) ? first : null };
}

export const kmText = (km: number): string => `${km < 10 ? km.toFixed(1) : Math.round(km)} km`.replace('.', ',');

/** «0,4 mm», «12 mm»; 0 → «sin lluvia registrada». */
export function mmText(mm: number | null): string {
  if (mm === null) return 'sin dato';
  if (mm === 0) return 'sin lluvia registrada';
  return `${(mm < 10 ? mm.toFixed(1) : String(Math.round(mm))).replace('.', ',')} mm`;
}

/** Totales diarios por encima de este valor se marcan como «muy alto, sin control de calidad». Criterio propio. */
export const EMAS_VERY_HIGH_DAY_MM = 150;

const TZ = 'America/Asuncion';
function parts(iso: string): Record<string, string> {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  return Object.fromEntries(f.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
}
/** «09:40» en hora de Paraguay. */
export function localHm(iso: string): string {
  const p = parts(iso);
  return `${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
}
/** «21/12 09:40» en hora de Paraguay. */
export function localDayHm(iso: string): string {
  const p = parts(iso);
  return `${p.day}/${p.month} ${localHm(iso)}`;
}
/** «04/08/2025» en hora de Paraguay. */
export function localDmy(iso: string): string {
  const p = parts(iso);
  return `${p.day}/${p.month}/${p.year}`;
}

/** «hace 3 h», «hace 5 días». */
export function ageText(delayHours: number | null): string {
  if (delayHours === null) return 'sin lecturas';
  if (delayHours < 1) return 'hace menos de 1 h';
  if (delayHours < 48) return `hace ${Math.round(delayHours)} h`;
  return `hace ${Math.round(delayHours / 24)} días`;
}

export const STATUS_LABEL: Record<EmasStatus, string> = {
  actualizado: 'transmite al día',
  retraso_normal: 'con retraso',
  retraso_persistente: 'sin transmitir hace días',
  retraso_correctivo: 'sin transmitir hace semanas',
  inactivo: 'sin transmitir hace más de un mes',
  sin_datos: 'sin lecturas',
};

/** Frase de hoy/ayer para una estación al día. */
export function todayYesterdayText(row: EmasLatestRow): string {
  const today = row.today_mm === null ? 'hoy sin dato' : `hoy ${mmText(row.today_mm)}${row.today_mm > 0 && row.today_last_at ? ` (última lluvia ${localHm(row.today_last_at)})` : ''}`;
  const y = row.yesterday_mm === null ? 'ayer sin dato' : `ayer ${mmText(row.yesterday_mm)}`;
  return `${today}; ${y}`;
}

/** Color/etiqueta corta para el marcador del mapa: valor de hoy o «—» si no hay dato / no transmite. */
export function markerText(j: EmasJoined): string {
  if (!j.live || !isFreshEmas(j) || j.live.today_mm === null) return '—';
  const mm = j.live.today_mm;
  return mm === 0 ? '0' : mm < 10 ? mm.toFixed(1).replace('.', ',') : String(Math.round(mm));
}
export type MarkerTone = 'stale' | 'dry' | 'light' | 'moderate' | 'heavy';
export function markerTone(j: EmasJoined): MarkerTone {
  if (!isFreshEmas(j) || j.live?.today_mm == null) return 'stale';
  const mm = j.live.today_mm;
  return mm === 0 ? 'dry' : mm < 5 ? 'light' : mm < 20 ? 'moderate' : 'heavy';
}
