'use client';
import type * as maplibregl from 'maplibre-gl';
import { useEffect, useMemo, useState } from 'react';
import { applySarOverlay } from '@/lib/sar/overlay';
import { loadSarMask, type SarMask } from '@/lib/sar/mask';
import { sarDateSummary, sarForDate } from '@/lib/sar/retro';
import { SAR_LABEL } from '@/lib/sar/text';
import { useSar } from '@/lib/sar/useSar';

/** Opacidad del agua satelital: deja ver abajo el agua simulada para compararlas. */
const RETRO_OPACITY = 0.6;

/**
 * Retrospectiva (S22): si la fecha mostrada es pasada y hay una pasada del radar con máscara publicada a ±3 días, la superpone
 * («agua vista por el satélite ese día») junto al agua simulada, encendida por defecto. Sin máscara, solo cuenta qué hay.
 */
export function SarRetroOverlay({ map, ready, date, today }: { map: maplibregl.Map | null; ready: boolean; date: string; today: string }) {
  const st = useSar();
  const [on, setOn] = useState(true);
  const [loaded, setLoaded] = useState<{ path: string; mask: SarMask } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const past = date < today;
  const r = useMemo(() => (st.status === 'ready' && past ? sarForDate(st.data.manifest, st.data.series, date) : null), [st, past, date]);
  const entry = r?.mask?.entry ?? null;

  useEffect(() => {
    if (st.status !== 'ready' || !entry || !on) return;
    let alive = true;
    const { grid, bbox } = st.data.manifest;
    loadSarMask(entry.path, bbox, grid.width, grid.height)
      .then((m) => {
        if (!alive) return;
        setProblem(null);
        setLoaded({ path: entry.path, mask: m });
      })
      .catch((e: unknown) => alive && setProblem(`No se pudo cargar la imagen del satélite: ${e instanceof Error ? e.message : String(e)}`));
    return () => {
      alive = false;
    };
  }, [st, entry, on]);

  const mask = loaded && entry && loaded.path === entry.path ? loaded.mask : null;
  useEffect(() => {
    if (!map || !ready) return;
    applySarOverlay(map, mask, past && on && !!entry, RETRO_OPACITY);
  }, [map, ready, mask, past, on, entry]);

  if (!past || st.status !== 'ready' || !r) return null;
  return (
    <div className="sar-panel sar-retro" data-testid="sar-retro">
      <div className="map-tools">
        <label>
          <input type="checkbox" checked={on && !!entry} disabled={!entry} onChange={(e) => setOn(e.target.checked)} /> Agua vista por el satélite ese día
        </label>
      </div>
      {entry && on && (
        <div className="legend sar-legend" aria-label="Leyenda del agua vista por el satélite">
          <span><i className="sw sw-sar-flood" /> Agua vista por el satélite (radar), fuera del cauce permanente</span>
          <span><i className="sw sw-safe" /> Azul: el agua que simula el modelo con el nivel de esa fecha</span>
        </div>
      )}
      <p className="help" role="status" data-testid="sar-retro-resumen">
        {sarDateSummary(r, date)} {entry && `Es ${SAR_LABEL}.`}
      </p>
      {problem && <p className="help" role="alert">{problem}</p>}
    </div>
  );
}
