'use client';
import type * as maplibregl from 'maplibre-gl';
import { useEffect, useState } from 'react';
import { boundsOf, type MapView } from './waterZones';

/** Vista actual del mapa (se actualiza al terminar de moverlo); null hasta que el mapa existe. */
export function useMapView(map: maplibregl.Map | null): MapView | null {
  const [view, setView] = useState<MapView | null>(null);
  useEffect(() => {
    if (!map) return;
    const update = () => setView(boundsOf(map));
    update();
    map.on('moveend', update);
    return () => {
      map.off('moveend', update);
    };
  }, [map]);
  return view;
}
