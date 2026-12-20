import { setWorkerUrl } from 'maplibre-gl';
import { assetUrl } from './config';

let done = false;

/** Apunta MapLibre al worker copiado por scripts/copy-data.mjs (ruta estable, con basePath). Idempotente. */
export function configureMapLibreWorker(): void {
  if (done) return;
  setWorkerUrl(assetUrl('/maplibre/maplibre-gl-worker.mjs'));
  done = true;
}
