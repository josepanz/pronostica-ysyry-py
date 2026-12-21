'use client';
import { useEffect, useState } from 'react';
import type { SarFloodedArea, SarManifest } from '../contracts';
import { clientData } from '../data/client';

export interface SarData {
  manifest: SarManifest;
  series: SarFloodedArea;
}
export type SarState = { status: 'loading' } | { status: 'missing' } | { status: 'error'; message: string } | { status: 'ready'; data: SarData };

let cached: Promise<SarState> | null = null;

async function load(): Promise<SarState> {
  const [m, s] = await Promise.all([clientData.sarManifest(), clientData.sarFloodedArea()]);
  if (m.status === 'missing' || s.status === 'missing') return { status: 'missing' };
  if (m.status === 'invalid') return { status: 'error', message: m.message };
  if (s.status === 'invalid') return { status: 'error', message: s.message };
  return { status: 'ready', data: { manifest: m.data, series: s.data } };
}

/** Carga (una vez por sesión) el manifiesto y la serie de agua observada por radar. */
export function useSar(): SarState {
  const [state, setState] = useState<SarState>({ status: 'loading' });
  useEffect(() => {
    let alive = true;
    cached ??= load().catch((e: unknown): SarState => ({ status: 'error', message: e instanceof Error ? e.message : 'error desconocido' }));
    void cached.then((r) => alive && setState(r));
    return () => {
      alive = false;
    };
  }, []);
  return state;
}
