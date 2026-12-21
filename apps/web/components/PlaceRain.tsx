'use client';
import { useEffect, useState } from 'react';
import { longDate } from '@/lib/citizen/simple';
import type { DateRange } from '@/lib/citizen/range';
import {
  RAIN_THRESHOLD_NOTE,
  classifyRainDay,
  fetchPlaceRain,
  inRainWindow,
  rainDaySentence,
  rainForRange,
  rainWindowLastDay,
  type PlaceRainResult,
} from '@/lib/citizen/rain';
import { OPEN_METEO_ATTRIBUTION, OPEN_METEO_LINK } from '@/lib/openMeteo';
import { dayMonth } from '@/lib/citizen/simple';
import { PLUVIAL_NOTE, assessPluvial, type PondingResult } from '@/lib/citizen/pluvial';
import { IconCloudRain } from './Icons';

/** Lluvia pronosticada para el lugar (Open-Meteo, hasta 16 días) en las fechas del rango elegido. */
export function PlaceRain({ name, lat, lon, today, range, date, ponding }: { name: string; lat: number; lon: number; today: string; range: DateRange; date: string; ponding: PondingResult | null }) {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const [res, setRes] = useState<{ key: string; r: PlaceRainResult } | null>(null);
  useEffect(() => {
    let alive = true;
    void fetchPlaceRain(lat, lon).then((r) => alive && setRes({ key, r }));
    return () => {
      alive = false;
    };
  }, [lat, lon, key]);
  const r: PlaceRainResult | null = res && res.key === key ? res.r : null;
  const last = rainWindowLastDay(today);

  return (
    <section className="rain-place" aria-labelledby="lluvia-lugar" data-testid="lluvia-lugar">
      <h3 id="lluvia-lugar"><IconCloudRain className="note-icon" /> Lluvia en {name}</h3>
      {!r && <p role="status">Consultando el pronóstico de lluvia…</p>}
      {r?.status === 'error' && <p className="msg msg-warn" role="status">No pudimos consultar el pronóstico de lluvia: {r.message} No mostramos valores de reemplazo.</p>}
      {r?.status === 'ok' && (() => {
        const shown = r.days.find((d) => d.date === date);
        const inRange = rainForRange(r.days, range.from, range.to);
        const considered = inRange.length ? inRange : shown ? [shown] : [];
        const pa = assessPluvial(ponding?.status === 'ok' ? ponding.ponding : null, considered);
        return (
          <>
            {ponding?.status === 'ok' && pa.level !== 'none' && (
              <div className="pluvial-box" role="note" data-testid="aviso-pluvial">
                <strong>{pa.text}</strong> <span>{PLUVIAL_NOTE}</span>
              </div>
            )}
            {ponding?.status === 'ok' && pa.level === 'none' && considered.length > 0 && <p className="muted" data-testid="pluvial-ok">Anegamiento por lluvia: {pa.text}</p>}
            {ponding && ponding.status !== 'ok' && ponding.status !== 'outside' && <p className="muted">No pudimos evaluar el anegamiento por lluvia en este lugar.</p>}
            {shown ? (
              <p className="river-main" data-testid="lluvia-fecha">Para el {dayMonth(date)}: {rainDaySentence(shown)}.</p>
            ) : (
              <p>
                {inRainWindow(today, date)
                  ? 'Sin dato de lluvia para esa fecha.'
                  : `Para el ${dayMonth(date)} no hay pronóstico de lluvia: el servicio llega hasta el ${dayMonth(last)} (16 días).`}
              </p>
            )}
            {inRange.length > 1 && (
              <details>
                <summary>Lluvia día por día en el rango elegido</summary>
                <ul className="rain-list">
                  {inRange.map((d) => (
                    <li key={d.date} className={`rain-${classifyRainDay(d)}`}>
                      {longDate(d.date)}: {rainDaySentence(d).split(': ')[1]}
                      {classifyRainDay(d) === 'heavy' && ' · lluvia fuerte'}
                      {classifyRainDay(d) === 'very-heavy' && ' · lluvia muy fuerte'}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        );
      })()}
      <p className="help">
        Cantidad y probabilidad son pronósticos de un modelo, no una medición, y fallan más cuanto más lejos. Aviso oficial: DMH. {RAIN_THRESHOLD_NOTE}{' '}
        {OPEN_METEO_ATTRIBUTION} — <a href={OPEN_METEO_LINK} rel="noreferrer">open-meteo.com</a>.
      </p>
    </section>
  );
}
