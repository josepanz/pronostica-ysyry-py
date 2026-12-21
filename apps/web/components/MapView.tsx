'use client';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState } from 'react';
import type { DemManifest, HydroManifest, Station } from '@/lib/contracts';
import { loadHydroCollection } from '@/lib/geo/hydroData';
import { MAP_STYLE_URL } from '@/lib/config';
import { configureMapLibreWorker } from '@/lib/maplibreWorker';
import type { LatLon } from '@/lib/location/parse';
import { PRECISION_LABEL } from '@/lib/labels';
import { countWithoutLocation } from '@/lib/stations';
import { SarLayerPanel } from './SarLayerPanel';

interface Props {
  stations: Station[];
  manifest: DemManifest | null;
  hydro: { pilot: HydroManifest | null; country: HydroManifest | null };
  point: LatLon | null;
  flyTo: { lat: number; lon: number; n: number } | null;
  /** Drenes, zanjas y alcantarillas de OSM (solo contexto; no es la red pluvial oficial). */
  drainage: HydroManifest | null;
  onCenterChange: (c: LatLon) => void;
  onPick: (p: LatLon) => void;
}

const DEM_SRC = 'dem-bbox';
const HYDRO_COLOR = '#1d6fb8';

export default function MapView({ stations, manifest, hydro, drainage, point, flyTo, onCenterChange, onPick }: Props) {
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
  const [showHydro, setShowHydro] = useState(false);
  const [showDrain, setShowDrain] = useState(false);
  const drainAdded = useRef(false);
  const [hydroState, setHydroState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const hydroAdded = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [mapObj, setMapObj] = useState<maplibregl.Map | null>(null);

  useEffect(() => {
    if (!box.current) return;
    configureMapLibreWorker();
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
      setMapObj(map);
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
      el.setAttribute('aria-label', 'Punto consultado (podés arrastrarlo)');
      const mk = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([point.lon, point.lat]).addTo(map);
      mk.on('dragend', () => {
        const ll = mk.getLngLat();
        cbs.current.onPick({ lat: ll.lat, lon: ll.lng });
      });
      pointMarker.current = mk;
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

  // Cursos de agua (OSM): se descargan y agregan la primera vez que se activa la capa
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const ids = ['hydro-country-line', 'hydro-pilot-fill', 'hydro-pilot-line'];
    if (hydroAdded.current) {
      for (const id of ids) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', showHydro ? 'visible' : 'none');
      return;
    }
    if (!showHydro || !hydro.country) return;
    let alive = true;
    void (async () => {
      setHydroState('loading');
      const [country, pilot] = await Promise.all([
        loadHydroCollection(hydro.country!),
        hydro.pilot ? loadHydroCollection(hydro.pilot) : Promise.resolve(null),
      ]);
      if (!alive || !mapRef.current || hydroAdded.current) return;
      map.addSource('hydro-country', { type: 'geojson', data: country as never });
      map.addLayer({
        id: 'hydro-country-line', type: 'line', source: 'hydro-country',
        paint: { 'line-color': HYDRO_COLOR, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1, 12, 2.5], 'line-opacity': 0.8 },
      });
      if (pilot) {
        map.addSource('hydro-pilot', { type: 'geojson', data: pilot as never });
        map.addLayer({
          id: 'hydro-pilot-fill', type: 'fill', source: 'hydro-pilot', filter: ['==', ['geometry-type'], 'Polygon'],
          paint: { 'fill-color': HYDRO_COLOR, 'fill-opacity': 0.25 },
        });
        map.addLayer({
          id: 'hydro-pilot-line', type: 'line', source: 'hydro-pilot', minzoom: 9,
          paint: {
            'line-color': HYDRO_COLOR,
            'line-width': ['match', ['get', 'kind'], 'river', 2.5, 'stream', 1.5, 'water', 0.8, 1],
            'line-opacity': ['match', ['get', 'kind'], ['ditch', 'drain'], 0.6, 0.9],
          },
        });
      }
      hydroAdded.current = true;
      setHydroState('ready');
    })().catch(() => alive && setHydroState('error'));
    return () => {
      alive = false;
    };
  }, [showHydro, ready, hydro]);

  // Drenes y alcantarillas (OSM): contexto del anegamiento por lluvia
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (drainAdded.current) {
      if (map.getLayer('drain-line')) map.setLayoutProperty('drain-line', 'visibility', showDrain ? 'visible' : 'none');
      return;
    }
    if (!showDrain || !drainage) return;
    let alive = true;
    void loadHydroCollection(drainage).then((fc) => {
      if (!alive || drainAdded.current) return;
      map.addSource('drain', { type: 'geojson', data: fc as never });
      map.addLayer({ id: 'drain-line', type: 'line', source: 'drain', minzoom: 10, paint: { 'line-color': '#7a2e8e', 'line-width': ['match', ['get', 'kind'], 'culvert', 2.5, 1.2], 'line-dasharray': [2, 1.5] } });
      drainAdded.current = true;
    }).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [showDrain, ready, drainage]);

  return (
    <>
      <div className="map-tools">
        <label>
          <input type="checkbox" checked={showDem} onChange={(e) => setShowDem(e.target.checked)} disabled={!manifest} /> Mostrar área con DEM publicado
        </label>
        {!manifest && <span className="help">Sin DEM publicado todavía.</span>}
        <label>
          <input type="checkbox" checked={showHydro} onChange={(e) => setShowHydro(e.target.checked)} disabled={!hydro.country} /> Cursos de agua (OSM)
        </label>
        {!hydro.country && <span className="help">Capa hidrográfica no publicada todavía.</span>}
        <label>
          <input type="checkbox" checked={showDrain} onChange={(e) => setShowDrain(e.target.checked)} disabled={!drainage} /> Drenes y alcantarillas (OSM, solo contexto)
        </label>
        {showDrain && <span className="help" role="note">Aviso: la red pluvial oficial (municipalidad, ESSAP, MOPC) no es pública. Estos trazos de OpenStreetMap están muy incompletos y la capacidad de desagüe NO está modelada. {drainage?.attribution}</span>}
        {hydroState === 'loading' && <span className="help" role="status">Cargando cursos de agua…</span>}
        {hydroState === 'error' && <span className="help" role="alert">No se pudo cargar la capa de cursos de agua.</span>}
      </div>
      <SarLayerPanel map={mapObj} ready={ready} idPrefix="mapa" />
      {error && <div className="msg msg-error" role="alert">{error}</div>}
      <div ref={box} className="map" aria-label="Mapa interactivo" />
      <div className="legend" aria-label="Leyenda">
        <span><i className="swatch swatch-station" /> Estación</span>
        <span><i className="swatch swatch-approx" /> Estación con ubicación aproximada</span>
        <span><i className="swatch swatch-dem" /> Límite del DEM publicado</span>
        <span><i className="swatch swatch-point" /> Punto consultado</span>
      </div>
      {showHydro && hydro.country && (
        <div className="legend" aria-label="Leyenda de cursos de agua">
          <span><i className="swatch swatch-hydro-line" /> Curso de agua (río, arroyo, canal, drenaje)</span>
          <span><i className="swatch swatch-hydro-fill" /> Espejo de agua (solo piloto)</span>
          <span className="muted">
            Detalle completo (arroyos, canales, espejos de agua) solo en el área piloto; fuera de ella solo ríos, con menor detalle.{' '}
            {hydro.country.attribution}, licencia{' '}
            <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener noreferrer">ODbL 1.0</a>. Extraído el{' '}
            {hydro.country.extracted_at.slice(0, 10)}.
          </span>
        </div>
      )}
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
