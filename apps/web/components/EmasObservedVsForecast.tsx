'use client';
import { useRainForecast } from '@/lib/rain/useRainForecast';
import { GRAN_ASUNCION } from '@/lib/rain/summary';
import { EMAS_ATTRIBUTION, EMAS_CAVEAT, EMAS_LABEL, EMAS_NEAR_KM, EMAS_RULE_NOTE, chooseNearby, kmText, mmText, localHm } from '@/lib/emas/nearby';
import { useEmas } from '@/lib/emas/useEmas';
import { FORECAST_LABEL } from '@/lib/openMeteo';
import { ChosenEmas, EmasFreshnessNote } from './EmasNearby';
import { IconCloudRain } from './Icons';

/** /pronostico: lo medido hoy y ayer por la estación automática de la DMH más cercana al centro de Gran Asunción, junto al pronóstico de hoy. */
export function EmasObservedVsForecast() {
  const s = useEmas();
  const fc = useRainForecast(GRAN_ASUNCION.lat, GRAN_ASUNCION.lon);
  const choice = s.status === 'ok' ? chooseNearby(GRAN_ASUNCION.lat, GRAN_ASUNCION.lon, s.all) : null;
  const today = fc?.status === 'ok' ? fc.days[0] : undefined;
  const live = choice?.used?.live;
  return (
    <section className="rain-place" aria-labelledby="lluvia-medida-h" data-testid="lluvia-medida-asuncion">
      <h3 id="lluvia-medida-h"><IconCloudRain className="note-icon" /> Lo que ya llovió (medido) frente a lo pronosticado</h3>
      {s.status === 'loading' && <p role="status">Consultando las estaciones automáticas…</p>}
      {s.status === 'missing' && <p className="muted">Todavía no hay datos de estaciones automáticas publicados.</p>}
      {s.status === 'error' && <p className="msg msg-warn" role="status">No pudimos leer las estaciones automáticas: {s.message}</p>}
      {s.status === 'ok' && choice && (
        <>
          <ChosenEmas choice={choice} testId="lluvia-medida-asuncion" />
          {live && today && today.mm !== null && (
            <p className="emas-compare" data-testid="lluvia-medida-vs-pronostico">
              <span><strong>Hoy, medido hasta ahora{live.obs_at ? ` (a las ${localHm(live.obs_at)})` : ''}:</strong> {mmText(live.today_mm)} — {EMAS_LABEL}, a {kmText(choice.used!.km)} del centro.</span>
              <span><strong>Hoy, pronosticado para todo el día:</strong> {mmText(Math.round(today.mm * 10) / 10)} — {FORECAST_LABEL}.</span>
            </p>
          )}
          <EmasFreshnessNote s={s} />
        </>
      )}
      <p className="help">
        Una estación mide un punto y el pronóstico es un promedio de modelo para ~1 km: no se espera que coincidan. Esta lluvia no entra en el pronóstico del nivel del río. Estación elegida: la más cercana al centro de Gran Asunción a {EMAS_NEAR_KM} km o menos con
        datos al día. {EMAS_RULE_NOTE} {EMAS_CAVEAT} Fuente: {EMAS_ATTRIBUTION}.
      </p>
    </section>
  );
}
