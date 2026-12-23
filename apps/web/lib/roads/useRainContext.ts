'use client';
import { useEffect, useMemo, useState } from 'react';
import { clientData } from '../data/client';
import { chooseNearby } from '../emas/nearby';
import { useEmas } from '../emas/useEmas';
import { loadPondingRaster, type PondingRaster } from '../pluvial/raster';
import { useRainForecast } from '../rain/useRainForecast';
import { rainTrigger, type RainTrigger } from './pluvial';

/** Raster de hondonadas (S20) decodificado, una vez por sesión; null mientras carga o si no está publicado. */
export function usePondingRaster(): PondingRaster | null {
  const [r, setR] = useState<PondingRaster | null>(null);
  useEffect(() => {
    let alive = true;
    void clientData
      .pluvialManifest()
      .then((m) => (m.status === 'ok' ? loadPondingRaster(m.data) : null))
      .then((x) => alive && setR(x))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return r;
}

/** ¿Hay lluvia fuerte (observada o pronosticada) para `date` cerca del punto? Mismos umbrales y estación que «Lluvia medida cerca». */
export function useRainTrigger(lat: number, lon: number, date: string, today: string): RainTrigger | null {
  const emas = useEmas();
  const rain = useRainForecast(lat, lon);
  return useMemo(() => {
    const choice = emas.status === 'ok' ? chooseNearby(lat, lon, emas.all) : null;
    return rainTrigger(date, today, choice, rain?.status === 'ok' ? rain.days : null);
  }, [emas, rain, lat, lon, date, today]);
}
