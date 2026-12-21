'use client';
import { useEffect, useState } from 'react';
import { loadSarMask, sarAtPoint, type SarPointResult } from '@/lib/sar/mask';
import { SAR_LABEL, sarDate, sarSentence } from '@/lib/sar/text';
import { useSar } from '@/lib/sar/useSar';

interface Props {
  name: string;
  lat: number;
  lon: number;
}

/** Evidencia de apoyo: ¿vio agua el radar en este lugar en la última pasada? No cambia el 🟢🟡🔴. */
export function SarEvidence({ name, lat, lon }: Props) {
  const st = useSar();
  const [res, setRes] = useState<{ r: SarPointResult; date: string } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (st.status !== 'ready') return;
    const { manifest } = st.data;
    const latest = [...manifest.masks].sort((a, b) => b.datetime.localeCompare(a.datetime))[0];
    if (!latest) return;
    let alive = true;
    loadSarMask(latest.path, manifest.bbox, manifest.grid.width, manifest.grid.height)
      .then((m) => {
        if (!alive) return;
        setFailed(false);
        setRes({ r: sarAtPoint(m, lat, lon), date: latest.date });
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [st, lat, lon]);

  if (st.status !== 'ready' && st.status !== 'loading') return null; // sin datos satelitales: la respuesta no cambia
  return (
    <aside className="card sar-evidence" aria-labelledby="sar-ev-h">
      <h3 id="sar-ev-h">Lo que vio el satélite en {name}</h3>
      {st.status === 'loading' && <p role="status">Mirando la última pasada del satélite…</p>}
      {failed && <p className="help">No pudimos leer la última pasada del satélite.</p>}
      {res && (
        <>
          <p>{sarSentence(res.r, res.date)}</p>
          <p className="help">
            Es una pista de apoyo, {SAR_LABEL}; no cambia la respuesta de arriba. Pasada del {sarDate(res.date)}; el radar no ve agua entre edificios ni bajo árboles. La pasada es de hace días: el agua puede haber cambiado.
          </p>
        </>
      )}
    </aside>
  );
}
