import type { ScenarioAggregates, ScenarioGauge } from '../contracts';

/** Aviso fijo de todo escenario (el manifest lo trae igual; esta copia cubre el estado de carga/error). */
export const SCENARIO_NOTICE =
  'Escenario hipotético calculado solo con el relieve (DSM 30 m). No considera caudal, duración, diques, desagües ni edificios. No es una predicción ni una alerta.';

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
 * central = cero + nivel + pendiente_media × distancia_norte.
 * low  = cero + nivel_bajo − U + min(s·d)   |   high = cero + nivel_alto + U + max(s·d), s ∈ [sMin, sMax].
 * U = incertidumbre vertical (datum ±1 m y DEM ±2 m en cuadratura, redondeada a 2,5 m).
 */
export function waterBand(g: ScenarioGauge, level: LevelEstimate, lat: number): WaterBand {
  const d = distanceNorthKm(lat, g.port.lat);
  const sMin = g.slope_cm_per_km.min / 100;
  const sMax = g.slope_cm_per_km.max / 100;
  const effects = [sMin * d, sMax * d];
  const u = g.vertical_uncertainty_m;
  return {
    central: g.zero_msnm + level.central + ((sMin + sMax) / 2) * d,
    low: g.zero_msnm + level.low - u + Math.min(...effects),
    high: g.zero_msnm + level.high + u + Math.max(...effects),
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

/** Clases anchas de profundidad (hipotético): 0–0,5 / 0,5–1,5 / >1,5 m. Devuelve null si no hay agua. */
export type DepthClass = 'shallow' | 'medium' | 'deep';
export function depthClass(h: number, elevation: number, connectLevel: number): DepthClass | null {
  if (connectLevel > h) return null;
  const d = h - elevation;
  if (d <= 0.5) return 'shallow';
  if (d <= 1.5) return 'medium';
  return 'deep';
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
