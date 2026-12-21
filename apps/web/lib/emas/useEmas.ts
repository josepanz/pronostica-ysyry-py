'use client';
import { useEffect, useState } from 'react';
import type { EmasLatest } from '../contracts';
import { clientData } from '../data/client';
import { joinEmas, type EmasJoined } from './nearby';

export type EmasState =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'error'; message: string }
  | { status: 'ok'; all: EmasJoined[]; latest: EmasLatest };

let cached: Promise<EmasState> | null = null;

/** Una carga por sesión: catálogo + última lectura. Si falla no se cachea. */
export function loadEmas(): Promise<EmasState> {
  if (cached) return cached;
  const p = (async (): Promise<EmasState> => {
    try {
      const [st, lt] = await Promise.all([clientData.emasStations(), clientData.emasLatest()]);
      if (st.status === 'invalid') return { status: 'error', message: st.message };
      if (lt.status === 'invalid') return { status: 'error', message: lt.message };
      if (st.status === 'missing' || lt.status === 'missing') return { status: 'missing' };
      return { status: 'ok', all: joinEmas(st.data.stations, lt.data), latest: lt.data };
    } catch (e) {
      return { status: 'error', message: e instanceof Error ? e.message : 'error desconocido' };
    }
  })();
  cached = p;
  void p.then((s) => {
    if (s.status === 'error') cached = null;
  });
  return p;
}
export const clearEmasCache = (): void => {
  cached = null;
};

export function useEmas(): EmasState {
  const [s, setS] = useState<EmasState>({ status: 'loading' });
  useEffect(() => {
    let alive = true;
    void loadEmas().then((r) => alive && setS(r));
    return () => {
      alive = false;
    };
  }, []);
  return s;
}
