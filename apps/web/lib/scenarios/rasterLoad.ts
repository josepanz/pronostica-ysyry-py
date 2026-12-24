import { fromArrayBuffer, type GeoTIFFImage } from 'geotiff';
import type { ScenarioManifest } from '../contracts';
import { dataUrl } from '../config';
import type { RasterField } from './waterLayer';

/** Descarga el archivo completo (se lee entero igual) y lo decodifica: no depende de que el servidor soporte Range. */
async function openWhole(path: string): Promise<GeoTIFFImage> {
  const res = await fetch(dataUrl(path));
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  const tiff = await fromArrayBuffer(await res.arrayBuffer());
  return tiff.getImage();
}

async function readFloat(path: string, width: number, height: number): Promise<Float32Array> {
  const image = await openWhole(path);
  if (image.getWidth() !== width || image.getHeight() !== height) {
    throw new Error(`${path}: tamaño ${image.getWidth()}×${image.getHeight()} distinto del manifest (${width}×${height}).`);
  }
  const r = (await image.readRasters({ samples: [0], interleave: true })) as unknown as Float32Array;
  return r instanceof Float32Array ? r : Float32Array.from(r);
}

/**
 * Descarga connect_level + el terreno (FABDEM desde S24; antes el DSM GLO-30) y los deja listos para subir a la GPU.
 * El terreno es `m.dem_source` y comparte la grilla del raster de conexión (ancho × alto del manifest).
 */
export async function loadRasterField(m: ScenarioManifest): Promise<RasterField> {
  const [connect, elevation] = await Promise.all([readFloat(m.file.path, m.width, m.height), readFloat(m.dem_source.path, m.width, m.height)]);
  return { width: m.width, height: m.height, bbox: m.bbox, connect, elevation, nodata: m.nodata };
}

const images = new Map<string, Promise<GeoTIFFImage>>();

async function cellAt(path: string, m: ScenarioManifest, lat: number, lon: number): Promise<number | null> {
  const [w, s, e, n] = m.bbox;
  if (lon < w || lon > e || lat < s || lat > n) return null;
  const col = Math.min(m.width - 1, Math.floor(((lon - w) / (e - w)) * m.width));
  const row = Math.min(m.height - 1, Math.floor(((n - lat) / (n - s)) * m.height));
  let p = images.get(path);
  if (!p) {
    p = openWhole(path);
    images.set(path, p);
    p.catch(() => images.delete(path));
  }
  const image = await p;
  const win = (await image.readRasters({ window: [col, row, col + 1, row + 1], samples: [0], interleave: true })) as unknown as ArrayLike<number>;
  const v = win[0];
  return v === undefined || v === m.nodata || Number.isNaN(v) ? null : v;
}

/** Lee `connect_level` en un punto (para la ficha). null si está fuera del área o sin dato. */
export function connectLevelAt(m: ScenarioManifest, lat: number, lon: number): Promise<number | null> {
  return cellAt(m.file.path, m, lat, lon);
}

/** Altura del terreno en un punto (misma grilla que el raster de conexión). null si no hay dato. */
export async function elevationAt(m: ScenarioManifest, lat: number, lon: number): Promise<number | null> {
  return cellAt(m.dem_source.path, m, lat, lon);
}

/** Valor de cualquier raster que comparta la grilla de `m` (p. ej. la protección por defensas). null = sin dato. */
export function valueAt(path: string, m: ScenarioManifest, lat: number, lon: number): Promise<number | null> {
  return cellAt(path, m, lat, lon);
}
