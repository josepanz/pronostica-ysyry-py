'use client';
import * as maplibregl from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import { POI_LABELS, POI_LAYER, POI_MIN_ZOOM, POI_SRC, POI_STYLE, drawPoiIcon, poiFeatures } from '@/lib/poi/layer';
import { usePoi } from '@/lib/poi/usePoi';
import type { LatLon } from '@/lib/location/parse';

/**
 * «Lugares de referencia» en el mapa (S28): supermercados, escuelas, hospitales, etc. de OpenStreetMap, visibles desde el
 * zoom 13. Al tocar uno se abre su nombre y tipo y el botón para consultar si el agua llega ahí.
 */
export function PoiLayerPanel({ map, ready, idPrefix, onAsk }: { map: maplibregl.Map | null; ready: boolean; idPrefix: string; onAsk: (p: LatLon, name?: string) => void }) {
  const data = usePoi();
  const [on, setOn] = useState(true);
  const ask = useRef(onAsk);
  useEffect(() => {
    ask.current = onAsk;
  }, [onAsk]);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!map || !ready || !data) return;
    if (!map.getSource(POI_SRC)) {
      for (const [id, s] of Object.entries(POI_STYLE)) {
        const img = drawPoiIcon(s.letter, s.color);
        if (img && !map.hasImage(`poi-${id}`)) map.addImage(`poi-${id}`, img, { pixelRatio: 2 });
      }
      map.addSource(POI_SRC, { type: 'geojson', data: poiFeatures(data) as never, attribution: data.attribution });
      map.addLayer({ id: POI_LAYER, type: 'symbol', source: POI_SRC, minzoom: POI_MIN_ZOOM, layout: { 'icon-image': ['concat', 'poi-', ['get', 'cat']], 'icon-allow-overlap': false, 'icon-padding': 1 } });
      map.addLayer({
        id: POI_LABELS,
        type: 'symbol',
        source: POI_SRC,
        minzoom: POI_MIN_ZOOM + 1.5,
        layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-optional': true },
        paint: { 'text-color': '#111827', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 },
      });
    }
    if (root.current) root.current.dataset.poiApplied = String(data.points.length);
  }, [map, ready, data]);

  useEffect(() => {
    if (!map || !ready || !data) return;
    for (const id of [POI_LAYER, POI_LABELS]) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  }, [map, ready, data, on]);

  useEffect(() => {
    if (!map || !ready) return;
    let popup: maplibregl.Popup | null = null;
    const click = (e: maplibregl.MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f || f.geometry.type !== 'Point') return;
      const [lon, lat] = f.geometry.coordinates as [number, number];
      const wrap = document.createElement('div');
      wrap.className = 'poi-popup';
      const name = document.createElement('strong');
      name.textContent = String(f.properties?.name ?? '');
      const kind = document.createElement('p');
      kind.textContent = String(f.properties?.label ?? '');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn';
      btn.textContent = '¿Me llega el agua aquí?';
      btn.addEventListener('click', () => {
        popup?.remove();
        ask.current({ lat, lon }, name.textContent ?? undefined);
      });
      wrap.append(name, kind, btn);
      popup?.remove();
      popup = new maplibregl.Popup({ offset: 14 }).setLngLat([lon, lat]).setDOMContent(wrap).addTo(map);
    };
    const enter = () => (map.getCanvas().style.cursor = 'pointer');
    const leave = () => (map.getCanvas().style.cursor = '');
    map.on('click', POI_LAYER, click);
    map.on('mouseenter', POI_LAYER, enter);
    map.on('mouseleave', POI_LAYER, leave);
    return () => {
      popup?.remove();
      map.off('click', POI_LAYER, click);
      map.off('mouseenter', POI_LAYER, enter);
      map.off('mouseleave', POI_LAYER, leave);
    };
  }, [map, ready]);

  return (
    <div ref={root} className="poi-panel" data-testid="poi-panel">
      <div className="map-tools">
        <label htmlFor={`${idPrefix}-poi`}>
          <input id={`${idPrefix}-poi`} type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} disabled={!data} /> Lugares de referencia (se ven al acercar el mapa)
        </label>
        {!data && <span className="help">Sin lugares publicados todavía.</span>}
      </div>
      {data && on && <p className="help">Supermercados, estaciones de servicio, escuelas, salud y más: {data.attribution}, ODbL. Puede faltar o estar mal.</p>}
    </div>
  );
}
