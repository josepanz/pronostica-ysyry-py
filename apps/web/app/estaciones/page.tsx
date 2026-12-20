import type { Metadata } from 'next';
import Link from 'next/link';
import { DataProblem, Disclaimer } from '@/components/Notices';
import { Freshness } from '@/components/StatusIcon';
import { serverData } from '@/lib/data/server';
import { PRECISION_LABEL } from '@/lib/labels';
import { formatDate, formatMeters } from '@/lib/series';
import { countWithoutLocation, sortStations } from '@/lib/stations';

export const metadata: Metadata = { title: 'Estaciones' };

export default async function Estaciones() {
  const stations = await serverData.stations();
  const rows = stations.status === 'ok' ? sortStations(stations.data.stations) : [];
  const without = countWithoutLocation(rows);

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
          <div className="table-wide">
            <table>
              <caption>Estaciones convencionales, ordenadas por río y nombre</caption>
              <thead>
                <tr>
                  <th scope="col">Estación</th>
                  <th scope="col">Río</th>
                  <th scope="col">Último valor</th>
                  <th scope="col">Fecha</th>
                  <th scope="col">Frescura</th>
                  <th scope="col">Ubicación</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.id}>
                    <th scope="row">
                      <Link href={`/estaciones/${s.id}/`}>{s.name}</Link>
                    </th>
                    <td>{s.river ?? 'Sin dato'}</td>
                    <td>{s.latest ? formatMeters(s.latest.value) : 'Sin lectura'}</td>
                    <td>{s.latest ? formatDate(s.latest.date) : '—'}</td>
                    <td>
                      <Freshness status={s.freshness.status} />
                    </td>
                    <td>
                      {s.location ? `Sí (${PRECISION_LABEL[s.location.precision]})` : 'No: la fuente no publica ubicación'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
