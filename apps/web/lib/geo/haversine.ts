const EARTH_RADIUS_M = 6_371_008.8;

const toRad = (deg: number): number => (deg * Math.PI) / 180;

/** Distancia de círculo máximo en metros entre dos puntos WGS84. */
export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  const km = meters / 1000;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`.replace('.', ',');
}

export interface Located {
  id: string;
  lat: number;
  lon: number;
}

/** Elemento más cercano (por distancia en línea recta) o null si la lista está vacía. */
export function nearest<T extends Located>(
  lat: number,
  lon: number,
  items: readonly T[],
): { item: T; meters: number } | null {
  let best: { item: T; meters: number } | null = null;
  for (const item of items) {
    const meters = haversineMeters(lat, lon, item.lat, item.lon);
    if (best === null || meters < best.meters) best = { item, meters };
  }
  return best;
}
