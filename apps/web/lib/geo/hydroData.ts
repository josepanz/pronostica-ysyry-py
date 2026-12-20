import type { HydroManifest } from '../contracts';
import { dataUrl } from '../config';
import type { HydroCollection } from './hydro';

const cache = new Map<string, Promise<HydroCollection>>();

/** Descarga (una vez) el GeoJSON publicado de una capa hidrográfica. Solo en el navegador. */
export function loadHydroCollection(manifest: HydroManifest): Promise<HydroCollection> {
  const file = manifest.files[0];
  if (!file) return Promise.reject(new Error('El manifest hidrográfico no lista archivos.'));
  let p = cache.get(file.path);
  if (!p) {
    p = fetch(dataUrl(file.path)).then(async (r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const fc = (await r.json()) as HydroCollection;
      if (fc.type !== 'FeatureCollection' || !Array.isArray(fc.features)) throw new Error('GeoJSON inválido');
      return fc;
    });
    cache.set(file.path, p);
    p.catch(() => cache.delete(file.path));
  }
  return p;
}
