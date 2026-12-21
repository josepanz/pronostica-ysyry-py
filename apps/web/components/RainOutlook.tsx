'use client';
import { PLUVIAL_NOTE, assessPluvial, type PondingResult } from '@/lib/citizen/pluvial';
import { RAIN_THRESHOLD_NOTE, classifyRainDay, rainDaySentence } from '@/lib/citizen/rain';
import { dayMonth } from '@/lib/citizen/simple';
import { FORECAST_LABEL, OPEN_METEO_ATTRIBUTION, OPEN_METEO_LINK } from '@/lib/openMeteo';
import { rainSummarySentence, summarizeRain } from '@/lib/rain/summary';
import { useRainForecast } from '@/lib/rain/useRainForecast';
import { IconCloudRain } from './Icons';

const mm1 = (n: number) => n.toFixed(1).replace('.', ',');

/**
 * Bloque compacto de lluvia pronosticada (Open-Meteo, 16 días) para una ubicación, con los mismos umbrales y rótulos que la vista ciudadana.
 * `days` limita cuántos días se resumen y dibujan (7 en las estaciones, 16 en la ficha del punto y en /pronostico).
 * `ponding`: si se pasa, agrega el aviso de anegamiento por lluvia (hondonada + lluvia fuerte).
 */
export function RainOutlook({
  lat,
  lon,
  days = 16,
  heading = 'Lluvia pronosticada',
  headingLevel = 3,
  testId,
  ponding = null,
}: {
  lat: number;
  lon: number;
  days?: number;
  heading?: string;
  headingLevel?: 2 | 3;
  testId: string;
  ponding?: PondingResult | null;
}) {
  const r = useRainForecast(lat, lon);
  const H = `h${headingLevel}` as 'h2' | 'h3';
  const hid = `${testId}-h`;
  return (
    <section className="rain-place rain-outlook" aria-labelledby={hid} data-testid={testId}>
      <H id={hid}><IconCloudRain className="note-icon" /> {heading}</H>
      <p className="muted"><strong>{FORECAST_LABEL}.</strong> Próximos {days} días para este lugar.</p>
      {!r && <p role="status">Consultando el pronóstico de lluvia…</p>}
      {r?.status === 'error' && (
        <p className="msg msg-warn" role="status">No pudimos consultar el pronóstico de lluvia: {r.message} No mostramos valores de reemplazo.</p>
      )}
      {r?.status === 'ok' && <Body days={r.days} n={days} ponding={ponding} />}
      <p className="help">
        Cantidad y probabilidad son pronósticos de un modelo, no una medición, y fallan más cuanto más lejos. Aviso oficial: DMH. {RAIN_THRESHOLD_NOTE}{' '}
        {OPEN_METEO_ATTRIBUTION} — <a href={OPEN_METEO_LINK} rel="noreferrer">open-meteo.com</a>.
      </p>
    </section>
  );
}

function Body({ days, n, ponding }: { days: Parameters<typeof summarizeRain>[0]; n: number; ponding: PondingResult | null }) {
  const s = summarizeRain(days, n);
  if (s.days.length === 0) return <p>Open-Meteo no devolvió días de pronóstico.</p>;
  const max = Math.max(1, ...s.days.map((d) => d.mm ?? 0));
  const pa = ponding?.status === 'ok' ? assessPluvial(ponding.ponding, s.days) : null;
  return (
    <>
      <p className="river-main" data-testid="lluvia-resumen">{rainSummarySentence(s)}</p>
      {s.wettest && (s.wettest.mm ?? 0) >= 1 && <p className="muted">Día más lluvioso: {rainDaySentence(s.wettest)} ({dayMonth(s.wettest.date)}).</p>}
      {s.heavyDays.length > 0 && (
        <ul className="rain-list" aria-label="Días con lluvia fuerte">
          {s.heavyDays.map((d) => (
            <li key={d.date} className={`rain-${classifyRainDay(d)}`}>
              {dayMonth(d.date)}, {rainDaySentence(d)}
              {classifyRainDay(d) === 'very-heavy' ? ' · lluvia muy fuerte' : ' · lluvia fuerte'}
            </li>
          ))}
        </ul>
      )}
      <ul className="rain-bars" aria-label="Lluvia pronosticada por día, en milímetros">
        {s.days.map((d) => {
          const c = classifyRainDay(d);
          return (
            <li key={d.date} className={c === 'heavy' || c === 'very-heavy' ? 'rain-day-heavy' : undefined}>
              <span className="rain-bar-track">
                <span className="rain-bar" style={{ height: `${((d.mm ?? 0) / max) * 100}%` }} />
              </span>
              <span className="rain-val">{d.mm === null ? 's/d' : mm1(d.mm)}</span>
              <span className="rain-prob">{d.probabilityPct === null ? '' : `${d.probabilityPct}%`}</span>
              <span className="rain-date">{dayMonth(d.date)}</span>
            </li>
          );
        })}
      </ul>
      <p className="muted">Barras: lluvia diaria acumulada (mm). Porcentaje: probabilidad máxima de precipitación del día. Borde ámbar: día de lluvia fuerte.</p>
      {pa && pa.level !== 'none' && (
        <div className="pluvial-box" role="note" data-testid="aviso-pluvial">
          <strong>{pa.text}</strong> <span>{PLUVIAL_NOTE}</span>
        </div>
      )}
      {pa && pa.level === 'none' && <p className="muted" data-testid="pluvial-ok">Anegamiento por lluvia: {pa.text}</p>}
    </>
  );
}
