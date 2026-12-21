'use client';
import type * as maplibregl from 'maplibre-gl';
import { useEffect, useState } from 'react';
import type { HydroManifest } from '@/lib/contracts';
import { clientData } from '@/lib/data/client';
import { loadHydroCollection } from '@/lib/geo/hydroData';

export const SIAG_COLORS = { unidades: '#8a4b08', cuencas: '#b8610d', red: '#0f766e' } as const;

const LAYERS = [
  { key: 'unidades', source: 'siag-unidades', ids: ['siag-unidades-line'] },
  { key: 'cuencas', source: 'siag-cuencas', ids: ['siag-cuencas-fill', 'siag-cuencas-line'] },
  { key: 'red', source: 'siag-red', ids: ['siag-red-line'] },
] as const;
type Key = (typeof LAYERS)[number]['key'];
type Manifests = { unidades: HydroManifest | null; cuencas: HydroManifest | null; red: HydroManifest | null } | null;

/**
 * Capas opcionales de contexto del MADES – SIAGUAPY: unidades hidrográficas, cuencas y red hídrica del área piloto.
 * Apagadas por defecto; se descargan al activarlas. Atribución y estado legal visibles junto a la leyenda.
 */
export function SiaguapyLayerPanel({ map, ready, idPrefix }: { map: maplibregl.Map | null; ready: boolean; idPrefix: string }) {
  const [m, setM] = useState<Manifests>(null);
  const [on, setOn] = useState<Record<Key, boolean>>({ unidades: false, cuencas: false, red: false });
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void Promise.all([
      clientData.hydroManifest('siaguapy-unidades'),
      clientData.hydroManifest('siaguapy-cuencas'),
      clientData.hydroManifest('siaguapy-hidro-pilot'),
    ]).then(([u, c, r]) => {
      if (alive) setM({ unidades: u.status === 'ok' ? u.data : null, cuencas: c.status === 'ok' ? c.data : null, red: r.status === 'ok' ? r.data : null });
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!map || !ready || !m) return;
    let alive = true;
    for (const L of LAYERS) {
      const manifest = m[L.key];
      if (map.getLayer(L.ids[0])) {
        for (const id of L.ids) map.setLayoutProperty(id, 'visibility', on[L.key] ? 'visible' : 'none');
        continue;
      }
      if (!on[L.key] || !manifest) continue;
      loadHydroCollection(manifest)
        .then((fc) => {
          if (!alive || map.getLayer(L.ids[0])) return;
          map.addSource(L.source, { type: 'geojson', data: fc as never });
          if (L.key === 'unidades') {
            map.addLayer({ id: 'siag-unidades-line', type: 'line', source: L.source, paint: { 'line-color': SIAG_COLORS.unidades, 'line-width': 2.5, 'line-dasharray': [4, 2] } });
          } else if (L.key === 'cuencas') {
            map.addLayer({ id: 'siag-cuencas-fill', type: 'fill', source: L.source, paint: { 'fill-color': SIAG_COLORS.cuencas, 'fill-opacity': 0.06 } });
            map.addLayer({ id: 'siag-cuencas-line', type: 'line', source: L.source, paint: { 'line-color': SIAG_COLORS.cuencas, 'line-width': 1, 'line-opacity': 0.8 } });
          } else {
            map.addLayer({ id: 'siag-red-line', type: 'line', source: L.source, minzoom: 9, paint: { 'line-color': SIAG_COLORS.red, 'line-width': 1.6, 'line-opacity': 0.9 } });
          }
        })
        .catch(() => alive && setProblem('No se pudo cargar una capa del MADES – SIAGUAPY.'));
    }
    return () => {
      alive = false;
    };
  }, [map, ready, m, on]);

  const id = (s: string) => `${idPrefix}-siag-${s}`;
  const any = m && (m.unidades || m.cuencas || m.red);
  if (!m) return null;
  if (!any) return <p className="help">Capas del MADES – SIAGUAPY: todavía no publicadas.</p>;
  const ref = m.cuencas ?? m.unidades ?? m.red!;
  const toggle = (k: Key, label: string) => (
    <label htmlFor={id(k)}>
      <input id={id(k)} type="checkbox" checked={on[k]} disabled={!m[k]} onChange={(e) => setOn((o) => ({ ...o, [k]: e.target.checked }))} /> {label}
    </label>
  );
  const anyOn = on.unidades || on.cuencas || on.red;
  return (
    <div className="siaguapy-panel" data-testid="siaguapy-panel">
      <div className="map-tools">
        {toggle('unidades', 'Unidades hidrográficas (MADES)')}
        {toggle('cuencas', 'Cuencas (MADES, 2012)')}
        {toggle('red', 'Red hídrica del área piloto (MADES)')}
        {problem && <span className="help" role="alert">{problem}</span>}
      </div>
      {anyOn && (
        <div className="legend" aria-label="Leyenda de capas del MADES – SIAGUAPY">
          {on.unidades && <span><i className="swatch swatch-siag-unidad" /> Límite de unidad hidrográfica</span>}
          {on.cuencas && <span><i className="swatch swatch-siag-cuenca" /> Cuenca (muchas sin nombre en la fuente)</span>}
          {on.red && <span><i className="swatch swatch-siag-red" /> Curso de agua MADES (zoom 9 o más; sin categoría ni escala)</span>}
          <span className="muted">
            {ref.attribution}. Sin licencia explícita: se usa como información pública (Ley 5282/2014) con atribución. Capas simplificadas, solo
            contexto: no delimitan cuencas ni cauces. Descargado el {ref.extracted_at.slice(0, 10)}.
          </span>
        </div>
      )}
    </div>
  );
}
