/** Qué zonas conviene descargar según lo que se ve en el mapa (S28): solo las que se cruzan y desde cierto zoom. */
export const ZONE_MIN_ZOOM = 8;

/** Vista actual de un mapa de MapLibre (null si todavía no hay mapa). */
export function boundsOf(map: { getBounds(): { getWest(): number; getSouth(): number; getEast(): number; getNorth(): number }; getZoom(): number } | null) {
  if (!map) return null;
  const b = map.getBounds();
  return { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth(), zoom: map.getZoom() };
}

export function zonesInView(
  areas: readonly { id: string; manifest: { bbox: readonly [number, number, number, number] } }[],
  view: { west: number; south: number; east: number; north: number; zoom: number },
): string[] {
  if (view.zoom < ZONE_MIN_ZOOM) return [];
  return areas
    .filter((a) => {
      const [w, s, e, n] = a.manifest.bbox;
      return w <= view.east && e >= view.west && s <= view.north && n >= view.south;
    })
    .map((a) => a.id);
}
