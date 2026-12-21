'use client';
import { useEffect, useState } from 'react';
import { fetchPlaceRain, type PlaceRainResult } from '../citizen/rain';

/** Pronóstico de lluvia a 16 días para un punto (una consulta por lugar y sesión). `null` mientras carga o sin punto. */
export function useRainForecast(lat: number | null, lon: number | null): PlaceRainResult | null {
  const key = lat === null || lon === null ? null : `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const [res, setRes] = useState<{ key: string; r: PlaceRainResult } | null>(null);
  useEffect(() => {
    if (key === null || lat === null || lon === null) return;
    let alive = true;
    void fetchPlaceRain(lat, lon).then((r) => alive && setRes({ key, r }));
    return () => {
      alive = false;
    };
  }, [lat, lon, key]);
  return key !== null && res && res.key === key ? res.r : null;
}
