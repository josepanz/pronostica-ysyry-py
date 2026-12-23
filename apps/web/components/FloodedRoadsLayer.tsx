'use client';
import type * as maplibregl from 'maplibre-gl';
import { useEffect } from 'react';
import type { PilotRoads } from '@/lib/contracts';
import { floodedFeatures, type FloodLut, type FloodedRoads } from '@/lib/roads/flooded';

const SRC = 'flooded-roads';
const L_CASE = 'flooded-roads-case';
const L_POSS = 'flooded-roads-possible';
const L_PROB = 'flooded-roads-probable';
export const ROADS_PROBABLE_COLOR = '#b42318';
export const ROADS_POSSIBLE_COLOR = '#b54708';
export const ROADS_RAIN_COLOR = '#6d28d9';
const SRC_RAIN = 'rain-roads';
const L_RAIN = 'rain-roads-line';

const EMPTY = { type: 'FeatureCollection', features: [] } as const;

/**
 * Dibuja sobre el mapa las calles y rutas probablemente anegadas (línea roja gruesa con borde blanco) y, aparte, las que solo se
 * mojarían en el peor caso razonable (línea naranja discontinua). Usa la MISMA tabla de cotas del agua que el azul del mapa.
 */
export function FloodedRoadsLayer({
  map,
  ready,
  roads,
  params,
  show,
  includePossible,
  rain = null,
}: {
  map: maplibregl.Map | null;
  ready: boolean;
  roads: PilotRoads | null;
  params: FloodLut | null;
  show: boolean;
  includePossible: boolean;
  /** Tramos con posible anegamiento por lluvia (violeta punteado); null = no se dibujan. */
  rain?: FloodedRoads | null;
}) {
  useEffect(() => {
    if (!map || !ready) return;
    const apply = () => {
      if (!map.getSource(SRC)) {
        map.addSource(SRC, { type: 'geojson', data: EMPTY as never });
        map.addLayer({ id: L_CASE, type: 'line', source: SRC, filter: ['==', ['get', 'status'], 'probable'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 3, 14, 8], 'line-opacity': 0.9 } });
        map.addLayer({ id: L_POSS, type: 'line', source: SRC, filter: ['==', ['get', 'status'], 'possible'], layout: { 'line-join': 'round' }, paint: { 'line-color': ROADS_POSSIBLE_COLOR, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.5, 14, 4], 'line-dasharray': [2, 1.5] } });
        map.addLayer({ id: L_PROB, type: 'line', source: SRC, filter: ['==', ['get', 'status'], 'probable'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ROADS_PROBABLE_COLOR, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.8, 14, 5] } });
      }
      if (!map.getSource(SRC_RAIN)) {
        map.addSource(SRC_RAIN, { type: 'geojson', data: EMPTY as never });
        map.addLayer({ id: L_RAIN, type: 'line', source: SRC_RAIN, layout: { 'line-join': 'round' }, paint: { 'line-color': ROADS_RAIN_COLOR, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.5, 14, 4], 'line-dasharray': [0.6, 1.4] } }, L_CASE);
      }
      (map.getSource(SRC_RAIN) as maplibregl.GeoJSONSource).setData((rain ?? EMPTY) as never);
      const data = roads && params && show ? floodedFeatures(roads.ways, params, includePossible) : EMPTY;
      (map.getSource(SRC) as maplibregl.GeoJSONSource).setData(data as never);
    };
    if (map.isStyleLoaded()) apply();
    else map.once('idle', apply);
  }, [map, ready, roads, params, show, includePossible, rain]);
  return null;
}
