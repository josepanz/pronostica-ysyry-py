import type * as maplibregl from 'maplibre-gl';
import { pondingToRgba, type PondingRaster } from './raster';

const SRC = 'ponding-zones';
const LAYER = 'ponding-zones-layer';

type Rgb = readonly [number, number, number];

/** Lee un token CSS de color en hex (#rrggbb); `fallback` si no existe o no es hex. */
function tokenRgb(name: string, fallback: Rgb): Rgb {
  if (typeof document === 'undefined') return fallback;
  const m = /^#([0-9a-f]{6})$/i.exec(getComputedStyle(document.documentElement).getPropertyValue(name).trim());
  if (!m?.[1]) return fallback;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Colores de las dos clases desde los tokens (`--color-ponding-*`, claro/oscuro). */
export function pondingColors(): { shallow: readonly [number, number, number, number]; deep: readonly [number, number, number, number] } {
  const [sr, sg, sb] = tokenRgb('--color-ponding-shallow', [229, 143, 184]);
  const [dr, dg, db] = tokenRgb('--color-ponding-deep', [163, 18, 95]);
  return { shallow: [sr, sg, sb, 150], deep: [dr, dg, db, 205] };
}

function rasterToDataUrl(r: PondingRaster): string {
  const canvas = document.createElement('canvas');
  canvas.width = r.width;
  canvas.height = r.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D no disponible.');
  const { shallow, deep } = pondingColors();
  const img = ctx.createImageData(r.width, r.height);
  img.data.set(pondingToRgba(r, shallow, deep));
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

/** Agrega, actualiza u oculta la capa de hondonadas (fuente `image` con el raster pintado). Devuelve true si la capa quedó visible. */
export function applyPondingOverlay(map: maplibregl.Map, raster: PondingRaster | null, visible: boolean): boolean {
  if (!raster || !visible) {
    if (map.getLayer(LAYER)) map.setLayoutProperty(LAYER, 'visibility', 'none');
    return false;
  }
  const [w, s, e, n] = raster.bbox;
  const url = rasterToDataUrl(raster);
  const coordinates: [[number, number], [number, number], [number, number], [number, number]] = [[w, n], [e, n], [e, s], [w, s]];
  const src = map.getSource(SRC) as maplibregl.ImageSource | undefined;
  if (src) src.updateImage({ url, coordinates });
  else map.addSource(SRC, { type: 'image', url, coordinates });
  if (!map.getLayer(LAYER)) {
    map.addLayer({ id: LAYER, type: 'raster', source: SRC, paint: { 'raster-resampling': 'nearest', 'raster-fade-duration': 0, 'raster-opacity': 0.9 } });
  } else {
    map.setLayoutProperty(LAYER, 'visibility', 'visible');
  }
  return true;
}
