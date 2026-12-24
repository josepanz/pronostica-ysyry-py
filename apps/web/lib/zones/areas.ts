/**
 * Áreas con mapa de agua (S28, S31): el área piloto (manifest de escenarios), las zonas de 30 m (`scenarios/zones.json`) y los
 * tramos de 90 m del corredor (`scenarios/corridor.json`).
 * Cada área se presenta como un `ScenarioManifest` (misma grilla, archivos y desvío propios), así que el texto, el color y el
 * mapa usan los mismos ayudantes en todas. Fuera de todas las áreas no hay mapa: se dice «sin mapa», no se inventa.
 */
import { ZONE_MIN_ZOOM, zonesInView, type MapView } from './waterZones';
import type { CorridorTramo, Defense, FloodCorridor, FloodZone, FloodZones, PublishedFile, ScenarioManifest, WaterProfile } from '../contracts';

export interface MapArea {
  id: string;
  name: string;
  kind: 'pilot' | 'zone' | 'tramo';
  /** Río que define la altura del agua y eje de la tabla del mapa. */
  river: 'paraguay' | 'parana';
  axis: 'lat' | 'lon';
  reservoir: boolean;
  /** Solo para las zonas de 30 m. */
  zone: FloodZone | null;
  tramo: CorridorTramo | null;
  manifest: ScenarioManifest;
  protection: PublishedFile | null;
  defenses: Defense[];
  stationId: string;
  stationName: string;
  stationZero: number;
}

export const PILOT_AREA_ID = 'piloto';

const list = (names: readonly string[]) => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`);

/** Las áreas realmente publicadas, en una frase (sale de los archivos, no de una lista fija). */
export function coveredText(areas: readonly MapArea[]): string {
  const detail = list(['Gran Asunción', 'Limpio', ...areas.filter((a) => a.zone).map((a) => a.name)]);
  const stretch = (river: 'paraguay' | 'parana', label: string) => {
    const ts = areas.filter((a) => a.kind === 'tramo' && a.river === river);
    if (ts.length === 0) return null;
    const from = (ts[0] as MapArea).name.split(' – ')[0] as string;
    const to = (ts[ts.length - 1] as MapArea).name.split(' – ').pop() as string;
    return `del río ${label} (${from} – ${to})`;
  };
  const corridor = [stretch('paraguay', 'Paraguay'), stretch('parana', 'Paraná')].filter((x): x is string => x !== null);
  return corridor.length ? `${detail}, y una franja gruesa a lo largo ${list(corridor)}` : detail;
}

/** Qué significa que una zona sea «más incierta», en lenguaje simple. */
export const ZONE_UNCERTAIN = 'puede mostrar agua donde no la hay (por ejemplo detrás de defensas que no conocemos bien).';

const HOW_TO_READ =
  'Cómo leerlo: la «cota» es la altura del terreno sobre el nivel del mar. Donde el terreno está bajo (cota baja), el agua llega fácil y se anega fácil; donde está alto, cuesta más que llegue.';
const OFFICIAL = 'Usalo como orientación (zonas bajas = más riesgo). Seguí siempre los avisos oficiales.';
/** Aclaración de las ciudades activadas con falsa alarma alta (decisión del dueño, S31). */
export function cityWarning(cities: readonly MapArea[]): string {
  const s = cities.map((c) => c.zone?.station_zero_sigma_m ?? 1.4);
  const [lo, hi] = [Math.min(...s), Math.max(...s)];
  return `Estimación muy incierta en ${list(cities.map((c) => c.name))}: es probable que el mapa pinte agua de más. ${HOW_TO_READ} Acá no conocemos bien la altura exacta de la regla del río (puede estar corrida unos ±${lo === hi ? m1(hi) : `${m1(lo)} a ${m1(hi)}`} m) y el relieve es de satélite (no ve muros ni terraplenes nuevos). ${OFFICIAL}`;
}

/** Aclaración del corredor de 90 m, con lo propio del Paraná y del embalse. */
export function corridorWarning(tramos: readonly MapArea[], withHowTo = true): string {
  const py = tramos.some((a) => a.river === 'paraguay');
  const parana = tramos.some((a) => a.river === 'parana' && !a.reservoir);
  const dam = tramos.some((a) => a.reservoir);
  const rivers = list([...(py ? ['Paraguay'] : []), ...(parana || dam ? ['Paraná'] : [])]);
  return [
    `Estimación gruesa e incierta en la franja del río ${rivers}: relieve de 90 m y altura del agua calculada entre estaciones; puede pintar agua de más o de menos y no ve muros ni terraplenes.`,
    parana ? 'En el Paraná las represas (Itaipú y Yacyretá) cambian el nivel rápido y no hay pronóstico: se supone que la última lectura se mantiene.' : '',
    dam ? 'En el embalse de Yacyretá (Encarnación) el nivel lo fija la represa: el mapa muestra el embalse, no anticipa crecidas.' : '',
    withHowTo ? `${HOW_TO_READ} ${OFFICIAL}` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** Zonas y tramos (sin el piloto) que se ven en el mapa o contienen alguno de los lugares. */
export function zonesShown(
  areas: readonly MapArea[],
  view: MapView | null,
  places: readonly { lat: number; lon: number }[] = [],
): MapArea[] {
  const zones = areas.filter((a) => a.kind !== 'pilot');
  const inView = view && view.zoom >= ZONE_MIN_ZOOM ? zonesInView(zones, view, areas[0]?.manifest.bbox) : [];
  const atPlaces = places.map((p) => areaAtPoint(areas, p.lat, p.lon));
  return zones.filter((z) => inView.includes(z.id) || atPlaces.includes(z));
}

/** Aviso que llevan el mapa y las imágenes/videos cuando muestran algo más incierto que el piloto; null si no. */
export function zoneWarning(shown: readonly MapArea[]): string | null {
  const cities = shown.filter((a) => a.zone?.very_uncertain);
  const zones = shown.filter((a) => a.zone && !a.zone.very_uncertain);
  const tramos = shown.filter((a) => a.kind === 'tramo');
  const parts = [
    ...(cities.length ? [cityWarning(cities)] : []),
    ...(zones.length ? [`Estimación más incierta en ${list(zones.map((z) => z.name))}: ${ZONE_UNCERTAIN}`] : []),
    // La explicación de la cota va una sola vez: si ya está en el aviso de las ciudades, no se repite.
    ...(tramos.length ? [corridorWarning(tramos, cities.length === 0)] : []),
  ];
  return parts.length ? parts.join(' ') : null;
}

/** Versión corta para el mensaje que se comparte. */
export function shareWarning(shown: readonly MapArea[]): string | null {
  const cities = shown.filter((a) => a.zone?.very_uncertain);
  const zones = shown.filter((a) => a.zone && !a.zone.very_uncertain);
  const parts = [
    ...(cities.length ? [`Estimación muy incierta en ${list(cities.map((z) => z.name))}: es probable que marque agua de más; las zonas bajas tienen más riesgo`] : []),
    ...(zones.length ? [`Estimación más incierta en ${list(zones.map((z) => z.name))}: ${ZONE_UNCERTAIN.replace(/\.$/, '')}`] : []),
    ...(shown.some((a) => a.kind === 'tramo') ? ['Estimación gruesa e incierta (relieve de 90 m); seguí los avisos oficiales'] : []),
  ];
  return parts.length ? parts.join('. ') : null;
}

/** Las zonas y el corredor dependen del perfil del río entre estaciones: sin él no se ofrecen. */
export function buildAreas(manifest: ScenarioManifest, zones: FloodZones | null, hasProfile = true, corridor: FloodCorridor | null = null): MapArea[] {
  const pilot: MapArea = {
    id: PILOT_AREA_ID,
    name: 'Gran Asunción y Limpio',
    kind: 'pilot',
    river: 'paraguay',
    axis: 'lat',
    reservoir: false,
    zone: null,
    tramo: null,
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
        kind: 'zone',
        river: 'paraguay',
        axis: 'lat',
        reservoir: false,
        zone: z,
        tramo: null,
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
    ...(corridor?.tramos ?? []).map(
      (c): MapArea => ({
        id: c.id,
        name: c.name,
        kind: 'tramo',
        river: c.river,
        axis: c.axis,
        reservoir: c.reservoir,
        zone: null,
        tramo: c,
        manifest: {
          ...manifest,
          bbox: c.bbox,
          width: c.width,
          height: c.height,
          nodata: c.nodata,
          file: c.file,
          dem_source: c.dem_source,
          gauge: { ...manifest.gauge, calibration_bias_m: c.calibration_bias_m },
        },
        protection: null,
        defenses: [],
        stationId: '',
        stationName: '',
        stationZero: 0,
      }),
    ),
  ];
}

const contains = (a: MapArea, lat: number, lon: number) => {
  const [w, s, e, n] = a.manifest.bbox;
  return lon >= w && lon <= e && lat >= s && lat <= n;
};

/** Primera área cuyo recorte contiene el punto. Para leer datos usar `resolveArea`: los recortes de los tramos se superponen. */
export function areaAtPoint(areas: readonly MapArea[], lat: number, lon: number): MapArea | null {
  return areas.find((a) => contains(a, lat, lon)) ?? null;
}

/**
 * Área que de verdad tiene mapa en el punto: el piloto o una zona si lo contienen; si no, el primer tramo con dato en esa celda
 * (fuera de la franja del río no hay dato: es «sin mapa»). `read` lee el nivel de conexión (null = sin dato).
 */
export async function resolveArea(
  areas: readonly MapArea[],
  lat: number,
  lon: number,
  read: (a: MapArea) => Promise<number | null>,
): Promise<{ area: MapArea; connect: number | null } | null> {
  for (const area of areas) {
    if (!contains(area, lat, lon)) continue;
    const connect = await read(area);
    if (area.kind !== 'tramo' || connect !== null) return { area, connect };
  }
  return null;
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
