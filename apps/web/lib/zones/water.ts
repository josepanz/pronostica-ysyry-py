/** Superficie del agua de cualquier área (S31): la misma banda para el texto, el color del lugar y el mapa. */
import type { FloodCorridor, ScenarioGauge } from '../contracts';
import type { CitizenScenario } from '../citizen/simple';
import { appliedOffset, waterBand, type LevelEstimate, type WaterBand } from '../scenarios/model';
import { getActiveProfile } from '../scenarios/surface';
import { lutLat, noWaterParams } from '../scenarios/waterParams';
import { LUT_N, type WaterParams } from '../scenarios/waterLayer';
import type { MapArea } from './areas';
import { paranaBand, paranaRiverFor, paranaZ, type ParanaRiver, type ParanaSeries } from './parana';

/** Lo que hace falta del Paraná para una fecha y un escenario. */
export interface ParanaContext {
  corridor: FloodCorridor;
  river: ParanaRiver;
}

export function paranaContext(corridor: FloodCorridor | null, series: ParanaSeries | null, date: string, today: string, scenario: CitizenScenario = 'probable'): ParanaContext | null {
  return corridor && series ? { corridor, river: paranaRiverFor(corridor, series, date, today, scenario) } : null;
}

/**
 * Río Paraguay: el perfil de siempre. En el último tramo, al sur de Pilar, la superficie baja hasta la del Paraná en la
 * desembocadura (sin las lecturas del Paraná queda la de Pilar, que pinta de más: del lado prudente).
 */
export function paraguayBand(area: MapArea, gauge: ScenarioGauge, level: LevelEstimate, lat: number, parana: ParanaContext | null): WaterBand {
  const base = waterBand(gauge, level, lat);
  const profile = getActiveProfile();
  if (area.kind !== 'tramo' || !parana?.river.ok || !profile) return base;
  const pilarLat = Math.min(...profile.gauges.map((g) => g.lat));
  const { confluence } = parana.corridor;
  if (lat >= pilarLat) return base;
  const at = waterBand(gauge, level, pilarLat);
  const t = Math.min(1, (pilarLat - lat) / (pilarLat - confluence.lat));
  const bias = appliedOffset(gauge.calibration_bias_m);
  const u = gauge.vertical_uncertainty_m;
  const river = parana.river;
  const z = (k: 'central' | 'low' | 'high') => paranaZ(parana.corridor, river, confluence.lon, k, false);
  const mix = (a: number, b: number) => a + t * (Math.min(a, b) - a);
  return { central: mix(at.central, z('central') + bias), low: mix(at.low, z('low') + bias - u), high: mix(at.high, z('high') + bias + u) };
}

/** Banda del agua en un punto de un área; null si falta el dato del río (Paraná sin cargar o sin estimación). */
export function areaBand(area: MapArea, level: LevelEstimate | null, lat: number, lon: number, parana: ParanaContext | null): WaterBand | null {
  const g = area.manifest.gauge;
  if (area.river === 'parana') {
    if (!parana?.river.ok) return null;
    return paranaBand(parana.corridor, parana.river, lon, g.calibration_bias_m ?? 0, g.vertical_uncertainty_m, area.reservoir);
  }
  return level ? paraguayBand(area, g, level, lat, parana) : null;
}

export interface AreaWaterOptions {
  showWorst: boolean;
  showToday: boolean;
  depth: boolean;
}

/** Parámetros del shader para un área: `level`/`today` son del Paraguay; `parana`/`paranaToday` los del Paraná. */
export function areaWaterParams(
  area: MapArea,
  level: LevelEstimate | null,
  today: LevelEstimate | null,
  parana: ParanaContext | null,
  paranaToday: ParanaContext | null,
  opt: AreaWaterOptions,
): Partial<WaterParams> {
  const [w, s, e, n] = area.manifest.bbox;
  const [from, to] = area.axis === 'lon' ? [w, e] : [s, n];
  const lut = new Float32Array(LUT_N * 4);
  let hasToday = false;
  for (let k = 0; k < LUT_N; k++) {
    const pos = lutLat(k, from, to);
    const [lat, lon] = area.axis === 'lon' ? [(s + n) / 2, pos] : [pos, (w + e) / 2];
    const b = areaBand(area, level, lat, lon, parana);
    if (!b) return noWaterParams();
    const t = opt.showToday ? areaBand(area, today, lat, lon, paranaToday) : null;
    hasToday = t !== null;
    lut[k * 4] = b.central;
    lut[k * 4 + 1] = b.high;
    lut[k * 4 + 2] = t ? t.central : -1e4;
  }
  return { lut, lutSouth: from, lutNorth: to, axis: area.axis, showWorst: opt.showWorst, showToday: hasToday, depth: opt.depth };
}
