'use client';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState } from 'react';
import { MAP_STYLE_URL } from '@/lib/config';
import { configureMapLibreWorker } from '@/lib/maplibreWorker';
import type { LatLon } from '@/lib/location/parse';
import { clickedPoi } from '@/lib/poi/layer';
import { WaterLayer, type RasterField, type TextureMode } from '@/lib/scenarios/waterLayer';

export interface MapHandle {
  map: maplibregl.Map;
  layer: WaterLayer;
}

export interface PlaceMarker {
  id: string;
  lat: number;
  lon: number;
  /** Texto accesible completo (nombre + respuesta). */
  label: string;
  /** Símbolo corto dentro del marcador (además del color). */
  symbol: string;
  tone: 'safe' | 'near' | 'likely' | 'unknown';
  active?: boolean;
  /** Se puede arrastrar para mover el lugar (solo el lugar sin guardar). */
  draggable?: boolean;
}

interface Props {
  field: RasterField | null;
  forceTexture: TextureMode | null;
  point: LatLon | null;
  onReady: (h: MapHandle) => void;
  onTextureMode: (m: TextureMode) => void;
  onPick: (p: LatLon) => void;
  onError: (message: string) => void;
  /** Marcadores de lugares (vista ciudadana). */
  markers?: readonly PlaceMarker[];
  /** Centra el mapa (cambia `n` para volver a centrar en el mismo punto). */
  focus?: { lat: number; lon: number; n: number } | null;
  ariaLabel?: string;
}

export default function ScenarioMap({ field, forceTexture, point, onReady, onTextureMode, onPick, onError, markers, focus, ariaLabel }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const handle = useRef<MapHandle | null>(null);
  const marker = useRef<maplibregl.Marker | null>(null);
  const placeMarkers = useRef<maplibregl.Marker[]>([]);
  const [ready, setReady] = useState(false);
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
        setReady(true);
        cbs.current.onReady(handle.current);
      } catch (e) {
        cbs.current.onError(e instanceof Error ? e.message : 'No se pudo iniciar la capa de agua (WebGL2).');
      }
    });
    map.on('error', (e) => {
      if (!handle.current) cbs.current.onError(`No se pudo cargar el mapa base: ${e.error?.message ?? 'error de red'}.`);
    });
    // Cámara visible en el DOM (la verificación visual comprueba que ▶ no la mueve).
    const publishCamera = () => {
      const c = map.getCenter();
      box.current?.setAttribute('data-camera', `${c.lng.toFixed(5)},${c.lat.toFixed(5)},${map.getZoom().toFixed(2)}`);
    };
    map.on('load', publishCamera);
    map.on('moveend', publishCamera);
    map.on('click', (e) => !clickedPoi(map, e.point) && cbs.current.onPick({ lat: e.lngLat.lat, lon: e.lngLat.lng }));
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
    el.setAttribute('aria-label', 'Punto consultado (podés arrastrarlo)');
    const mk = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([point.lon, point.lat]).addTo(h.map);
    mk.on('dragend', () => {
      const ll = mk.getLngLat();
      cbs.current.onPick({ lat: ll.lat, lon: ll.lng });
    });
    marker.current = mk;
  }, [point, ready]);

  useEffect(() => {
    const h = handle.current;
    placeMarkers.current.forEach((m) => m.remove());
    placeMarkers.current = [];
    if (!h || !markers) return;
    placeMarkers.current = markers.map((mk) => {
      const el = document.createElement('div');
      el.className = `place-marker tone-${mk.tone}${mk.active ? ' is-active' : ''}`;
      el.setAttribute('role', 'img');
      el.setAttribute('aria-label', mk.label);
      el.title = mk.label;
      el.textContent = mk.symbol;
      const m = new maplibregl.Marker({ element: el, draggable: mk.draggable === true }).setLngLat([mk.lon, mk.lat]).addTo(h.map);
      if (mk.draggable) {
        m.on('dragend', () => {
          const ll = m.getLngLat();
          cbs.current.onPick({ lat: ll.lat, lon: ll.lng });
        });
      }
      return m;
    });
  }, [markers, ready]);

  // Solo se mueve la cámara cuando cambia el pedido de enfoque (focus.n), no en cada render
  // (p. ej. durante la animación ▶, el padre recrea el objeto `focus` en cada cuadro).
  const lastFocusN = useRef<number | null>(null);
  useEffect(() => {
    if (!focus || !handle.current || lastFocusN.current === focus.n) return;
    lastFocusN.current = focus.n;
    handle.current.map.flyTo({ center: [focus.lon, focus.lat], zoom: 13.5, duration: 600 });
  }, [focus, ready]);

  return <div ref={box} className="map" aria-label={ariaLabel ?? 'Mapa del escenario hipotético'} />;
}
