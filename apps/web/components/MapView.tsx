'use client';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState } from 'react';
import type { DemManifest, Station } from '@/lib/contracts';
import { MAP_STYLE_URL } from '@/lib/config';
import type { LatLon } from '@/lib/location/parse';
import { PRECISION_LABEL } from '@/lib/labels';
import { countWithoutLocation } from '@/lib/stations';

interface Props {
  stations: Station[];
  manifest: DemManifest | null;
  point: LatLon | null;
  flyTo: { lat: number; lon: number; n: number } | null;
  onCenterChange: (c: LatLon) => void;
  onPick: (p: LatLon) => void;
}

const DEM_SRC = 'dem-bbox';

export default function MapView({ stations, manifest, point, flyTo, onCenterChange, onPick }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const loaded = useRef(false);
  const stationMarkers = useRef<maplibregl.Marker[]>([]);
  const pointMarker = useRef<maplibregl.Marker | null>(null);
  const cbs = useRef({ onCenterChange, onPick });
  useEffect(() => {
    cbs.current = { onCenterChange, onPick };
  }, [onCenterChange, onPick]);
  const withoutLocation = countWithoutLocation(stations);
  const [showDem, setShowDem] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!box.current) return;
    const map = new maplibregl.Map({
      container: box.current,
      style: MAP_STYLE_URL,
      center: [-58.4, -23.4],
      zoom: 5,
      attributionControl: { compact: false },
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl(), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
    map.on('load', () => {
      loaded.current = true;
      setReady(true);
    });
    map.on('error', (e) => {
      if (!loaded.current) setError(`No se pudo cargar el mapa base: ${e.error?.message ?? 'error de red'}.`);
    });
    map.on('moveend', () => {
      const c = map.getCenter();
      cbs.current.onCenterChange({ lat: c.lat, lon: c.lng });
    });
    map.on('click', (e) => cbs.current.onPick({ lat: e.lngLat.lat, lon: e.lngLat.lng }));
    return () => {
      map.remove();
      mapRef.current = null;
      loaded.current = false;
    };
  }, []);

  // Estaciones
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    stationMarkers.current.forEach((m) => m.remove());
    stationMarkers.current = [];
    for (const s of stations) {
      if (!s.location) continue;
      const approx = s.location.precision === 'approximate';
      const el = document.createElement('button');
      el.type = 'button';
      el.className = approx ? 'marker marker-approx' : 'marker';
      const desc = `${s.name}${approx ? ' (ubicación aproximada)' : ''}`;
      el.title = approx ? `${s.name}: ubicación aproximada de la estación` : s.name;
      el.setAttribute('aria-label', desc);
      const popup = new maplibregl.Popup({ offset: 14 });
      const wrap = document.createElement('div');
      const strong = document.createElement('strong');
      strong.textContent = s.name;
      const p = document.createElement('p');
      p.textContent = `Ubicación ${PRECISION_LABEL[s.location.precision]}. ${s.location.note}`;
      const a = document.createElement('a');
      a.href = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/estaciones/${s.id}/`;
      a.textContent = 'Ver serie';
      wrap.append(strong, p, a);
      popup.setDOMContent(wrap);
      el.addEventListener('click', (ev) => ev.stopPropagation());
      stationMarkers.current.push(new maplibregl.Marker({ element: el }).setLngLat([s.location.lon, s.location.lat]).setPopup(popup).addTo(map));
    }
  }, [stations, ready]);

  // Punto consultado
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    pointMarker.current?.remove();
    pointMarker.current = null;
    if (point) {
      const el = document.createElement('div');
      el.className = 'marker marker-point';
      el.setAttribute('role', 'img');
      el.setAttribute('aria-label', 'Punto consultado');
      pointMarker.current = new maplibregl.Marker({ element: el }).setLngLat([point.lon, point.lat]).addTo(map);
    }
  }, [point, ready]);

  useEffect(() => {
    if (flyTo) mapRef.current?.flyTo({ center: [flyTo.lon, flyTo.lat], zoom: Math.max(mapRef.current.getZoom(), 12) });
  }, [flyTo]);

  // Contorno del bbox del DEM
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (map.getLayer(DEM_SRC)) map.removeLayer(DEM_SRC);
    if (map.getSource(DEM_SRC)) map.removeSource(DEM_SRC);
    if (!manifest) return;
    map.addSource(DEM_SRC, {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: manifest.files.map((f) => ({
          type: 'Feature' as const,
          properties: {},
          geometry: {
            type: 'Polygon' as const,
            coordinates: [[[f.bbox[0], f.bbox[1]], [f.bbox[2], f.bbox[1]], [f.bbox[2], f.bbox[3]], [f.bbox[0], f.bbox[3]], [f.bbox[0], f.bbox[1]]]],
          },
        })),
      },
    });
    map.addLayer({
      id: DEM_SRC,
      type: 'line',
      source: DEM_SRC,
      layout: { visibility: showDem ? 'visible' : 'none' },
      paint: { 'line-color': '#7a2e8e', 'line-width': 2.5, 'line-dasharray': [3, 2] },
    });
  }, [manifest, ready, showDem]);

  return (
    <>
      <div className="map-tools">
        <label>
          <input type="checkbox" checked={showDem} onChange={(e) => setShowDem(e.target.checked)} disabled={!manifest} /> Mostrar área con DEM publicado
        </label>
        {!manifest && <span className="help">Sin DEM publicado todavía.</span>}
      </div>
      {error && <div className="msg msg-error" role="alert">{error}</div>}
      <div ref={box} className="map" aria-label="Mapa interactivo" />
      <div className="legend" aria-label="Leyenda">
        <span><i className="swatch swatch-station" /> Estación</span>
        <span><i className="swatch swatch-approx" /> Estación con ubicación aproximada</span>
        <span><i className="swatch swatch-dem" /> Límite del DEM publicado</span>
        <span><i className="swatch swatch-point" /> Punto consultado</span>
      </div>
      {withoutLocation > 0 && (
        <p className="help" role="note">
          {withoutLocation === 1 ? '1 estación sin ubicación publicada' : `${withoutLocation} estaciones sin ubicación publicada`} por
          la fuente: no aparece{withoutLocation === 1 ? '' : 'n'} en el mapa, pero sí en la{' '}
          <a href={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/estaciones/`}>lista de estaciones</a>.
        </p>
      )}
    </>
  );
}
