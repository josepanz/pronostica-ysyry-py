import Link from 'next/link';
import { Disclaimer, DataProblem, FORECAST_UNAVAILABLE } from '@/components/Notices';
import { Freshness } from '@/components/StatusIcon';
import { serverData } from '@/lib/data/server';
import { formatDate, formatMeters } from '@/lib/series';
import { HIGHLIGHT_STATION_ID } from '@/lib/stations';
import { SOURCE_STATUS_LABEL, VERIFICATION_LABEL } from '@/lib/labels';

export default async function Home() {
  const [stations, sources, event] = await Promise.all([
    serverData.stations(),
    serverData.sources(),
    serverData.event('1983'),
  ]);
  const featured = stations.status === 'ok' ? stations.data.stations.find((s) => s.id === HIGHLIGHT_STATION_ID) : undefined;
  const sourceName = (id: string): string =>
    (sources.status === 'ok' && sources.data.sources.find((s) => s.id === id)?.name) || id;

  return (
    <>
      <h1>Pronostica PY</h1>
      <p className="lead">
        Explorá datos del agua, lluvias y territorio para entender qué ocurre, qué podría ocurrir y qué
        evidencia respalda cada resultado.
      </p>
      <Disclaimer />
      <div className="actions">
        <Link className="btn" href="/mapa/">Consultá una ubicación</Link>
        <Link className="btn btn-secondary" href="/metodologia/">Cómo leer los datos</Link>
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
        <strong>{FORECAST_UNAVAILABLE}</strong>
      </div>

      <h2>Estado de las fuentes</h2>
      <DataProblem loaded={sources} what="fuentes" />
      {sources.status === 'ok' && (
        <ul>
          {sources.data.sources.map((s) => (
            <li key={s.id}>
              <strong>{s.name}</strong> ({s.organization}): {SOURCE_STATUS_LABEL[s.status]}
            </li>
          ))}
        </ul>
      )}
      <p><Link href="/datos/">Ver catálogo completo de datos</Link></p>

      <h2>Evento destacado: 1983</h2>
      {event.status !== 'ok' ? (
        <DataProblem loaded={event} what="datos del evento 1983" />
      ) : (
        <div className="card card-feature">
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
