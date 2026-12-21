import { fromArrayBuffer, type GeoTIFFImage } from 'geotiff';
import type { DemManifest, ScenarioManifest } from '../contracts';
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

/** Descarga connect_level + DEM (≈8 MB en total) y los deja listos para subir a la GPU. */
export async function loadRasterField(m: ScenarioManifest, dem: DemManifest): Promise<RasterField> {
  const demFile = dem.files.find((f) => f.path === m.dem_source.path);
  if (!demFile) throw new Error('El DEM del manifest de escenarios no figura en el manifest del DEM.');
  if (demFile.sha256 !== m.dem_source.sha256) throw new Error('El DEM publicado cambió desde que se calculó el escenario: hay que regenerar `scenarios build`.');
  const [connect, elevation] = await Promise.all([
    readFloat(m.file.path, m.width, m.height),
    readFloat(demFile.path, demFile.width, demFile.height),
  ]);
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

/** Altura del DSM en un punto (misma grilla que el raster de conexión). null si no hay dato o el DEM no coincide. */
export async function elevationAt(m: ScenarioManifest, dem: DemManifest | null, lat: number, lon: number): Promise<number | null> {
  const f = dem?.files.find((x) => x.path === m.dem_source.path);
  if (!f || f.width !== m.width || f.height !== m.height) return null;
  return cellAt(f.path, m, lat, lon);
}
