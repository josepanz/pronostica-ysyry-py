import Link from 'next/link';
import { Disclaimer, DataProblem, FORECAST_UNAVAILABLE } from '@/components/Notices';
import { Freshness } from '@/components/StatusIcon';
import { serverData } from '@/lib/data/server';
import { formatDate, formatMeters } from '@/lib/series';
import { SOURCE_STATUS_LABEL, VERIFICATION_LABEL } from '@/lib/labels';

export default async function Home() {
  const [stations, sources, event] = await Promise.all([
    serverData.stations(),
    serverData.sources(),
    serverData.event('1983'),
  ]);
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

      <h2>Última lectura por estación</h2>
      <DataProblem loaded={stations} what="estaciones" />
      {stations.status === 'ok' && stations.data.stations.length === 0 && (
        <div className="empty">Sin estaciones en el catálogo publicado.</div>
      )}
      {stations.status === 'ok' && (
        <div className="grid">
          {stations.data.stations.map((s) => (
            <article className="card" key={s.id}>
              <h3><Link href={`/estaciones/${s.id}/`}>{s.name}</Link></h3>
              <p className="muted">{s.river ?? 'Río sin dato'}</p>
              {s.latest ? (
                <>
                  <p className="big">{formatMeters(s.latest.value)}</p>
                  <p>Fecha: {formatDate(s.latest.date)}</p>
                </>
              ) : (
                <p className="big">Sin lectura</p>
              )}
              <p className="muted">Fuente: {sourceName(s.source_id)}</p>
              <Freshness status={s.freshness.status} />
            </article>
          ))}
        </div>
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
