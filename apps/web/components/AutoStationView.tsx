import Link from 'next/link';
import type { AutoStation, AutoStationsFile } from '@/lib/contracts';
import { autoSeries, changeText, riverLabel } from '@/lib/places/auto';
import { formatDate, formatMeters } from '@/lib/series';
import { Disclaimer } from './Notices';
import { SeriesChartLoader } from './SeriesChartLoader';

export const AUTO_NO_REFERENCE = 'No hay cero de escala ni niveles de alerta publicados: el número solo sirve para ver si el agua sube o baja en ese punto.';

/** Página de una estación automática (S33). */
export function AutoStationView({ station, file }: { station: AutoStation; file: AutoStationsFile }) {
  const l = station.latest;
  return (
    <>
      <h1>{station.name}</h1>
      <p className="muted">{riverLabel(station.river)} · {station.department} · Estación automática de la DMH</p>
      <Disclaimer />
      <p className="msg msg-warn" role="note"><strong>{AUTO_NO_REFERENCE}</strong></p>
      {station.status === 'maintenance' && <p className="msg msg-warn" role="status">La DMH la muestra en mantenimiento.</p>}
      {l ? (
        <p>Última lectura: <strong>{formatMeters(l.value)}</strong> el {formatDate(l.date)}; {changeText(l.change_cm)}.</p>
      ) : (
        <p>Sin lectura todavía.</p>
      )}
      {l && station.stale && <p className="msg msg-warn" role="status">Lectura desactualizada: tiene más de {file.stale_days} días.</p>}
      <p className="muted">{station.location.note} ({station.location.lat.toFixed(4)}, {station.location.lon.toFixed(4)})</p>
      {station.companion_station_id && (
        <p>
          En la misma ciudad está la <Link href={`/estaciones/${station.companion_station_id}/`}>estación convencional</Link>, con serie larga. Los dos valores pueden diferir.
        </p>
      )}
      {station.observations.length > 0 && (
        <>
          <h2>Serie de nivel (m)</h2>
          <SeriesChartLoader series={autoSeries(station)} stationName={station.name} />
          <p className="muted">Acumulada por este sitio desde que empezó a leer la fuente: un valor por día, sin control de calidad. La DMH solo muestra la última lectura.</p>
          <div className="table-scroll">
            <table>
              <caption>Lecturas acumuladas, más recientes primero</caption>
              <thead><tr><th scope="col">Fecha</th><th scope="col">Nivel (m)</th><th scope="col">Variación diaria (cm)</th></tr></thead>
              <tbody>
                {station.observations.slice(-60).reverse().map((o) => (
                  <tr key={o.date}><td>{formatDate(o.date)}</td><td>{o.value.toFixed(2)}</td><td>{o.change_cm ?? 'S/D'}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <p className="help">Fuente: <a href={file.source_url}>DMH, estaciones automáticas</a>. {file.attribution}</p>
    </>
  );
}
