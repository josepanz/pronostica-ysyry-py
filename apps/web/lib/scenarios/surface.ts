/**
 * Superficie del agua del río Paraguay por latitud (S24). Un solo lugar para texto, color y mapa.
 *
 * Antes: una sola escala (Asunción) + pendiente de 0–3 cm/km hacia el norte. Ahora: cotas del agua en varias estaciones de la
 * DMH (cero de la escala + nivel) interpoladas por latitud; entre dos estaciones la caída se reparte según el perfil que deja
 * el DEM sobre el cauce (si ese perfil distingue el tramo) y, si no, linealmente. Los ceros son MEDIDOS solo en Asunción;
 * en el resto son estimaciones con ±1 m o más (ver `scenarios/water-profile.json`).
 *
 * El nivel de las otras estaciones sale de la lectura de la fecha si existe (`recent`); si no, de la regresión con Asunción.
 */
import type { WaterProfile } from '../contracts';

export interface Knot {
  lat: number;
  z: number;
  d: number;
}

/** Tramo del perfil del DEM: por debajo de esta diferencia (m) entre estaciones se interpola linealmente en latitud. */
export const MIN_DEM_STEP_M = 1.0;

function interp(x: number, xs: readonly number[], ys: readonly number[]): number {
  const n = xs.length;
  if (n === 0) return 0;
  if (x <= (xs[0] as number)) return ys[0] as number;
  if (x >= (xs[n - 1] as number)) return ys[n - 1] as number;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((xs[mid] as number) <= x) lo = mid;
    else hi = mid;
  }
  const x0 = xs[lo] as number;
  const x1 = xs[hi] as number;
  const t = x1 === x0 ? 0 : (x - x0) / (x1 - x0);
  return (ys[lo] as number) + ((ys[hi] as number) - (ys[lo] as number)) * t;
}

/** Cotas del agua en cada estación para una fecha y un nivel de Asunción (m en la escala). */
export function knotsFor(profile: WaterProfile, levelA: number, date?: string, stationLevels?: Readonly<Record<string, number>>): Knot[] {
  const idx = date ? profile.recent.dates.indexOf(date) : -1;
  const out: Knot[] = [];
  for (const g of profile.gauges) {
    const measured = idx >= 0 ? (profile.recent.levels[g.station_id]?.[idx] ?? null) : null;
    // Prioridad: Asunción (ancla) → lectura de esa fecha → perspectiva/pronóstico PROPIO de la estación (S27) → regresión con Asunción.
    const level = g.is_anchor ? levelA : (measured ?? stationLevels?.[g.station_id] ?? g.regression.a + g.regression.b * levelA);
    out.push({ lat: g.lat, z: g.zero_msnm + level, d: interp(g.lat, profile.river_profile.lat, profile.river_profile.z_dem_m) });
  }
  return out.sort((a, b) => a.lat - b.lat);
}

/** Cota del agua (m s.n.m.) a una latitud; fuera de las estaciones extremas se mantiene la cota del extremo. */
export function surfaceFromKnots(profile: WaterProfile, knots: readonly Knot[], lat: number): number {
  const first = knots[0];
  const last = knots[knots.length - 1];
  if (!first || !last) return NaN;
  if (lat <= first.lat) return first.z;
  if (lat >= last.lat) return last.z;
  for (let i = 0; i < knots.length - 1; i++) {
    const lo = knots[i] as Knot;
    const hi = knots[i + 1] as Knot;
    if (lat >= lo.lat && lat <= hi.lat) {
      const lin = (lat - lo.lat) / (hi.lat - lo.lat);
      let w = lin;
      if (hi.d - lo.d >= MIN_DEM_STEP_M && profile.river_profile.lat.length >= 2) {
        const d = interp(lat, profile.river_profile.lat, profile.river_profile.z_dem_m);
        w = Math.min(1, Math.max(0, (d - lo.d) / (hi.d - lo.d)));
      }
      return lo.z + w * (hi.z - lo.z);
    }
  }
  return last.z;
}

export function surfaceAt(profile: WaterProfile, lat: number, levelA: number, date?: string, stationLevels?: Readonly<Record<string, number>>): number {
  return surfaceFromKnots(profile, knotsFor(profile, levelA, date, stationLevels), lat);
}

/** Perfil activo (se fija al cargar los datos de escenarios). `waterBand` lo usa si existe; sin perfil vuelve al modelo anterior. */
let active: WaterProfile | null = null;
export function setActiveProfile(p: WaterProfile | null): void {
  active = p;
}
export function getActiveProfile(): WaterProfile | null {
  return active;
}

/** Estaciones con su cero y su incertidumbre, para la ficha de método. */
export function gaugeTable(profile: WaterProfile): { name: string; zero: number; sigma: number; measured: boolean }[] {
  return [...profile.gauges]
    .sort((a, b) => b.lat - a.lat)
    .map((g) => ({ name: g.name, zero: g.zero_msnm, sigma: g.zero_sigma_m, measured: g.is_anchor }));
}
