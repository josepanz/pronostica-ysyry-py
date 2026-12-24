'use client';
import { useEffect, useState } from 'react';
import type { FloodCorridor } from '../contracts';
import { clientData } from '../data/client';
import { paranaStationIds, type ParanaSeries } from './parana';

let cache: Promise<ParanaSeries | null> | null = null;

async function load(c: FloodCorridor): Promise<ParanaSeries | null> {
  const got = await Promise.all(paranaStationIds(c).map(async (id) => [id, await clientData.upstreamSeries(id)] as const));
  const out: ParanaSeries = {};
  for (const [id, r] of got) {
    if (r.status !== 'ok') return null;
    out[id] = new Map(r.data.observations.map((o) => [o[0], o[1]] as const));
  }
  return out;
}

/** Lecturas del Paraná: se descargan recién cuando hace falta (`needed`). null = cargando o no disponibles. */
export function useParana(corridor: FloodCorridor | null, needed: boolean): ParanaSeries | null {
  const [series, setSeries] = useState<ParanaSeries | null>(null);
  useEffect(() => {
    if (!needed || !corridor) return;
    let alive = true;
    cache ??= load(corridor).catch(() => null);
    void cache.then((s) => alive && setSeries(s));
    return () => {
      alive = false;
    };
  }, [corridor, needed]);
  return series;
}
