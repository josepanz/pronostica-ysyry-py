import type { ScenarioAggregates, ScenarioGauge } from '../contracts';
import { getActiveProfile, surfaceAt } from './surface';

/** Aviso fijo de todo escenario (el manifest lo trae igual; esta copia cubre el estado de carga/error). */
export const SCENARIO_NOTICE =
  'Escenario hipotético calculado con el relieve sin edificios ni bosques (FABDEM, 30 m), el perfil del río entre estaciones; se compara con agua observada por satélite, pero no se resta agua por esa comparación. No considera caudal, duración ni desagües; de las defensas solo estima costaneras y terraplenes de OSM. No es una predicción ni una alerta.';

export const UNOFFICIAL_NOTICE =
  'Estimación no oficial para orientarte y prepararte. No es una alerta ni un pronóstico oficial. Seguí a la DMH, la SEN y tu municipalidad.';

export const KM_PER_DEG_LAT = 111.19;

/** Distancia (km) en línea recta hacia el norte desde el puerto (negativa al sur). Aproxima la distancia por el río. */
export function distanceNorthKm(lat: number, portLat: number): number {
  return (lat - portLat) * KM_PER_DEG_LAT;
}

export interface LevelEstimate {
  /** Niveles en la escala de Asunción (m). */
  central: number;
  low: number;
  high: number;
  /** Fecha (YYYY-MM-DD) a la que corresponde: con ella se usan las lecturas de las otras estaciones ese día (perfil del río). */
  date?: string;
  /**
   * S27: niveles de las OTRAS estaciones (escala propia de cada una) para esa fecha, tomados de sus perspectivas estacionales.
   * Si faltan, el perfil las deduce de Asunción con la regresión de 2021–2026 (como antes).
   */
  stations?: Record<string, { central: number; low: number; high: number }>;
}

/**
 * Desvío que se aplica al agua (S33): nunca negativo. El desvío satelital negativo hacía que el azul subestimara en zonas con
 * casas (el radar y el óptico no ven bajo techos ni árboles); observación ciudadana en Limpio, 27-12-2026.
 */
export function appliedOffset(biasM: number | null | undefined): number {
  return Math.max(biasM ?? 0, 0);
}

export interface WaterBand {
  /** Cota de agua (m s.n.m., datum del DEM) por debajo de la cual la conexión es "segura". */
  low: number;
  central: number;
  /** Cota por encima de la cual la conexión no es probable. */
  high: number;
}

/**
 * Nivel en la escala → cota del agua en un punto.
 * Con perfil del río (S24): central = superficie(lat, nivel central) + máx(desvío, 0); low = lo mismo con el nivel bajo − U; high = superficie
 * del nivel alto + máx(desvío, 0) + U. El desvío satelital negativo NO se aplica a nada (S33): el radar y el óptico no ven agua bajo techos y
 * copas. U = incertidumbre vertical; el azul NO lleva U.
 * Sin perfil (datos viejos): central = cero + nivel + pendiente_media × distancia_norte (+ desvío si lo hay);
 * low = cero + nivel_bajo − U + min(s·d) | high = cero + nivel_alto + U + max(s·d), s ∈ [sMin, sMax].
 */
function stationPick(l: LevelEstimate, k: 'central' | 'low' | 'high'): Record<string, number> | undefined {
  if (!l.stations) return undefined;
  const out: Record<string, number> = {};
  for (const [id, v] of Object.entries(l.stations)) out[id] = v[k];
  return out;
}

export function waterBand(g: ScenarioGauge, level: LevelEstimate, lat: number): WaterBand {
  const profile = getActiveProfile();
  const bias = appliedOffset(g.calibration_bias_m);
  if (profile) {
    const u = g.vertical_uncertainty_m;
    return {
      central: surfaceAt(profile, lat, level.central, level.date, stationPick(level, 'central')) + bias,
      low: surfaceAt(profile, lat, level.low, level.date, stationPick(level, 'low')) + bias - u,
      high: surfaceAt(profile, lat, level.high, level.date, stationPick(level, 'high')) + bias + u,
    };
  }
  const d = distanceNorthKm(lat, g.port.lat);
  const sMin = g.slope_cm_per_km.min / 100;
  const sMax = g.slope_cm_per_km.max / 100;
  const effects = [sMin * d, sMax * d];
  const u = g.vertical_uncertainty_m;
  return {
    central: g.zero_msnm + level.central + ((sMin + sMax) / 2) * d + bias,
    low: g.zero_msnm + level.low - u + Math.min(...effects) + bias,
    high: g.zero_msnm + level.high + u + Math.max(...effects) + bias,
  };
}

/** Escenario hipotético: cota elegida, sin banda. */
export function hypotheticalBand(h: number): WaterBand {
  return { low: h, central: h, high: h };
}

export type ConnectClass = 'connected' | 'possible' | 'none';

/** Clasificación por relieve: connect ≤ low → conectado; ≤ high → posible; si no, no conectado. */
export function classifyConnect(connectLevel: number, band: WaterBand): ConnectClass {
  if (connectLevel <= band.low) return 'connected';
  if (connectLevel <= band.high) return 'possible';
  return 'none';
}

export interface Margin {
  central: number;
  /** Margen en el caso más desfavorable para la conexión (agua en la cota alta). */
  min: number;
  max: number;
}

/** Margen = cota de conexión − cota del agua. Positivo: falta esa altura para que el agua llegue. */
export function connectMargin(connectLevel: number, band: WaterBand): Margin {
  return { central: connectLevel - band.central, min: connectLevel - band.high, max: connectLevel - band.low };
}

export const CLASS_LABEL: Record<ConnectClass, string> = {
  connected: 'conectado',
  possible: 'zona de incertidumbre',
  none: 'sin conexión probable',
};

/**
 * Clases anchas de profundidad: <0,5 / 0,5–1,5 / >1,5 m. UNA sola definición: la usan el texto de cada lugar, la leyenda y
 * el shader del mapa (los umbrales del shader son estos mismos).
 */
export type DepthClass = 'shallow' | 'medium' | 'deep';
export const DEPTH_EDGES_M = [0.5, 1.5] as const;
export function depthBucket(depthM: number): DepthClass {
  if (depthM <= DEPTH_EDGES_M[0]) return 'shallow';
  if (depthM <= DEPTH_EDGES_M[1]) return 'medium';
  return 'deep';
}
export const DEPTH_LABEL: Record<DepthClass, string> = {
  shallow: 'poca profundidad (menos de 50 cm)',
  medium: 'profundidad media (50 cm a 1,5 m)',
  deep: 'mucha profundidad (más de 1,5 m)',
};
/** Devuelve null si no hay agua (celda no conectada a la cota `h`). */
export function depthClass(h: number, elevation: number, connectLevel: number): DepthClass | null {
  if (connectLevel > h) return null;
  return depthBucket(h - elevation);
}

/** Área conectada (km²) a la cota `h`, por interpolación lineal de los agregados; null si h está fuera del rango. */
export function areaAt(agg: ScenarioAggregates, h: number): number | null {
  const n = agg.area_km2.length;
  if (n === 0) return null;
  const x = (h - agg.min_m) / agg.step_m;
  if (x < 0 || x > n - 1) return null;
  const i = Math.floor(x);
  const a = agg.area_km2[i];
  const b = agg.area_km2[Math.min(i + 1, n - 1)];
  if (a === undefined || b === undefined) return null;
  return a + (b - a) * (x - i);
}
