'use client';
import { useEffect, useState } from 'react';
import type { PilotRoads } from '../contracts';
import { clientData } from '../data/client';

export type RoadsState = { status: 'loading' } | { status: 'missing' } | { status: 'error'; message: string } | { status: 'ready'; roads: PilotRoads };

let cached: Promise<RoadsState> | null = null;

/** Carga (una vez por sesión, ~1,3 MB) las calles y rutas OSM con el nivel de conexión del terreno. Sin el archivo, la web sigue igual. */
export function useRoads(enabled = true): RoadsState {
  const [state, setState] = useState<RoadsState>({ status: 'loading' });
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    cached ??= clientData
      .pilotRoads()
      .then((r): RoadsState => (r.status === 'ok' ? { status: 'ready', roads: r.data } : r.status === 'missing' ? { status: 'missing' } : { status: 'error', message: r.message }))
      .catch((e: unknown): RoadsState => ({ status: 'error', message: e instanceof Error ? e.message : 'error desconocido' }));
    void cached.then((s) => alive && setState(s));
    return () => {
      alive = false;
    };
  }, [enabled]);
  return state;
}
