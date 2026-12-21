import type * as maplibregl from 'maplibre-gl';
import { maskToCanvas, type SarMask } from './mask';

const SRC = 'sar-water';
const LAYER = 'sar-water-layer';

/** Agrega/actualiza/oculta la capa raster de agua observada (fuente `image` con la máscara pintada en un canvas). */
export function applySarOverlay(map: maplibregl.Map, mask: SarMask | null, visible: boolean, opacity = 0.9): void {
  if (!mask || !visible) {
    if (map.getLayer(LAYER)) map.setLayoutProperty(LAYER, 'visibility', 'none');
    return;
  }
  const [w, s, e, n] = mask.bbox;
  const url = maskToCanvas(mask).toDataURL('image/png');
  const coordinates: [[number, number], [number, number], [number, number], [number, number]] = [[w, n], [e, n], [e, s], [w, s]];
  const src = map.getSource(SRC) as maplibregl.ImageSource | undefined;
  if (src) src.updateImage({ url, coordinates });
  else map.addSource(SRC, { type: 'image', url, coordinates });
  if (!map.getLayer(LAYER)) {
    map.addLayer({ id: LAYER, type: 'raster', source: SRC, paint: { 'raster-resampling': 'nearest', 'raster-fade-duration': 0, 'raster-opacity': opacity } });
  } else {
    map.setLayoutProperty(LAYER, 'visibility', 'visible');
    map.setPaintProperty(LAYER, 'raster-opacity', opacity);
  }
}
