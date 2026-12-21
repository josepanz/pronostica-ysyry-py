/**
 * Raster publicado de hondonadas (`pluvial/ponding-*.tif`, banda 1 = clase 0/1/2, 255 = sin dato) decodificado para dibujarlo en el mapa
 * y consultarlo por coordenadas. Mismo enfoque que las máscaras SAR (`lib/sar/mask.ts`).
 */
import { fromArrayBuffer } from 'geotiff';
import type { PluvialManifest } from '../contracts';
import { dataUrl } from '../config';

export interface PondingRaster {
  width: number;
  height: number;
  /** [minLon, minLat, maxLon, maxLat] */
  bbox: [number, number, number, number];
  nodata: number;
  /** Clase por celda, fila a fila (0 sin hondonada, 1 somera, 2 profunda, nodata). */
  data: Uint8Array;
}

/** Celda (columna, fila) del punto en la grilla del manifest; null si cae fuera del recorte. Función pura. */
export function pondingCellOf(m: Pick<PluvialManifest, 'bbox' | 'width' | 'height'>, lat: number, lon: number): { col: number; row: number } | null {
  const [w, s, e, n] = m.bbox;
  if (lon < w || lon > e || lat < s || lat > n) return null;
  return {
    col: Math.min(m.width - 1, Math.floor(((lon - w) / (e - w)) * m.width)),
    row: Math.min(m.height - 1, Math.floor(((n - lat) / (n - s)) * m.height)),
  };
}

/** Clase de la celda del punto (0/1/2) leyendo el raster completo; 'outside' fuera del recorte, 'nodata' sin dato. Función pura. */
export function pondingClassAt(r: PondingRaster, lat: number, lon: number): 0 | 1 | 2 | 'outside' | 'nodata' {
  const c = pondingCellOf(r, lat, lon);
  if (!c) return 'outside';
  const v = r.data[c.row * r.width + c.col];
  if (v === undefined || v === r.nodata) return 'nodata';
  return v >= 2 ? 2 : v >= 1 ? 1 : 0;
}

type Rgba = readonly [number, number, number, number];

/** RGBA (Uint8ClampedArray) de la capa: solo las clases 1 y 2 se pintan; el resto queda transparente. Función pura. */
export function pondingToRgba(r: Pick<PondingRaster, 'data'>, shallow: Rgba, deep: Rgba): Uint8ClampedArray {
  const px = new Uint8ClampedArray(r.data.length * 4);
  for (let i = 0; i < r.data.length; i++) {
    const v = r.data[i];
    const col = v === 1 ? shallow : v === 2 ? deep : null;
    if (!col) continue;
    px[i * 4] = col[0];
    px[i * 4 + 1] = col[1];
    px[i * 4 + 2] = col[2];
    px[i * 4 + 3] = col[3];
  }
  return px;
}

const cache = new Map<string, Promise<PondingRaster>>();

/** Descarga y decodifica la banda de clases (COG pequeño, uint8). Se cachea por ruta y no se guardan las fallas. */
export function loadPondingRaster(m: PluvialManifest): Promise<PondingRaster> {
  let p = cache.get(m.file.path);
  if (!p) {
    p = (async () => {
      const res = await fetch(dataUrl(m.file.path));
      if (!res.ok) throw new Error(`${m.file.path}: HTTP ${res.status}`);
      const image = await (await fromArrayBuffer(await res.arrayBuffer())).getImage();
      if (image.getWidth() !== m.width || image.getHeight() !== m.height) {
        throw new Error(`${m.file.path}: tamaño ${image.getWidth()}×${image.getHeight()} distinto del manifest (${m.width}×${m.height}).`);
      }
      const r = await image.readRasters({ samples: [0], interleave: true });
      return { width: m.width, height: m.height, bbox: m.bbox, nodata: m.nodata, data: r as unknown as Uint8Array };
    })();
    cache.set(m.file.path, p);
    p.catch(() => cache.delete(m.file.path));
  }
  return p;
}
