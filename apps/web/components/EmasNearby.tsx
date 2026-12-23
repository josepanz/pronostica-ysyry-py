'use client';
import { useState } from 'react';
import {
  EMAS_ATTRIBUTION,
  EMAS_CAVEAT,
  EMAS_LABEL,
  EMAS_NEAR_KM,
  EMAS_RULE_NOTE,
  EMAS_VERY_HIGH_DAY_MM,
  ageText,
  chooseNearby,
  kmText,
  localDayHm,
  localDmy,
  todayYesterdayText,
  type NearbyChoice,
} from '@/lib/emas/nearby';
import { useEmas, type EmasState } from '@/lib/emas/useEmas';
import { IconCloudRain } from './Icons';
import { CreditsLine, Disclosure } from './Disclosure';

/** Aviso si lo publicado tiene más de 6 h (la corrida horaria de las EMAS falló o está atrasada). */
export function EmasFreshnessNote({ s }: { s: Extract<EmasState, { status: 'ok' }> }) {
  const [now] = useState(() => Date.now());
  const ageH = (now - new Date(s.latest.source_updated_at).getTime()) / 3_600_000;
  const failed = s.latest.run.status === 'failed';
  return (
    <>
      <p className="muted" data-testid="emas-actualizado">
        Datos de las estaciones actualizados el {localDayHm(s.latest.source_updated_at)} (hora de Paraguay).
      </p>
      {(ageH > 6 || failed) && (
        <p className="msg msg-warn" role="status" data-testid="emas-viejo">
          {failed ? 'La última actualización de las estaciones automáticas falló' : 'Los datos de las estaciones automáticas no se actualizan hace más de 6 horas'}: los valores pueden estar desactualizados.
        </p>
      )}
    </>
  );
}

/** Texto de la estación elegida; también lo usan /pronostico y el mapa. */
export function ChosenEmas({ choice, testId }: { choice: NearbyChoice; testId: string }) {
  const { used, closerStale } = choice;
  return (
    <>
      {used?.live && (
        <p className="river-main" data-testid={`${testId}-resumen`}>
          Lluvia medida cerca (estación {used.station.name}, a {kmText(used.km)}): {todayYesterdayText(used.live)}.
        </p>
      )}
      {used?.live && (
        <p className="muted">
          Última lectura {used.live.obs_at ? localDayHm(used.live.obs_at) : 's/d'} (hora de Paraguay), {ageText(used.live.delay_hours)} · {EMAS_LABEL}.
          {((used.live.today_mm ?? 0) >= EMAS_VERY_HIGH_DAY_MM || (used.live.yesterday_mm ?? 0) >= EMAS_VERY_HIGH_DAY_MM) && ' Valor muy alto: sin control de calidad, puede ser un error del sensor.'}
        </p>
      )}
      {!used && (
        <p data-testid={`${testId}-sin`}>No hay una estación automática de la DMH al día a {EMAS_NEAR_KM} km o menos de este lugar, así que no mostramos lluvia medida.</p>
      )}
      {closerStale?.live && (
        <p className="muted" data-testid={`${testId}-lejana`}>
          La estación más cercana, {closerStale.station.name} (a {kmText(closerStale.km)}), no transmite al día: {closerStale.live.obs_at ? `su última lectura es del ${localDmy(closerStale.live.obs_at)}` : 'no tiene lecturas'}. No se usa.
        </p>
      )}
    </>
  );
}

/** «Lluvia medida cerca»: estación automática de la DMH más cercana (≤ 25 km) que transmita al día. */
export function EmasNearby({
  lat,
  lon,
  heading = 'Lluvia medida cerca',
  headingLevel = 3,
  testId,
}: {
  lat: number;
  lon: number;
  heading?: string;
  headingLevel?: 2 | 3;
  testId: string;
}) {
  const s = useEmas();
  const H = `h${headingLevel}` as 'h2' | 'h3';
  const hid = `${testId}-h`;
  return (
    <section className="rain-place emas-nearby" aria-labelledby={hid} data-testid={testId}>
      <H id={hid}><IconCloudRain className="note-icon" /> {heading}</H>
      {s.status === 'loading' && <p role="status">Consultando las estaciones automáticas…</p>}
      {s.status === 'missing' && <p className="muted">Todavía no hay datos de estaciones automáticas publicados.</p>}
      {s.status === 'error' && <p className="msg msg-warn" role="status">No pudimos leer las estaciones automáticas: {s.message} No mostramos valores de reemplazo.</p>}
      {s.status === 'ok' && (
        <>
          <ChosenEmas choice={chooseNearby(lat, lon, s.all)} testId={testId} />
          <EmasFreshnessNote s={s} />
        </>
      )}
      <CreditsLine>Fuente: DMH, estaciones automáticas</CreditsLine>
      <Disclosure title="Fuentes y límites de la lluvia medida" memoryKey={`emas-${testId}`}>
        <p className="help">
          {EMAS_RULE_NOTE} {EMAS_CAVEAT} Fuente: {EMAS_ATTRIBUTION}.
        </p>
      </Disclosure>
    </section>
  );
}
