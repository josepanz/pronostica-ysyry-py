import type { Metadata } from 'next';
import Link from 'next/link';
import { AUTO_NO_REFERENCE } from '@/components/AutoStationView';
import { changeText, groupByAutoRiver, riverLabel, statusText } from '@/lib/places/auto';
import { todayInAsuncion } from '@/lib/scenarios/trend';
import { DataProblem, Disclaimer } from '@/components/Notices';
import { Freshness } from '@/components/StatusIcon';
import { serverData } from '@/lib/data/server';
import { PRECISION_LABEL } from '@/lib/labels';
import { formatDate, formatMeters } from '@/lib/series';
import { countWithoutLocation, groupByRiver, sortStations } from '@/lib/stations';
import { shortTrend, trendText } from '@/lib/places/rivers';

export const metadata: Metadata = { title: 'Estaciones' };

export default async function Estaciones() {
  const stations = await serverData.stations();
  const rows = stations.status === 'ok' ? sortStations(stations.data.stations) : [];
  const without = countWithoutLocation(rows);
  const autos = await serverData.autoStations();
  const today = todayInAsuncion(new Date());
  const upstream = await serverData.upstreamIndex();
  const parana = upstream.status === 'ok' ? upstream.data.stations.filter((g) => g.river === 'Paraná') : [];

  return (
    <>
      <h1>Estaciones</h1>
      <p className="lead">
        Estaciones convencionales de nivel de río de la DMH. Cada una se actualiza por separado: la frescura indica si su
        última corrida de ingesta fue correcta y reciente.
      </p>
      <Disclaimer />
      <DataProblem loaded={stations} what="estaciones" />
      {stations.status === 'ok' && rows.length === 0 && <div className="empty">Sin estaciones en el catálogo publicado.</div>}
      {rows.length > 0 && (
        <>
          <p>
            {rows.length} estaciones, {rows.length - without} con ubicación publicada por la fuente y {without} sin ubicación. Las
            estaciones sin ubicación no aparecen en el <Link href="/mapa/">mapa</Link> ni se usan para «estación más cercana».
          </p>
          {groupByRiver(rows).map(([river, list]) => (
            <section key={river} aria-label={`Río ${river}`}>
              <h2>Río {river}</h2>
              <div className="table-wide">
                <table>
                  <caption>Estaciones de la DMH en el río {river}</caption>
                  <thead>
                    <tr>
                      <th scope="col">Estación</th>
                      <th scope="col">Último valor</th>
                      <th scope="col">Fecha</th>
                      <th scope="col">Frescura</th>
                      <th scope="col">Ubicación</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((s) => (
                      <tr key={s.id}>
                        <th scope="row">
                          <Link href={`/estaciones/${s.id}/`}>{s.name}</Link>
                        </th>
                        <td>{s.latest ? formatMeters(s.latest.value) : 'Sin lectura'}</td>
                        <td>{s.latest ? formatDate(s.latest.date) : '—'}</td>
                        <td>
                          <Freshness status={s.freshness.status} />
                        </td>
                        <td>{s.location ? `Sí (${PRECISION_LABEL[s.location.precision]})` : 'No: la fuente no publica ubicación'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </>
      )}
      {autos.status === 'ok' && autos.data.stations.length > 0 && (
        <section aria-labelledby="automaticas" data-testid="estaciones-automaticas">
          <h2 id="automaticas">Estaciones automáticas de la DMH (afluentes, lago y Paraguay)</h2>
          <p className="msg msg-warn" role="note">{AUTO_NO_REFERENCE} Las ubicaciones son aproximadas.</p>
          {groupByAutoRiver(autos.data.stations).map(([river, list]) => (
            <div className="table-wide" key={river}>
              <table>
                <caption>{riverLabel(river)}</caption>
                <thead>
                  <tr><th scope="col">Estación</th><th scope="col">Último valor</th><th scope="col">Fecha</th><th scope="col">Variación diaria</th><th scope="col">Estado</th></tr>
                </thead>
                <tbody>
                  {list.map((s) => (
                    <tr key={s.id}>
                      <th scope="row"><Link href={`/estaciones/${s.id}/`}>{s.name}</Link></th>
                      <td>{s.latest ? formatMeters(s.latest.value) : 'Sin lectura'}</td>
                      <td>{s.latest ? formatDate(s.latest.date) : '—'}</td>
                      <td>{s.latest ? changeText(s.latest.change_cm) : '—'}</td>
                      <td>{statusText(s, today)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </section>
      )}
      {parana.length > 0 && (
        <section aria-labelledby="escalas-argentinas">
          <h2 id="escalas-argentinas">Río Paraná: escalas de la orilla argentina (INA)</h2>
          <p>
            Lecturas de la Prefectura Naval Argentina publicadas por el INA, con sus niveles de alerta y evacuación oficiales. Cada escala
            tiene su propio cero: esos niveles valen solo para esa regla, no para las estaciones de la DMH.
          </p>
          <div className="table-wide">
            <table>
              <caption>Escalas argentinas del río Paraná</caption>
              <thead>
                <tr><th scope="col">Escala</th><th scope="col">Último valor</th><th scope="col">Fecha</th><th scope="col">Alerta</th><th scope="col">Evacuación</th><th scope="col">Últimos días</th></tr>
              </thead>
              <tbody>
                {parana.map((g) => (
                  <tr key={g.id}>
                    <th scope="row">{g.name}</th>
                    <td>{g.latest ? formatMeters(g.latest.value) : 'Sin lectura'}</td>
                    <td>{g.latest ? formatDate(g.latest.date) : '—'}</td>
                    <td>{g.reference_levels ? formatMeters(g.reference_levels.alert_m) : '—'}</td>
                    <td>{g.reference_levels ? formatMeters(g.reference_levels.evacuation_m) : '—'}</td>
                    <td>{trendText(shortTrend(g.recent ?? []))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
