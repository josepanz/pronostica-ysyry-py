/**
 * Áreas con mapa de agua (S28): el área piloto (manifest de escenarios) y las zonas del corredor (`scenarios/zones.json`).
 * Cada área se presenta como un `ScenarioManifest` (misma grilla, archivos y desvío propios), así que el texto, el color y el
 * mapa usan los mismos ayudantes en todas. Fuera de todas las áreas no hay mapa: se dice «sin mapa», no se inventa.
 */
import { ZONE_MIN_ZOOM, zonesInView } from './waterZones';
import type { Defense, FloodZone, FloodZones, PublishedFile, ScenarioManifest, WaterProfile } from '../contracts';

export interface MapArea {
  id: string;
  name: string;
  /** null = área piloto. */
  zone: FloodZone | null;
  manifest: ScenarioManifest;
  protection: PublishedFile | null;
  defenses: Defense[];
  stationId: string;
  stationName: string;
  stationZero: number;
}

export const PILOT_AREA_ID = 'piloto';

/** Áreas con mapa de agua, para los textos que no cargan `zones.json` (un test exige que coincida con lo publicado). */
export const COVERED_AREAS = 'Gran Asunción, Limpio y Villeta';

/** Las áreas realmente disponibles, en una frase: «Gran Asunción, Limpio y Villeta». */
export function coveredText(areas: readonly MapArea[]): string {
  const names = ['Gran Asunción', 'Limpio', ...areas.filter((a) => a.zone).map((a) => a.name)];
  return `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
}

/** Qué significa que una zona sea «más incierta», en lenguaje simple. */
export const ZONE_UNCERTAIN = 'puede mostrar agua donde no la hay (por ejemplo detrás de defensas que no conocemos bien).';

/** Zonas (sin el piloto) que se ven en el mapa o contienen alguno de los lugares. */
export function zonesShown(
  areas: readonly MapArea[],
  view: { west: number; south: number; east: number; north: number; zoom: number } | null,
  places: readonly { lat: number; lon: number }[] = [],
): MapArea[] {
  const zones = areas.filter((a) => a.zone);
  const inView = view && view.zoom >= ZONE_MIN_ZOOM ? zonesInView(zones, view) : [];
  return zones.filter((z) => inView.includes(z.id) || places.some((p) => areaAtPoint([z], p.lat, p.lon) !== null));
}

/** Aviso que llevan el mapa y las imágenes/videos cuando muestran una zona; null si no muestran ninguna. */
export function zoneWarning(zones: readonly { name: string }[]): string | null {
  if (zones.length === 0) return null;
  return `Estimación más incierta en ${zones.map((z) => z.name).join(', ')}: ${ZONE_UNCERTAIN}`;
}

/** Las zonas dependen del perfil del río entre estaciones: sin él no se ofrecen. */
export function buildAreas(manifest: ScenarioManifest, zones: FloodZones | null, hasProfile = true): MapArea[] {
  const pilot: MapArea = {
    id: PILOT_AREA_ID,
    name: 'Gran Asunción y Limpio',
    zone: null,
    manifest,
    protection: zones?.pilot.protection ?? null,
    defenses: zones?.pilot.defenses ?? [],
    stationId: zones?.pilot.station_id ?? manifest.gauge.station_id,
    stationName: zones?.pilot.station_name ?? 'Asunción',
    stationZero: zones?.pilot.station_zero_msnm ?? manifest.gauge.zero_msnm,
  };
  if (!zones || !hasProfile) return [pilot];
  return [
    pilot,
    ...zones.zones.map(
      (z): MapArea => ({
        id: z.id,
        name: z.name,
        zone: z,
        manifest: {
          ...manifest,
          bbox: z.bbox,
          width: z.width,
          height: z.height,
          nodata: z.nodata,
          file: z.file,
          dem_source: z.dem_source,
          gauge: { ...manifest.gauge, calibration_bias_m: z.calibration_bias_m },
        },
        protection: z.protection,
        defenses: z.defenses,
        stationId: z.station_id,
        stationName: z.station_name,
        stationZero: z.station_zero_msnm,
      }),
    ),
  ];
}

export function areaAtPoint(areas: readonly MapArea[], lat: number, lon: number): MapArea | null {
  return (
    areas.find((a) => {
      const [w, s, e, n] = a.manifest.bbox;
      return lon >= w && lon <= e && lat >= s && lat <= n;
    }) ?? null
  );
}

/** Último nivel leído (en su propia escala) de la estación de referencia de un área; null si no hay. */
export function lastStationLevel(profile: WaterProfile | null, stationId: string): { date: string; value: number } | null {
  const levels = profile?.recent.levels[stationId];
  if (!profile || !levels) return null;
  for (let i = levels.length - 1; i >= 0; i--) {
    const v = levels[i];
    if (v !== null && v !== undefined) return { date: profile.recent.dates[i] as string, value: v };
  }
  return null;
}

const m1 = (n: number) => n.toFixed(1).replace('.', ',');

/** Frases en lenguaje simple para un lugar detrás de una defensa. */
export function protectionSentences(untilM: number, stationName: string, today: { value: number } | null): { main: string; warning: string | null } {
  const main = `Detrás de la costanera o defensa: protegido mientras el río en ${stationName} no supere ~${m1(untilM)} m (estimado con un relieve de 30 m; puede estar mal).`;
  const warning = today && today.value >= untilM ? `La última lectura (${m1(today.value)} m) ya supera esa estimación: no cuentes con esa protección.` : null;
  return { main, warning };
}
