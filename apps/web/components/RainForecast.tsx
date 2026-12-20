'use client';
import { useEffect, useState } from 'react';
import type { LatLon } from '@/lib/location/parse';
import { formatDate } from '@/lib/series';
import {
  FORECAST_LABEL,
  OPEN_METEO_ATTRIBUTION,
  OPEN_METEO_LINK,
  fetchForecast,
  type ForecastResult,
} from '@/lib/openMeteo';

type Loaded = { key: string; result: ForecastResult };

export function RainForecast({ point }: { point: LatLon }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const key = `${point.lat},${point.lon}`;

  useEffect(() => {
    let alive = true;
    void fetchForecast(point.lat, point.lon).then((result) => alive && setLoaded({ key, result }));
    return () => {
      alive = false;
    };
  }, [point, key]);
  const state: { status: 'loading' } | ForecastResult = loaded?.key === key ? loaded.result : { status: 'loading' };

  const max = state.status === 'ok' ? Math.max(1, ...state.days.map((d) => d.precipitationMm ?? 0)) : 1;

  return (
    <section aria-labelledby="lluvia-title">
      <h3 id="lluvia-title">Lluvia</h3>
      <p className="muted"><strong>{FORECAST_LABEL}.</strong> Próximos 7 días para este punto.</p>
      {state.status === 'loading' && <p role="status">Consultando pronóstico…</p>}
      {state.status === 'error' && (
        <p className="msg msg-warn" role="alert">
          No se pudo obtener el pronóstico de lluvia: {state.message} No mostramos valores de reemplazo.
        </p>
      )}
      {state.status === 'ok' && (
        <>
          <ul className="rain-bars" aria-label="Lluvia pronosticada por día, en milímetros">
            {state.days.map((d) => (
              <li key={d.date}>
                <span className="rain-bar-track">
                  <span className="rain-bar" style={{ height: `${((d.precipitationMm ?? 0) / max) * 100}%` }} />
                </span>
                <span className="rain-val">{d.precipitationMm === null ? 's/d' : `${d.precipitationMm.toFixed(1)} mm`}</span>
                <span className="rain-prob">{d.probabilityPct === null ? '' : `${d.probabilityPct}%`}</span>
                <span className="rain-date">{formatDate(d.date).slice(0, 5)}</span>
              </li>
            ))}
          </ul>
          <p className="muted">Barras: lluvia diaria acumulada (mm). Porcentaje: probabilidad máxima de precipitación del día.</p>
        </>
      )}
      <p className="muted">
        {OPEN_METEO_ATTRIBUTION} — <a href={OPEN_METEO_LINK} rel="noreferrer">open-meteo.com</a>. Servicio gratuito para uso no comercial.
      </p>
    </section>
  );
}
