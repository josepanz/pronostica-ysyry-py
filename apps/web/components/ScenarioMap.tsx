'use client';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef } from 'react';
import { MAP_STYLE_URL } from '@/lib/config';
import { configureMapLibreWorker } from '@/lib/maplibreWorker';
import type { LatLon } from '@/lib/location/parse';
import { WaterLayer, type RasterField, type TextureMode } from '@/lib/scenarios/waterLayer';

export interface MapHandle {
  map: maplibregl.Map;
  layer: WaterLayer;
}

interface Props {
  field: RasterField | null;
  forceTexture: TextureMode | null;
  point: LatLon | null;
  onReady: (h: MapHandle) => void;
  onTextureMode: (m: TextureMode) => void;
  onPick: (p: LatLon) => void;
  onError: (message: string) => void;
}

export default function ScenarioMap({ field, forceTexture, point, onReady, onTextureMode, onPick, onError }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const handle = useRef<MapHandle | null>(null);
  const marker = useRef<maplibregl.Marker | null>(null);
  const cbs = useRef({ onReady, onTextureMode, onPick, onError });
  useEffect(() => {
    cbs.current = { onReady, onTextureMode, onPick, onError };
  }, [onReady, onTextureMode, onPick, onError]);
  const fieldRef = useRef<RasterField | null>(field);

  useEffect(() => {
    if (!box.current) return;
    configureMapLibreWorker();
    const map = new maplibregl.Map({
      container: box.current,
      style: MAP_STYLE_URL,
      center: [-57.6, -25.25],
      zoom: 9.5,
      attributionControl: { compact: false },
    });
    map.addControl(new maplibregl.NavigationControl(), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
    const layer = new WaterLayer(forceTexture);
    layer.onTextureMode = (m) => cbs.current.onTextureMode(m);
    map.on('load', () => {
      try {
        // La capa dibuja en Mercator: se fuerza por si el estilo declara otra proyección.
        map.setProjection({ type: 'mercator' });
        map.addLayer(layer);
        if (fieldRef.current) {
          layer.setField(fieldRef.current);
          const [w, s, e, n] = fieldRef.current.bbox;
          map.fitBounds([[w, s], [e, n]], { padding: 20, duration: 0 });
        }
        handle.current = { map, layer };
        cbs.current.onReady(handle.current);
      } catch (e) {
        cbs.current.onError(e instanceof Error ? e.message : 'No se pudo iniciar la capa de agua (WebGL2).');
      }
    });
    map.on('error', (e) => {
      if (!handle.current) cbs.current.onError(`No se pudo cargar el mapa base: ${e.error?.message ?? 'error de red'}.`);
    });
    map.on('click', (e) => cbs.current.onPick({ lat: e.lngLat.lat, lon: e.lngLat.lng }));
    return () => {
      map.remove();
      handle.current = null;
    };
    // El mapa se crea una sola vez; `forceTexture` solo se lee al montar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    fieldRef.current = field;
    if (field && handle.current) {
      handle.current.layer.setField(field);
      const [w, s, e, n] = field.bbox;
      handle.current.map.fitBounds([[w, s], [e, n]], { padding: 20, duration: 0 });
    }
  }, [field]);

  useEffect(() => {
    const h = handle.current;
    marker.current?.remove();
    marker.current = null;
    if (!point || !h) return;
    const el = document.createElement('div');
    el.className = 'marker marker-point';
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', 'Punto consultado');
    marker.current = new maplibregl.Marker({ element: el }).setLngLat([point.lon, point.lat]).addTo(h.map);
  }, [point]);

  return <div ref={box} className="map" aria-label="Mapa del escenario hipotético" />;
}
