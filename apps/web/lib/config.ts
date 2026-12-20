/** Prefijo de despliegue (GitHub Pages: /pronostica-py). Vacío en local. */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export const MAP_STYLE_URL =
  process.env.NEXT_PUBLIC_MAP_STYLE_URL ?? 'https://tiles.openfreemap.org/styles/liberty';

export const DISCLAIMER =
  'Estimación informativa, no constituye una alerta oficial ni sustituye indicaciones de las autoridades.';

/** URL pública de un archivo estático (respeta basePath). `path` empieza con "/". */
export function assetUrl(path: string): string {
  return `${BASE_PATH}${path}`;
}

/** URL de un artefacto publicado en data/v1. */
export function dataUrl(relPath: string): string {
  return assetUrl(`/data/v1/${relPath}`);
}
