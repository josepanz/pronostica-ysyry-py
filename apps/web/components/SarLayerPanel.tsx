'use client';
import type * as maplibregl from 'maplibre-gl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { applySarOverlay } from '@/lib/sar/overlay';
import { loadSarMask, type SarMask } from '@/lib/sar/mask';
import { sarForDate } from '@/lib/sar/retro';
import { SAR_ATTRIBUTION_SHORT, SAR_LABEL, SAR_REASON, sarDate } from '@/lib/sar/text';
import { useSar } from '@/lib/sar/useSar';

const f1 = (n: number) => n.toFixed(1).replace('.', ',');

/** Capa «Agua observada por satélite»: casilla, selector de fecha de pasada, leyenda y pie con fecha/fuente. */
export function SarLayerPanel({ map, ready, idPrefix, date, today }: { map: maplibregl.Map | null; ready: boolean; idPrefix: string; date?: string | null; today?: string }) {
  const st = useSar();
  const [on, setOn] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [mask, setMask] = useState<SarMask | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const centered = useRef(false);

  const masks = useMemo(() => (st.status === 'ready' ? [...st.data.manifest.masks].sort((a, b) => b.datetime.localeCompare(a.datetime)) : []), [st]);
  // Retrospectiva (S22): con una fecha pasada, la pasada con máscara a ±3 días se propone sola (y enciende la capa la primera vez).
  const retro = st.status === 'ready' && date && today && date < today ? sarForDate(st.data.manifest, st.data.series, date) : null;
  const suggestedId = retro?.mask?.entry.id ?? null;
  const [userPicked, setUserPicked] = useState(false);
  const current = masks.find((m) => m.id === (userPicked ? sel : (suggestedId ?? sel))) ?? masks[0] ?? null;
  const autoOn = useRef(false);
  useEffect(() => {
    if (suggestedId && !autoOn.current) {
      autoOn.current = true;
      centered.current = true; // encendida sola (p. ej. durante ▶): nunca reencuadra el mapa
      setOn(true);
    }
  }, [suggestedId]);
  const pass = st.status === 'ready' && current ? st.data.series.passes.find((p) => p.id === current.id) : undefined;

  useEffect(() => {
    if (st.status !== 'ready' || !on || !current) return;
    let alive = true;
    const { grid, bbox } = st.data.manifest;
    loadSarMask(current.path, bbox, grid.width, grid.height)
      .then((m) => {
        if (!alive) return;
        setProblem(null);
        setMask(m);
      })
      .catch((e: unknown) => alive && setProblem(`No se pudo cargar la máscara de agua: ${e instanceof Error ? e.message : String(e)}`));
    return () => {
      alive = false;
    };
  }, [st, on, current]);

  useEffect(() => {
    if (!map || !ready) return;
    applySarOverlay(map, mask, on);
    if (on && mask && !centered.current) {
      centered.current = true; // la primera vez, encuadra el área que cubre el radar (el mapa de /mapa arranca a escala país)
      const [w, s, e, n] = mask.bbox;
      map.fitBounds([[w, s], [e, n]], { padding: 20, duration: 600 });
    }
  }, [map, ready, mask, on]);

  if (st.status === 'loading') return <p className="help" role="status">Cargando agua observada por satélite…</p>;
  if (st.status === 'missing') return <p className="help">Capa de agua observada por satélite: todavía no publicada.</p>;
  if (st.status === 'error') return <div className="msg msg-error" role="alert">No se pudo cargar la capa de agua observada: {st.message}</div>;
  const { manifest } = st.data;
  const selectId = `${idPrefix}-sar-date`;
  return (
    <div className="sar-panel">
      <div className="map-tools">
        <label>
          <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} /> Agua observada por satélite (radar)
        </label>
        {on && (
          <span className="sar-date">
            <label htmlFor={selectId}>Fecha de la pasada</label>
            <select id={selectId} value={current?.id ?? ''} onChange={(e) => { setUserPicked(true); setSel(e.target.value); }}>
              {masks.map((m) => (
                <option key={m.id} value={m.id}>
                  {sarDate(m.date)} · {SAR_REASON[m.reason]}
                </option>
              ))}
            </select>
          </span>
        )}
        {problem && <span className="help" role="alert">{problem}</span>}
      </div>
      {on && (
        <>
          <div className="legend sar-legend" aria-label="Leyenda de agua observada por satélite">
            <span><i className="sw sw-sar-flood" /> Agua observada fuera del cauce permanente</span>
            <span><i className="sw sw-sar-channel" /> Agua dentro del cauce permanente (tenue)</span>
            <span><i className="sw sw-sar-none" /> Sin color: el radar no vio agua (o no puede verla)</span>
          </div>
          {retro && date && (
            <p className="help" role="status" data-testid="sar-retro-resumen">
              {retro.mask ? `Para el ${sarDate(date)} se muestra la pasada del ${sarDate(retro.mask.entry.date)} (${retro.mask.offsetDays === 0 ? 'ese mismo día' : `a ${Math.abs(retro.mask.offsetDays)} ${Math.abs(retro.mask.offsetDays) === 1 ? 'día' : 'días'}`}).` : 'No hay una pasada con imagen publicada cerca de la fecha elegida: elegí otra en la lista.'}
            </p>
          )}
          {current && (
            <p className="help" role="status">
              <strong>{sarDate(current.date)}</strong> (pasada ~06 h, hora local) · {SAR_LABEL}.
              {pass?.flooded_km2 != null && pass.status === 'ok' && <> Área observada fuera del cauce: {f1(pass.flooded_km2)} km².</>}
              {pass?.status === 'partial' && <> Esta pasada solo cubre una franja del área (cobertura {Math.round(pass.coverage * 100)} %): lo que falta queda sin dato.</>}
              {pass?.level_m != null && <> Nivel en Asunción ese día: {pass.level_m.toFixed(2).replace('.', ',')} m.</>}
            </p>
          )}
          <p className="help">
            No ve el agua entre edificios, bajo árboles ni cuando el viento la riza; puede confundir superficies lisas con agua. {SAR_ATTRIBUTION_SHORT(manifest)}{' '}
            <a href={manifest.source.source_url} target="_blank" rel="noopener noreferrer">Fuente</a>.
          </p>
        </>
      )}
    </div>
  );
}
