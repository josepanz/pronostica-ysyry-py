/**
 * Un solo lugar donde se decide qué agua se dibuja (S20). Lo usan la vista ciudadana y /escenarios.
 *
 * - AZUL = agua del nivel CENTRAL (el más probable) de la fecha: cero de la escala + nivel central + pendiente media × distancia al norte.
 *   NO se le suma ni resta la incertidumbre vertical (datum ±1 m y DEM ±2 m → ±2,5 m): es un error desconocido y simétrico;
 *   desplazar el azul hacia abajo (como hacía el «seguro») lo hacía desaparecer, y hacia arriba afirmaría agua que no es lo más probable.
 * - RAYADO ÁMBAR (encendido por defecto, se puede ocultar) = peor caso razonable: nivel alto (p90 / DMH alta) + incertidumbre vertical + pendiente máxima.
 * - LÍNEA = hasta dónde llega el agua con el nivel de hoy (comparación).
 * La misma banda (`waterBand`) alimenta el texto y el color de cada lugar: ver `answerForPlace`.
 */
import type { ScenarioGauge } from '../contracts';
import { NO_WATER, type WaterParams } from './waterLayer';
import { distanceNorthKm, waterBand, type LevelEstimate } from './model';

export interface MapWaterOptions {
  showWorst: boolean;
  showToday: boolean;
  /** Nivel observado más reciente en la escala (m), para la línea «hoy». */
  todayLevel: number | null;
}

export function mapWaterParams(gauge: ScenarioGauge, level: LevelEstimate, opt: MapWaterOptions): Partial<WaterParams> {
  const sMin = gauge.slope_cm_per_km.min / 100;
  const sMax = gauge.slope_cm_per_km.max / 100;
  const sMid = (sMin + sMax) / 2;
  const showToday = opt.showToday && opt.todayLevel !== null;
  return {
    central0: gauge.zero_msnm + level.central,
    sMid,
    worst0: gauge.zero_msnm + level.high + gauge.vertical_uncertainty_m,
    slopeMin: sMin,
    slopeMax: sMax,
    today0: opt.todayLevel !== null ? gauge.zero_msnm + opt.todayLevel : -1e4,
    showWorst: opt.showWorst,
    showToday,
    portLat: gauge.port.lat,
    depth: false,
  };
}

export const noWaterParams = (): Partial<WaterParams> => ({ ...NO_WATER });

export type PaintClass = 'water' | 'worst' | 'dry';

/** Espejo en TypeScript de lo que decide el shader por celda (para tests y para que texto y mapa no diverjan). */
export function paintClassAt(connectLevel: number, lat: number, p: Pick<WaterParams, 'central0' | 'sMid' | 'worst0' | 'slopeMin' | 'slopeMax' | 'portLat' | 'showWorst'>): PaintClass {
  const d = distanceNorthKm(lat, p.portLat);
  const central = p.central0 + p.sMid * d;
  if (connectLevel <= central) return 'water';
  const worst = p.worst0 + Math.max(p.slopeMin * d, p.slopeMax * d);
  return p.showWorst && connectLevel <= worst ? 'worst' : 'dry';
}

/** Cotas de agua (central y peor caso) en un punto: idénticas a las que pinta el mapa. */
export function levelsAtPlace(gauge: ScenarioGauge, level: LevelEstimate, lat: number): { central: number; worst: number } {
  const b = waterBand(gauge, level, lat);
  return { central: b.central, worst: b.high };
}
