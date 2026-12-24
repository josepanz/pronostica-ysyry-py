/** Qué zonas conviene descargar según lo que se ve en el mapa (S28, S31): solo las que se cruzan y desde cierto zoom. */
export const ZONE_MIN_ZOOM = 8;
/** Los tramos de 90 m no se descargan con el mapa centrado en Gran Asunción y acercado: recién al moverse o alejarse (S31). */
export const CORRIDOR_AUTO_ZOOM = 9.2;

export interface MapView {
  west: number;
  south: number;
  east: number;
  north: number;
  zoom: number;
}

/** Vista actual de un mapa de MapLibre (null si todavía no hay mapa). */
export function boundsOf(map: { getBounds(): { getWest(): number; getSouth(): number; getEast(): number; getNorth(): number }; getZoom(): number } | null): MapView | null {
  if (!map) return null;
  const b = map.getBounds();
  return { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth(), zoom: map.getZoom() };
}

type Boxed = { id: string; kind?: string; manifest: { bbox: readonly [number, number, number, number] } };

const intersects = ([w, s, e, n]: readonly number[], v: MapView) => (w as number) <= v.east && (e as number) >= v.west && (s as number) <= v.north && (n as number) >= v.south;

export function zonesInView(areas: readonly Boxed[], view: MapView, pilot?: readonly [number, number, number, number]): string[] {
  if (view.zoom < ZONE_MIN_ZOOM) return [];
  const cx = (view.west + view.east) / 2;
  const cy = (view.south + view.north) / 2;
  const nearPilot = pilot !== undefined && view.zoom >= CORRIDOR_AUTO_ZOOM && cx >= pilot[0] && cx <= pilot[2] && cy >= pilot[1] && cy <= pilot[3];
  return areas.filter((a) => !(a.kind === 'tramo' && nearPilot) && intersects(a.manifest.bbox, view)).map((a) => a.id);
}

/** Calles modeladas (solo el piloto): si la vista no las toca no van en la leyenda; si además abarca otras zonas, se aclara. */
export function roadsInView(pilot: readonly [number, number, number, number], view: MapView | null): { hasRoads: boolean; mixed: boolean } {
  if (!view) return { hasRoads: true, mixed: false };
  const hasRoads = intersects(pilot, view);
  const inside = view.west >= pilot[0] && view.east <= pilot[2] && view.south >= pilot[1] && view.north <= pilot[3];
  return { hasRoads, mixed: hasRoads && !inside };
}

export const ROADS_ONLY_PILOT = '(solo en Gran Asunción y Limpio)';
