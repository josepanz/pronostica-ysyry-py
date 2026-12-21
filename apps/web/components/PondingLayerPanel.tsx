'use client';
import type * as maplibregl from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import type { HydroManifest, PluvialManifest } from '@/lib/contracts';
import { clientData } from '@/lib/data/client';
import { loadHydroCollection } from '@/lib/geo/hydroData';
import { applyPondingOverlay } from '@/lib/pluvial/overlay';
import { loadPondingRaster, type PondingRaster } from '@/lib/pluvial/raster';

const DRAIN_SRC = 'drain';
const DRAIN_LAYER = 'drain-line';
const m1 = (n: number) => n.toFixed(1).replace('.', ',');

type ManifestState = { status: 'loading' } | { status: 'missing' } | { status: 'error'; message: string } | { status: 'ready'; manifest: PluvialManifest };
type LayerState = 'off' | 'loading' | 'ready' | 'error';

/**
 * Capa opcional «Zonas donde se junta el agua de lluvia» (hondonadas del DSM, S20) + contexto de drenes OSM.
 * Apagada por defecto. Se usa en /mapa, /me-llega-el-agua y /escenarios con el mismo texto de límites.
 */
export function PondingLayerPanel({ map, ready, idPrefix }: { map: maplibregl.Map | null; ready: boolean; idPrefix: string }) {
  const [st, setSt] = useState<ManifestState>({ status: 'loading' });
  const [drainage, setDrainage] = useState<HydroManifest | null>(null);
  const [on, setOn] = useState(false);
  const [drainOn, setDrainOn] = useState(false);
  const [raster, setRaster] = useState<PondingRaster | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const centered = useRef(false);

  useEffect(() => {
    let alive = true;
    void Promise.all([clientData.pluvialManifest(), clientData.hydroManifest('osm-pilot-drainage')])
      .then(([p, d]) => {
        if (!alive) return;
        setDrainage(d.status === 'ok' ? d.data : null);
        if (p.status === 'ok') setSt({ status: 'ready', manifest: p.data });
        else if (p.status === 'missing') setSt({ status: 'missing' });
        else setSt({ status: 'error', message: p.message });
      })
      .catch((e: unknown) => alive && setSt({ status: 'error', message: e instanceof Error ? e.message : 'error desconocido' }));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (st.status !== 'ready' || !on) return;
    let alive = true;
    loadPondingRaster(st.manifest)
      .then((r) => {
        if (!alive) return;
        setProblem(null);
        setRaster(r);
      })
      .catch((e: unknown) => alive && setProblem(`No se pudo cargar la capa de hondonadas: ${e instanceof Error ? e.message : String(e)}`));
    return () => {
      alive = false;
    };
  }, [st, on]);

  useEffect(() => {
    if (!map || !ready) return;
    try {
      const shown = applyPondingOverlay(map, raster, on);
      if (rootRef.current) rootRef.current.dataset.pondingApplied = String(shown); // marca para las verificaciones: la capa está en el estilo del mapa
    } catch (e) {
      const msg = `No se pudo dibujar la capa de hondonadas: ${e instanceof Error ? e.message : String(e)}`;
      queueMicrotask(() => setProblem(msg));
      return;
    }
    if (on && raster && !centered.current) {
      centered.current = true; // la primera vez, encuadra el área piloto si el mapa está a escala país (/mapa)
      if (map.getZoom() < 9) {
        const [w, s, e, n] = raster.bbox;
        map.fitBounds([[w, s], [e, n]], { padding: 20, duration: 600 });
      }
    }
  }, [map, ready, raster, on]);

  // Drenes y alcantarillas de OSM: contexto, no es la red pluvial oficial
  useEffect(() => {
    if (!map || !ready) return;
    if (map.getLayer(DRAIN_LAYER)) {
      map.setLayoutProperty(DRAIN_LAYER, 'visibility', drainOn ? 'visible' : 'none');
      return;
    }
    if (!drainOn || !drainage) return;
    let alive = true;
    loadHydroCollection(drainage)
      .then((fc) => {
        if (!alive || map.getLayer(DRAIN_LAYER)) return;
        if (!map.getSource(DRAIN_SRC)) map.addSource(DRAIN_SRC, { type: 'geojson', data: fc as never });
        map.addLayer({ id: DRAIN_LAYER, type: 'line', source: DRAIN_SRC, minzoom: 10, paint: { 'line-color': '#7a2e8e', 'line-width': ['match', ['get', 'kind'], 'culvert', 2.5, 1.2], 'line-dasharray': [2, 1.5] } });
      })
      .catch(() => alive && setProblem('No se pudieron cargar los drenes de OpenStreetMap.'));
    return () => {
      alive = false;
    };
  }, [map, ready, drainOn, drainage]);

  const layerState: LayerState = !on ? 'off' : problem ? 'error' : raster ? 'ready' : 'loading';

  if (st.status === 'loading') return <p className="help" role="status">Cargando capa de hondonadas…</p>;
  if (st.status === 'missing') return <p className="help">Capa de zonas donde se junta el agua de lluvia: todavía no publicada.</p>;
  if (st.status === 'error') return <div className="msg msg-error" role="alert">No se pudo cargar la capa de hondonadas: {st.message}</div>;
  const { manifest } = st;
  const { min_depth_m, deep_depth_m } = manifest.thresholds;
  const id = (s: string) => `${idPrefix}-${s}`;
  return (
    <div ref={rootRef} className="ponding-panel" data-testid="ponding-panel" data-ponding-state={layerState}>
      <div className="map-tools">
        <label htmlFor={id('ponding')}>
          <input id={id('ponding')} type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} /> Zonas donde se junta el agua de lluvia
        </label>
        {on && layerState === 'loading' && <span className="help" role="status">Dibujando…</span>}
        {problem && <span className="help" role="alert">{problem}</span>}
      </div>
      {on && (
        <>
          <div className="legend ponding-legend" aria-label="Leyenda de zonas donde se junta el agua de lluvia">
            <span><i className="sw sw-pond-shallow" /> Hondonada somera (relleno de {m1(min_depth_m)} m o más)</span>
            <span><i className="sw sw-pond-deep" /> Hondonada profunda (relleno de {m1(deep_depth_m)} m o más)</span>
            <span><i className="sw sw-sar-none" /> Sin color: sin hondonada en el relieve (o fuera del área piloto)</span>
          </div>
          <p className="help" role="note">
            <strong>Solo es el relieve, no un pronóstico ni un mapa de agua real.</strong> El modelo del terreno (DSM de 30 m) incluye edificios y árboles, solo cubre el área
            piloto (Gran Asunción y Limpio), la profundidad es del relleno del relieve y no una altura de agua, y no está validado con eventos reales de anegamiento.{' '}
            <strong>No se modela el desagüe:</strong> la red pluvial oficial (municipalidad, ESSAP, MOPC) no es pública, así que no sabemos cuánta agua evacúa. Datos: Copernicus GLO-30; cálculo propio (
            <a href="https://github.com/josepanz/pronostica-ysyry-py/blob/main/docs/methodology/pluvial.md" target="_blank" rel="noopener noreferrer">método</a>).
          </p>
        </>
      )}
      <div className="map-tools">
        <label htmlFor={id('drain')}>
          <input id={id('drain')} type="checkbox" checked={drainOn} onChange={(e) => setDrainOn(e.target.checked)} disabled={!drainage} /> Drenes y alcantarillas (OSM, solo contexto)
        </label>
        {!drainage && <span className="help">Drenes de OSM no publicados todavía.</span>}
      </div>
      {drainOn && drainage && (
        <p className="help" role="note">
          Aviso: la red pluvial oficial no es pública. Estos trazos de OpenStreetMap (línea violeta punteada, se ven desde el zoom 10) están muy incompletos y la capacidad de desagüe NO está modelada. {drainage.attribution}
        </p>
      )}
    </div>
  );
}
