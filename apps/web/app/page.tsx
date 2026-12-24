import Link from 'next/link';
import { Disclaimer, DataProblem, FORECAST_UNAVAILABLE } from '@/components/Notices';
import { Freshness } from '@/components/StatusIcon';
import { IconArrowDown, IconArrowFlat, IconArrowUp, IconBook, IconCloudRain, IconDatabase, IconDrop, IconMap, IconPin, IconWave } from '@/components/Icons';
import { Sparkline } from '@/components/Sparkline';
import { serverData } from '@/lib/data/server';
import { formatDate, formatMeters } from '@/lib/series';
import { HIGHLIGHT_STATION_ID } from '@/lib/stations';
import { SOURCE_STATUS_LABEL, VERIFICATION_LABEL } from '@/lib/labels';
import type { Series } from '@/lib/contracts';
import { AffectedPanel } from '@/components/AffectedPanel';
import { CitiesPanel } from '@/components/CitiesPanel';
import { EmergencyBlock } from '@/components/EmergencyBlock';
import { Disclosure } from '@/components/Disclosure';
import { ReturnPeriodSection, RiverStatus } from '@/components/ReturnPeriodSection';
import { buildCityRows } from '@/lib/cities';
import { NewsSection } from '@/components/NewsSection';

const DAY_MS = 86_400_000;
const SPARK_DAYS = 30;

function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Variación a 24 h solo si existe la observación del día anterior exacto: no se interpola. */
function change24h(series: Series): { delta: number; from: string } | null {
  const obs = series.observations;
  const last = obs[obs.length - 1];
  if (!last) return null;
  const prev = obs.find((o) => o.date === shiftDate(last.date, -1));
  return prev ? { delta: last.value - prev.value, from: prev.date } : null;
}

function Trend({ delta }: { delta: number }) {
  const cm = Math.round(delta * 100);
  const kind = cm > 0 ? 'up' : cm < 0 ? 'down' : 'flat';
  const word = kind === 'up' ? 'subió' : kind === 'down' ? 'bajó' : 'sin cambios';
  const text = `${cm > 0 ? '+' : cm < 0 ? '−' : ''}${Math.abs(cm)} cm en 24 h`;
  return (
    <span className={`trend trend-${kind}`}>
      {kind === 'up' ? <IconArrowUp /> : kind === 'down' ? <IconArrowDown /> : <IconArrowFlat />}
      {text}
      <span className="sr-only"> ({word})</span>
    </span>
  );
}

export default async function Home() {
  const [stations, sources, event, returnPeriods, affected, news] = await Promise.all([
    serverData.stations(),
    serverData.sources(),
    serverData.event('1983'),
    serverData.returnPeriods(HIGHLIGHT_STATION_ID),
    serverData.affected(),
    serverData.news(),
  ]);
  const featured = stations.status === 'ok' ? stations.data.stations.find((s) => s.id === HIGHLIGHT_STATION_ID) : undefined;
  const series = featured ? await serverData.series(featured.id) : null;
  const sourceName = (id: string): string =>
    (sources.status === 'ok' && sources.data.sources.find((s) => s.id === id)?.name) || id;

  const obs = series?.status === 'ok' ? series.data.observations : [];
  const lastObs = obs[obs.length - 1];
  const spark = lastObs ? obs.filter((o) => o.date > shiftDate(lastObs.date, -SPARK_DAYS)).map((o) => ({ date: o.date, value: o.value })) : [];
  const trend = series?.status === 'ok' ? change24h(series.data) : null;
  const reading = featured?.latest ?? null;
  const peak = event.status === 'ok' ? event.data.peak : null;
  const toPeakCm = reading && peak ? Math.round((peak.value - reading.value) * 100) : null;
  const cityStations = stations.status === 'ok' ? stations.data.stations.filter((s) => s.river === 'Paraguay') : [];
  const citySeries = Object.fromEntries(
    await Promise.all(
      cityStations.map(async (s) => {
        const l = s.id === featured?.id ? series : await serverData.series(s.id);
        return [s.id, l?.status === 'ok' ? l.data : null] as const;
      }),
    ),
  );
  const cityRows = stations.status === 'ok' ? buildCityRows(stations.data.stations, citySeries) : [];

  return (
    <>
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-grid">
          <div>
            <p className="eyebrow">Observatorio abierto · Paraguay</p>
            <h1 id="hero-title">El agua, a la vista de todos</h1>
            <p className="lead">
              Explorá datos del agua, lluvias y territorio para entender qué ocurre, qué podría ocurrir y qué
              evidencia respalda cada resultado.
            </p>
            <div className="actions">
              <Link className="btn" prefetch={false} href="/me-llega-el-agua/"><IconDrop /> ¿Me llega el agua?</Link>
              <Link className="btn btn-secondary" prefetch={false} href="/mapa/"><IconPin /> Consultá tu ubicación</Link>
              <Link className="btn btn-secondary" prefetch={false} href="/metodologia/">Cómo leer los datos</Link>
            </div>
          </div>
          <div className="reading" aria-live="off">
            <p className="reading-label">Río Paraguay · Asunción</p>
            {featured && reading ? (
              <>
                <p className="reading-value">
                  <span className="reading-num">{reading.value.toFixed(2).replace('.', ',')}</span>
                  <span className="reading-unit">m</span>
                  {trend ? <Trend delta={trend.delta} /> : null}
                </p>
                <p className="reading-meta">
                  Lectura del {formatDate(reading.date)} · {sourceName(featured.source_id)}
                  {trend ? '' : ' · variación 24 h: sin lectura del día anterior'}
                </p>
                <RiverStatus rp={returnPeriods} level={reading.value} />
                {peak && toPeakCm !== null && (
                  <p className="reading-meta" data-testid="vs-maximo">
                    {toPeakCm > 0
                      ? `A ${toPeakCm} cm del máximo histórico de la DMH (${formatMeters(peak.value)}, ${peak.date ? formatDate(peak.date) : 'fecha sin dato'}).`
                      : `Supera en ${Math.abs(toPeakCm)} cm el máximo histórico de la DMH (${formatMeters(peak.value)}, ${peak.date ? formatDate(peak.date) : 'fecha sin dato'}).`}
                  </p>
                )}
                {spark.length >= 2 && (
                  <>
                    <Sparkline points={spark} label={`Nivel del río en Asunción, últimos ${SPARK_DAYS} días`} />
                    <div className="spark-caption" aria-hidden="true">
                      <span>{formatDate(spark[0]?.date ?? '')}</span>
                      <span>últimos {SPARK_DAYS} días</span>
                      <span>{formatDate(reading.date)}</span>
                    </div>
                  </>
                )}
              </>
            ) : (
              <>
                <p className="reading-value"><span className="reading-num">—</span></p>
                <p className="reading-meta">Sin lectura publicada todavía. No mostramos valores de ejemplo.</p>
              </>
            )}
          </div>
        </div>
      </section>

      <Disclaimer />

      <ReturnPeriodSection rp={returnPeriods} level={reading?.value ?? null} date={reading?.date ?? null} />

      <AffectedPanel affected={affected} />

      <CitiesPanel rows={cityRows} highlightId={HIGHLIGHT_STATION_ID} />

      <EmergencyBlock />

      <NewsSection news={news} />

      <h2>Qué podés hacer</h2>
      <div className="grid">
        <Link className="card tile" prefetch={false} href="/me-llega-el-agua/">
          <span className="icon-badge badge-earth"><IconDrop /></span>
          <h3>¿Me llega el agua?</h3>
          <p>Elegí tu casa y una fecha: te decimos en palabras simples si el agua del río podría llegar. Estimación experimental, no oficial.</p>
          <span className="go">Probar ahora →</span>
        </Link>
        <Link className="card tile" prefetch={false} href="/mapa/">
          <span className="icon-badge badge-river"><IconMap /></span>
          <h3>Mapa y consulta</h3>
          <p>Ubicá un punto y mirá su elevación estimada, el curso de agua más cercano y la estación vecina.</p>
          <span className="go">Abrir el mapa →</span>
        </Link>
        <Link className="card tile" prefetch={false} href="/estaciones/">
          <span className="icon-badge badge-aqua"><IconWave /></span>
          <h3>Estaciones</h3>
          <p>Niveles diarios de los ríos, con series, huecos declarados y calidad de cada dato.</p>
          <span className="go">Ver estaciones →</span>
        </Link>
        <Link className="card tile" prefetch={false} href="/pronostico/">
          <span className="icon-badge badge-earth"><IconCloudRain /></span>
          <h3>Pronóstico</h3>
          <p>Lluvia prevista y evaluación del modelo contra datos históricos, sin maquillaje.</p>
          <span className="go">Ver pronóstico →</span>
        </Link>
        <Link className="card tile" prefetch={false} href="/datos/">
          <span className="icon-badge badge-plum"><IconDatabase /></span>
          <h3>Datos abiertos</h3>
          <p>Catálogo de fuentes con licencia, estado y limitaciones, y descargas de lo publicado.</p>
          <span className="go">Ver catálogo →</span>
        </Link>
      </div>

      <h2>Estación de referencia: Asunción</h2>
      <DataProblem loaded={stations} what="estaciones" />
      {stations.status === 'ok' && stations.data.stations.length === 0 && (
        <div className="empty">Sin estaciones en el catálogo publicado.</div>
      )}
      {stations.status === 'ok' && (
        <>
          {featured ? (
            <div className="grid">
              <article className="card card-feature">
                <span className="icon-badge badge-river"><IconDrop /></span>
                <h3><Link href={`/estaciones/${featured.id}/`}>{featured.name}</Link></h3>
                <p className="muted">{featured.river ?? 'Río sin dato'}</p>
                {featured.latest ? (
                  <>
                    <p className="big">{formatMeters(featured.latest.value)}</p>
                    <p>Fecha: {formatDate(featured.latest.date)}</p>
                  </>
                ) : (
                  <p className="big">Sin lectura</p>
                )}
                <p className="muted">Fuente: {sourceName(featured.source_id)}</p>
                <Freshness status={featured.freshness.status} />
              </article>
            </div>
          ) : (
            <div className="empty">La estación de referencia todavía no está publicada.</div>
          )}
          {stations.data.stations.length > 0 && (
            <p>
              <Link href="/estaciones/">Ver las {stations.data.stations.length} estaciones</Link>
            </p>
          )}
        </>
      )}

      <h2>Pronóstico</h2>
      <div className="empty" role="status">
        <p>
          <strong>{FORECAST_UNAVAILABLE}</strong>
        </p>
        <p>
          Hay un pronóstico <strong>experimental</strong> que se publica solo para las estaciones cuyo nivel actual
          está dentro del rango con el que se entrenó el modelo; para el resto se explica por qué se retiene. Para
          estimar escenarios en tu ubicación usá la proyección estimativa (no oficial).{' '}
          <Link href="/pronostico" prefetch={false}>
            Ver el estado del pronóstico
          </Link>
        </p>
      </div>

      <h2>Estado de las fuentes</h2>
      <Disclosure title="Ver el estado de cada fuente" memoryKey="home-fuentes" testId="estado-fuentes">
      <DataProblem loaded={sources} what="fuentes" />
      {sources.status === 'ok' && (
        <ul className="status-list">
          {sources.data.sources.map((s) => (
            <li key={s.id}>
              <strong>{s.name}</strong> ({s.organization}): {SOURCE_STATUS_LABEL[s.status]}
            </li>
          ))}
        </ul>
      )}
      </Disclosure>
      <p><Link href="/datos/">Ver catálogo completo de datos</Link></p>

      <h2>Evento destacado: 1983</h2>
      {event.status !== 'ok' ? (
        <DataProblem loaded={event} what="datos del evento 1983" />
      ) : (
        <div className="card card-feature">
          <span className="icon-badge badge-earth"><IconBook /></span>
          <h3>{event.data.name}</h3>
          {event.data.peak ? (
            <p>
              Pico anual: <strong>{formatMeters(event.data.peak.value)}</strong> — estado:{' '}
              <strong>{VERIFICATION_LABEL[event.data.peak.verification]}</strong>.
            </p>
          ) : (
            <p>Sin pico registrado.</p>
          )}
          <p><Link href="/eventos/1983/">Ver evidencia y limitaciones</Link></p>
        </div>
      )}
    </>
  );
}
