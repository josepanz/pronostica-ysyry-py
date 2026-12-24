'use client';
import { useEffect, useState } from 'react';
import type { PoiData } from '../contracts';
import { clientData } from '../data/client';

let cached: Promise<PoiData | null> | null = null;

/** Carga (una vez por sesión) los lugares de referencia. null = sin archivo publicado o ilegible: la web sigue igual. */
export function usePoi(enabled = true): PoiData | null {
  const [data, setData] = useState<PoiData | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    cached ??= clientData
      .poi()
      .then((r) => (r.status === 'ok' ? r.data : null))
      .catch(() => null);
    void cached.then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, [enabled]);
  return data;
}
