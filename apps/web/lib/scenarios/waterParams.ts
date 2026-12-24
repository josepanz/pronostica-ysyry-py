/**
 * Un solo lugar donde se decide qué agua se dibuja (S20, S24). Lo usan la vista ciudadana y /escenarios.
 *
 * - AZUL = agua del nivel CENTRAL (el más probable) de la fecha: superficie del río por latitud (perfil entre estaciones) + desvío
 *   calibrado con agua observada por satélite. NO se le suma ni resta la incertidumbre vertical: es un error desconocido y
 *   simétrico; desplazar el azul hacia abajo lo hacía desaparecer, y hacia arriba afirmaría agua que no es lo más probable.
 * - RAYADO ÁMBAR (encendido por defecto, se puede ocultar) = peor caso razonable: nivel alto (p90 / DMH alta) + incertidumbre.
 * - LÍNEA = hasta dónde llega el agua con el nivel de hoy (comparación).
 * - PROFUNDIDAD (opcional): el azul se divide en clases <0,5 / 0,5–1,5 / >1,5 m (`depthBucket`, la misma que usa el texto).
 * La misma banda (`waterBand`) alimenta el texto y el color de cada lugar: ver `answerForPlace`. El mapa recibe la superficie como una
 * tabla de `LUT_N` cotas por latitud que el shader interpola; `paintClassAt` es su espejo en TypeScript.
 */
import type { ScenarioGauge } from '../contracts';
import { NO_WATER, LUT_N, type WaterParams } from './waterLayer';
import { waterBand, type LevelEstimate } from './model';

export interface MapWaterOptions {
  showWorst: boolean;
  showToday: boolean;
  /** Nivel observado más reciente en la escala (m), para la línea «hoy». */
  todayLevel: number | null;
  /** Fecha de ese nivel (usa las lecturas de las otras estaciones de ese día). */
  todayDate?: string;
  /** Franja de latitud que cubre el ráster [oeste, sur, este, norte]. */
  bbox: readonly [number, number, number, number];
  /** Colorear el azul por clases de profundidad. */
  depth?: boolean;
}

export function lutLat(k: number, south: number, north: number): number {
  return south + ((north - south) * k) / (LUT_N - 1);
}

export function mapWaterParams(gauge: ScenarioGauge, level: LevelEstimate, opt: MapWaterOptions): Partial<WaterParams> {
  const south = opt.bbox[1];
  const north = opt.bbox[3];
  const showToday = opt.showToday && opt.todayLevel !== null;
  const lut = new Float32Array(LUT_N * 4);
  const today: LevelEstimate | null = opt.todayLevel !== null ? { central: opt.todayLevel, low: opt.todayLevel, high: opt.todayLevel, ...(opt.todayDate ? { date: opt.todayDate } : {}) } : null;
  for (let k = 0; k < LUT_N; k++) {
    const lat = lutLat(k, south, north);
    const b = waterBand(gauge, level, lat);
    lut[k * 4] = b.central;
    lut[k * 4 + 1] = b.high;
    lut[k * 4 + 2] = today ? waterBand(gauge, today, lat).central : -1e4;
  }
  return { lut, lutSouth: south, lutNorth: north, axis: 'lat', showWorst: opt.showWorst, showToday, depth: opt.depth ?? false };
}

/** Nivel de agua constante (escenario hipotético «cota»): el mismo valor en todas las latitudes. */
export function flatWaterParams(h: number, depth: boolean, bbox: readonly [number, number, number, number]): Partial<WaterParams> {
  const lut = new Float32Array(LUT_N * 4);
  for (let k = 0; k < LUT_N; k++) {
    lut[k * 4] = h;
    lut[k * 4 + 1] = h;
    lut[k * 4 + 2] = -1e4;
  }
  return { lut, lutSouth: bbox[1], lutNorth: bbox[3], axis: 'lat', showWorst: false, showToday: false, depth };
}

export const noWaterParams = (): Partial<WaterParams> => ({ ...NO_WATER });

export type PaintClass = 'water' | 'worst' | 'dry';

/** Cota central/peor caso/hoy interpoladas de la tabla a una latitud (espejo del shader). */
/** `pos`: latitud (eje 'lat') o longitud (eje 'lon'). */
export function lutAt(p: Pick<WaterParams, 'lut' | 'lutSouth' | 'lutNorth'>, lat: number): { central: number; worst: number; today: number } {
  const t = Math.min(1, Math.max(0, (lat - p.lutSouth) / (p.lutNorth - p.lutSouth))) * (LUT_N - 1);
  const i = Math.min(LUT_N - 2, Math.floor(t));
  const f = t - i;
  const at = (c: number) => (p.lut[i * 4 + c] as number) * (1 - f) + (p.lut[(i + 1) * 4 + c] as number) * f;
  return { central: at(0), worst: at(1), today: at(2) };
}

/** Espejo en TypeScript de lo que decide el shader por celda (para tests y para que texto y mapa no diverjan). */
export function paintClassAt(connectLevel: number, lat: number, p: Pick<WaterParams, 'lut' | 'lutSouth' | 'lutNorth' | 'showWorst'>): PaintClass {
  const s = lutAt(p, lat);
  if (connectLevel <= s.central) return 'water';
  return p.showWorst && connectLevel <= s.worst ? 'worst' : 'dry';
}

/** Cotas de agua (central y peor caso) en un punto: idénticas a las que pinta el mapa. */
export function levelsAtPlace(gauge: ScenarioGauge, level: LevelEstimate, lat: number): { central: number; worst: number } {
  const b = waterBand(gauge, level, lat);
  return { central: b.central, worst: b.high };
}
