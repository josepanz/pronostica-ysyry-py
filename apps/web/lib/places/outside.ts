/**
 * Respuesta para lugares FUERA del mapa de inundación por el río (S27). Dónde hay mapa sale de los archivos publicados. Para el resto del país decimos lo que sí sabemos (la
 * estación DMH más cercana, su nivel de hoy, su perspectiva si está publicada, la lluvia) y lo que NO (no hay mapa del río aquí).
 * Paraná y Pilcomayo (S29) muestran su propio río.
 */
import type { AutoStation, Station } from '../contracts';
import { haversineMeters } from '../geo/haversine';
import { nearestAuto, riverLabel } from './auto';

export type OutsideKind = 'paraguay' | 'parana' | 'chaco' | 'otro' | 'lejos';

export interface OutsideInfo {
  kind: OutsideKind;
  station: Station;
  km: number;
  headline: string;
  notes: string[];
  /** Segunda referencia de otro río (Chaco: la del Pilcomayo cuando la principal es la del Paraguay). */
  secondary?: { station: Station; km: number };
  /** S33: estación automática de otro río (o lago) más cercana que la convencional. */
  auto?: { station: AutoStation; km: number };
}

export const noRiverMap = (covered: string) => `El mapa de inundación por el río todavía no cubre esta zona (hoy solo ${covered}).`;
/** Hasta esta distancia (km) una estación se considera «cercana» del mismo río. */
export const NEAR_STATION_KM = 120;
/** Hasta esta distancia (km) un lugar del Chaco se atiende con la estación del Pilcomayo. */
export const NEAR_PILCOMAYO_KM = 150;
/** Margen (° de longitud) al oeste del río Paraguay a partir del cual el lugar se considera Chaco. */
const CHACO_MARGIN_DEG = 0.12;

type Located = Station & { location: NonNullable<Station['location']> };
const located = (s: Station): s is Located => s.location !== null;

/** Longitud aproximada del río Paraguay a una latitud, interpolando entre las estaciones del propio río (aproximación). */
export function riverLonAt(lat: number, stations: readonly Station[]): number | null {
  const pts = stations.filter(located).filter((s) => s.river === 'Paraguay').map((s) => ({ lat: s.location.lat, lon: s.location.lon })).sort((a, b) => a.lat - b.lat);
  if (pts.length === 0) return null;
  const first = pts[0] as { lat: number; lon: number };
  const last = pts[pts.length - 1] as { lat: number; lon: number };
  if (lat <= first.lat) return first.lon;
  if (lat >= last.lat) return last.lon;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i] as { lat: number; lon: number };
    const b = pts[i + 1] as { lat: number; lon: number };
    if (lat >= a.lat && lat <= b.lat) return b.lat === a.lat ? a.lon : a.lon + ((b.lon - a.lon) * (lat - a.lat)) / (b.lat - a.lat);
  }
  return null;
}

/** Como la convencional, sumando la estación automática del río que corresponda cuando es la más cercana (S33). */
export function classifyOutside(lat: number, lon: number, stations: readonly Station[], covered = 'Gran Asunción y Limpio', autos: readonly AutoStation[] = [], today = ''): OutsideInfo | null {
  const info = classifyConventional(lat, lon, stations, covered);
  if (!info || info.kind === 'chaco' || !today) return info;
  const auto = nearestAuto(autos, lat, lon, today);
  if (!auto || auto.km >= info.km) return info;
  return {
    ...info,
    auto,
    headline: `Cerca hay una estación automática de la DMH (${riverLabel(auto.station.river)}): te mostramos su nivel. No hay mapa de inundación.`,
    notes: [noRiverMap(covered), 'Esa estación no tiene cero de escala ni niveles de alerta publicados: sirve para ver si el agua sube o baja ahí, no para saber si llega a tu lugar.'],
  };
}

function classifyConventional(lat: number, lon: number, stations: readonly Station[], covered = 'Gran Asunción y Limpio'): OutsideInfo | null {
  const NO_RIVER_MAP = noRiverMap(covered);
  let best: { s: Located; m: number } | null = null;
  for (const s of stations) {
    if (!located(s)) continue;
    const m = haversineMeters(lat, lon, s.location.lat, s.location.lon);
    if (!best || m < best.m) best = { s, m };
  }
  if (!best) return null;
  const km = best.m / 1000;
  const station = best.s;
  const rLon = riverLonAt(lat, stations);
  const chaco = rLon !== null && lon < rLon - CHACO_MARGIN_DEG;
  if (chaco) {
    const near = (river: string) => {
      let b: { station: Located; km: number } | null = null;
      for (const s of stations) {
        if (!located(s) || s.river !== river) continue;
        const d = haversineMeters(lat, lon, s.location.lat, s.location.lon) / 1000;
        if (!b || d < b.km) b = { station: s, km: d };
      }
      return b;
    };
    const pilco = near('Pilcomayo');
    if (pilco && pilco.km <= NEAR_PILCOMAYO_KM) {
      return {
        kind: 'chaco', station: pilco.station, km: pilco.km,
        headline: 'Esta zona está en el Chaco, cerca del río Pilcomayo: te mostramos su nivel; no hay mapa de inundación.',
        notes: [NO_RIVER_MAP, 'El Pilcomayo desborda y cambia de cauce, y en el Chaco el agua también depende mucho de la lluvia local: la estación es una referencia del río, no de tu terreno.'],
      };
    }
    return {
      ...(pilco && station.river !== 'Pilcomayo' ? { secondary: pilco } : {}),
      kind: 'chaco', station, km,
      headline: 'Esta zona está en el Chaco: no hay estaciones de río cerca.',
      notes: [NO_RIVER_MAP, 'En el Chaco el agua depende mucho de la lluvia local y de desbordes de ríos y cañadas que todavía no modelamos. Te mostramos la lluvia y, como referencia lejana, la estación del río más cercana.'],
    };
  }
  if (km > NEAR_STATION_KM) {
    return { kind: 'lejos', station, km, headline: 'No hay una estación del río cerca de este lugar.', notes: [NO_RIVER_MAP, 'Te mostramos la lluvia; la estación más cercana está lejos y solo sirve como referencia general.'] };
  }
  if (station.river === 'Paraná') {
    return {
      kind: 'parana', station, km,
      headline: 'Esta zona está cerca del río Paraná: te mostramos el río, pero no hay mapa de inundación del Paraná.',
      notes: [NO_RIVER_MAP, 'El Paraná está regulado por las represas de Itaipú y Yacyretá: cuánta agua largan puede cambiar el nivel de un día para otro. La estación es una referencia del río, no de la altura del agua en tu lugar.'],
    };
  }
  if (station.river === 'Paraguay') {
    return { kind: 'paraguay', station, km, headline: 'Esta zona está sobre el río Paraguay, pero el mapa de inundación todavía no la cubre.', notes: [NO_RIVER_MAP, 'Te mostramos el río en la estación DMH más cercana (misma agua, otro tramo): es una referencia del río, no la profundidad del agua en tu terreno.'] };
  }
  return { kind: 'otro', station, km, headline: `La estación DMH más cercana es de otro río (${station.river ?? 'sin dato'}).`, notes: [NO_RIVER_MAP, 'Los afluentes no tienen modelo propio: la estación se muestra solo como referencia.'] };
}
