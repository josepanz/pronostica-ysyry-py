'use client';
import { useEffect, useMemo, useState } from 'react';
import { loadSarMask, sarAtPoint, type SarPointResult } from '@/lib/sar/mask';
import { sarDateSummary, sarForDate, sarWhen } from '@/lib/sar/retro';
import { SAR_LABEL, sarDate, sarSentence } from '@/lib/sar/text';
import { useSar } from '@/lib/sar/useSar';

interface Props {
  name: string;
  lat: number;
  lon: number;
  /** Fecha mostrada y hoy (S22): si la fecha es pasada se busca la pasada del radar de ESE día (±3 días) en vez de la última. */
  date?: string;
  today?: string;
}

/** Evidencia de apoyo: ¿vio agua el radar en este lugar en la última pasada (o, en retrospectiva, ese día)? No cambia el 🟢🟡🔴. */
export function SarEvidence({ name, lat, lon, date, today }: Props) {
  const st = useSar();
  const [res, setRes] = useState<{ r: SarPointResult; date: string; when: string | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const retro = !!date && !!today && date < today;
  const forDate = useMemo(() => (st.status === 'ready' && retro && date ? sarForDate(st.data.manifest, st.data.series, date) : null), [st, retro, date]);
  const target = useMemo(() => {
    if (st.status !== 'ready') return null;
    if (retro) return forDate?.mask ? { entry: forDate.mask.entry, when: sarWhen(forDate.mask) } : null;
    const latest = [...st.data.manifest.masks].sort((a, b) => b.datetime.localeCompare(a.datetime))[0];
    return latest ? { entry: latest, when: null } : null;
  }, [st, retro, forDate]);
  useEffect(() => {
    if (st.status !== 'ready' || !target) return;
    const { manifest } = st.data;
    let alive = true;
    loadSarMask(target.entry.path, manifest.bbox, manifest.grid.width, manifest.grid.height)
      .then((m) => {
        if (!alive) return;
        setFailed(false);
        setRes({ r: sarAtPoint(m, lat, lon), date: target.entry.date, when: target.when });
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [st, target, lat, lon]);
  const shown = res && target && res.date === target.entry.date ? res : null;

  if (st.status !== 'ready' && st.status !== 'loading') return null; // sin datos satelitales: la respuesta no cambia
  return (
    <aside className="card sar-evidence" aria-labelledby="sar-ev-h">
      <h3 id="sar-ev-h">{retro ? `Lo que vio el satélite en ${name} (fecha elegida)` : `Lo que vio el satélite en ${name}`}</h3>
      {st.status === 'loading' && <p role="status">Mirando la última pasada del satélite…</p>}
      {failed && <p className="help">No pudimos leer la pasada del satélite.</p>}
      {retro && forDate && !forDate.mask && date && <p data-testid="sar-sin-mascara">{sarDateSummary(forDate, date)}</p>}
      {shown && (
        <>
          <p>{sarSentence(shown.r, shown.date, shown.when ?? undefined)}</p>
          <p className="help">
            Es una pista de apoyo, {SAR_LABEL}; no cambia la respuesta de arriba. Pasada del {sarDate(shown.date)}; el radar no ve agua entre edificios ni bajo árboles.{' '}
            {retro ? 'Es la imagen más cercana a la fecha elegida: el agua pudo cambiar entre una cosa y otra.' : 'La pasada es de hace días: el agua puede haber cambiado.'}
          </p>
        </>
      )}
    </aside>
  );
}
