import { fromArrayBuffer } from 'geotiff';
import { dataUrl } from '../config';

/** Valores de la máscara publicada (ver sar/manifest.json → classification.classes). */
export const SAR_LAND = 0;
export const SAR_FLOOD = 1;
export const SAR_CHANNEL = 2;
export const SAR_NODATA = 255;

export interface SarMask {
  width: number;
  height: number;
  /** [minLon, minLat, maxLon, maxLat] */
  bbox: [number, number, number, number];
  data: Uint8Array;
}

const cache = new Map<string, Promise<SarMask>>();

/** Descarga y decodifica una máscara (COG pequeño, uint8). Se cachea por ruta. */
export function loadSarMask(path: string, bbox: [number, number, number, number], width: number, height: number): Promise<SarMask> {
  let p = cache.get(path);
  if (!p) {
    p = (async () => {
      const res = await fetch(dataUrl(path));
      if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
      const image = await (await fromArrayBuffer(await res.arrayBuffer())).getImage();
      if (image.getWidth() !== width || image.getHeight() !== height) {
        throw new Error(`${path}: tamaño ${image.getWidth()}×${image.getHeight()} distinto del manifest (${width}×${height}).`);
      }
      const r = await image.readRasters({ samples: [0], interleave: true });
      return { width, height, bbox, data: r as unknown as Uint8Array };
    })();
    cache.set(path, p);
    p.catch(() => cache.delete(path));
  }
  return p;
}

/** Índice de celda (columna, fila) de un punto; null si cae fuera del recorte. */
export function cellOf(m: Pick<SarMask, 'width' | 'height' | 'bbox'>, lat: number, lon: number): { x: number; y: number } | null {
  const [w, s, e, n] = m.bbox;
  if (lon < w || lon >= e || lat <= s || lat > n) return null;
  const x = Math.min(m.width - 1, Math.floor(((lon - w) / (e - w)) * m.width));
  const y = Math.min(m.height - 1, Math.floor(((n - lat) / (n - s)) * m.height));
  return { x, y };
}

export type SarPointResult =
  | { kind: 'outside' }
  | { kind: 'nodata' }
  | { kind: 'water-here'; permanent: boolean }
  | { kind: 'water-near'; cells: number }
  | { kind: 'dry' };

/** ¿Vio agua el radar en el punto (celda ≈30 m) o en sus 8 celdas vecinas (≈90 m)? */
export function sarAtPoint(m: SarMask, lat: number, lon: number): SarPointResult {
  const c = cellOf(m, lat, lon);
  if (!c) return { kind: 'outside' };
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= m.width || y >= m.height ? SAR_NODATA : (m.data[y * m.width + x] ?? SAR_NODATA));
  const v = at(c.x, c.y);
  if (v === SAR_NODATA) return { kind: 'nodata' };
  if (v === SAR_FLOOD || v === SAR_CHANNEL) return { kind: 'water-here', permanent: v === SAR_CHANNEL };
  let near = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) near += at(c.x + dx, c.y + dy) === SAR_FLOOD ? 1 : 0;
  return near > 0 ? { kind: 'water-near', cells: near } : { kind: 'dry' };
}

type Rgba = readonly [number, number, number, number];

/** Lee un token CSS de color en hex (#rrggbb) y devuelve RGB; `fallback` si no existe o no es hex. */
function tokenRgb(name: string, fallback: readonly [number, number, number]): readonly [number, number, number] {
  if (typeof document === 'undefined') return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const m = /^#([0-9a-f]{6})$/i.exec(v);
  if (!m?.[1]) return fallback;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Colores RGBA de cada clase tomados de los tokens (--color-aqua / --color-brand); el cauce va tenue: es contexto. */
export function sarColors(): { flood: Rgba; channel: Rgba } {
  const [fr, fg, fb] = tokenRgb('--color-aqua', [10, 117, 128]);
  const [cr, cg, cb] = tokenRgb('--color-brand', [11, 83, 148]);
  return { flood: [fr, fg, fb, 190], channel: [cr, cg, cb, 70] };
}

/** Convierte la máscara a un canvas RGBA transparente (para una fuente `canvas`/`image` de MapLibre). */
export function maskToCanvas(m: SarMask): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = m.width;
  canvas.height = m.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D no disponible.');
  const img = ctx.createImageData(m.width, m.height);
  const px = img.data;
  const colors = sarColors();
  for (let i = 0; i < m.data.length; i++) {
    const v = m.data[i];
    const col = v === SAR_FLOOD ? colors.flood : v === SAR_CHANNEL ? colors.channel : null;
    if (!col) continue;
    px[i * 4] = col[0];
    px[i * 4 + 1] = col[1];
    px[i * 4 + 2] = col[2];
    px[i * 4 + 3] = col[3];
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}
