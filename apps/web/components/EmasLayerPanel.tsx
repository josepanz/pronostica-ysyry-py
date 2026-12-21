'use client';
import * as maplibregl from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import {
  EMAS_ATTRIBUTION,
  EMAS_CAVEAT,
  EMAS_LABEL,
  STATUS_LABEL,
  ageText,
  isFreshEmas,
  localDayHm,
  localDmy,
  markerText,
  markerTone,
  mmText,
  todayYesterdayText,
  type EmasJoined,
} from '@/lib/emas/nearby';
import { useEmas } from '@/lib/emas/useEmas';
import { EmasFreshnessNote } from './EmasNearby';

function popupContent(j: EmasJoined): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'emas-popup';
  const add = (tag: 'strong' | 'p', text: string, cls?: string) => {
    const el = document.createElement(tag);
    el.textContent = text;
    if (cls) el.className = cls;
    wrap.append(el);
  };
  const { station: s, live } = j;
  add('strong', s.name);
  add('p', [s.city, s.department].filter(Boolean).join(', ') + ` · ${s.network}`, 'muted');
  if (live && isFreshEmas(j)) {
    add('p', `Lluvia: ${todayYesterdayText(live)}.`);
    add('p', `Última lectura ${live.obs_at ? localDayHm(live.obs_at) : 's/d'} (hora de Paraguay), ${ageText(live.delay_hours)}.`);
  } else {
    add('p', `No transmite al día (${STATUS_LABEL[live?.status ?? 'sin_datos']}). ${live?.obs_at ? `Última lectura: ${localDmy(live.obs_at)}${live.rain_mm !== null ? ` (${mmText(live.rain_mm)} en esa lectura)` : ''}.` : 'Sin lecturas.'} No se muestra lluvia de hoy.`, 'help');
  }
  add('p', EMAS_LABEL, 'muted');
  return wrap;
}

/** Capa «Lluvia observada (estaciones DMH)»: lluvia de hoy por estación automática; las que no transmiten al día, en gris. Apagada por defecto. */
export function EmasLayerPanel({ map, ready, idPrefix }: { map: maplibregl.Map | null; ready: boolean; idPrefix: string }) {
  const [on, setOn] = useState(false);
  const s = useEmas();
  const markers = useRef<maplibregl.Marker[]>([]);

  useEffect(() => {
    markers.current.forEach((m) => m.remove());
    markers.current = [];
    if (!map || !ready || !on || s.status !== 'ok') return;
    for (const j of s.all) {
      if (j.station.source_status === 'inactivo') continue;
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `emas-marker emas-tone-${markerTone(j)}`;
      el.textContent = markerText(j);
      el.title = `${j.station.name}: ${isFreshEmas(j) && j.live ? todayYesterdayText(j.live) : 'sin transmitir al día'}`;
      el.setAttribute('aria-label', `Estación automática ${j.station.name}: ${isFreshEmas(j) && j.live ? todayYesterdayText(j.live) : 'sin transmitir al día'}`);
      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([j.station.lon, j.station.lat])
        .setPopup(new maplibregl.Popup({ offset: 16 }).setDOMContent(popupContent(j)))
        .addTo(map);
      // El clic en el marcador abre su ficha y no «consulta el punto» del mapa: se corta la propagación y se alterna el popup a mano.
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        marker.togglePopup();
      });
      markers.current.push(marker);
    }
    return () => {
      markers.current.forEach((m) => m.remove());
      markers.current = [];
    };
  }, [map, ready, on, s]);

  const id = `${idPrefix}-emas`;
  const fresh = s.status === 'ok' ? s.all.filter(isFreshEmas).length : 0;
  const total = s.status === 'ok' ? s.all.filter((j) => j.station.source_status !== 'inactivo').length : 0;
  return (
    <div className="emas-panel" data-testid="emas-panel">
      <div className="map-tools">
        <label htmlFor={id}>
          <input id={id} type="checkbox" checked={on} disabled={s.status !== 'ok'} onChange={(e) => setOn(e.target.checked)} /> Lluvia observada (estaciones DMH)
        </label>
        {s.status === 'loading' && <span className="help" role="status">Cargando estaciones automáticas…</span>}
        {s.status === 'missing' && <span className="help">Estaciones automáticas: todavía no publicadas.</span>}
        {s.status === 'error' && <span className="help" role="alert">No se pudieron leer las estaciones automáticas.</span>}
      </div>
      {on && s.status === 'ok' && (
        <div className="legend" aria-label="Leyenda de lluvia observada" data-testid="emas-leyenda">
          <span><i className="swatch swatch-emas-dry" /> Hoy sin lluvia registrada</span>
          <span><i className="swatch swatch-emas-light" /> Menos de 5 mm</span>
          <span><i className="swatch swatch-emas-moderate" /> 5 a 20 mm</span>
          <span><i className="swatch swatch-emas-heavy" /> 20 mm o más</span>
          <span><i className="swatch swatch-emas-stale" /> Sin transmitir al día (—, no se muestra lluvia)</span>
          <span className="muted">
            Número = lluvia de hoy hasta ahora, en mm, {EMAS_LABEL}. {fresh} de {total} estaciones transmiten al día. {EMAS_CAVEAT} Fuente: {EMAS_ATTRIBUTION}.
          </span>
          <EmasFreshnessNote s={s} />
        </div>
      )}
    </div>
  );
}
