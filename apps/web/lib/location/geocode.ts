export interface GeocodeResult {
  lat: number;
  lon: number;
  displayName: string;
}

export type GeocodeOutcome =
  | { status: 'ok'; results: GeocodeResult[]; fromCache: boolean }
  | { status: 'error'; message: string };

export const NOMINATIM_ATTRIBUTION = 'Resultados de búsqueda © colaboradores de OpenStreetMap (Nominatim)';

const ENDPOINT = 'https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=py&limit=5&q=';

export interface GeocoderDeps {
  fetchFn?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  minIntervalMs?: number;
}

interface NominatimItem {
  lat?: unknown;
  lon?: unknown;
  display_name?: unknown;
}

/** Cliente Nominatim: solo al enviar, 1 req/s, caché en memoria, errores explicados. */
export function createGeocoder(deps: GeocoderDeps = {}) {
  const fetchFn = deps.fetchFn ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const minInterval = deps.minIntervalMs ?? 1000;
  const cache = new Map<string, GeocodeResult[]>();
  let lastRequestAt = Number.NEGATIVE_INFINITY;
  let queue: Promise<unknown> = Promise.resolve();

  async function request(query: string): Promise<GeocodeOutcome> {
    const wait = lastRequestAt + minInterval - now();
    if (wait > 0) await sleep(wait);
    lastRequestAt = now();
    let response: Response;
    try {
      response = await fetchFn(ENDPOINT + encodeURIComponent(query), { headers: { Accept: 'application/json' } });
    } catch {
      return {
        status: 'error',
        message: 'No pude conectar con el servicio de búsqueda (Nominatim). Revisá tu conexión o ingresá coordenadas.',
      };
    }
    if (!response.ok) {
      return {
        status: 'error',
        message: `El servicio de búsqueda respondió con error (HTTP ${response.status}). Probá más tarde o ingresá coordenadas.`,
      };
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return { status: 'error', message: 'El servicio de búsqueda devolvió una respuesta ilegible.' };
    }
    if (!Array.isArray(body)) {
      return { status: 'error', message: 'El servicio de búsqueda devolvió una respuesta inesperada.' };
    }
    const results: GeocodeResult[] = [];
    for (const item of body as NominatimItem[]) {
      const lat = Number(item.lat);
      const lon = Number(item.lon);
      if (Number.isFinite(lat) && Number.isFinite(lon) && typeof item.display_name === 'string') {
        results.push({ lat, lon, displayName: item.display_name });
      }
    }
    cache.set(query.toLowerCase(), results);
    return { status: 'ok', results, fromCache: false };
  }

  return {
    search(rawQuery: string): Promise<GeocodeOutcome> {
      const query = rawQuery.trim();
      const hit = cache.get(query.toLowerCase());
      if (hit) return Promise.resolve({ status: 'ok', results: hit, fromCache: true });
      const run = queue.then(() => request(query));
      queue = run.catch(() => undefined);
      return run;
    },
  };
}
