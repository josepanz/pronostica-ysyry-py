import type { Metadata } from 'next';
import { AnnualExtremesSection } from '@/components/AnnualExtremesSection';
import { SeriesChartLoader } from '@/components/SeriesChartLoader';
import { DataProblem, Disclaimer } from '@/components/Notices';
import { Freshness } from '@/components/StatusIcon';
import { dataUrl } from '@/lib/config';
import { serverData } from '@/lib/data/server';
import { PRECISION_LABEL, formatDateTime } from '@/lib/labels';
import { formatDate, formatMeters } from '@/lib/series';

export const dynamicParams = false;

const TABLE_ROWS = 60;

/** Con `output: export` Next exige al menos una ruta: sin estaciones se genera un marcador que muestra el estado vacío. */
const PLACEHOLDER_ID = 'sin-datos';

export async function generateStaticParams(): Promise<{ id: string }[]> {
  const stations = await serverData.stations();
  const ids = stations.status === 'ok' ? stations.data.stations.map((s) => s.id) : [];
  return (ids.length > 0 ? ids : [PLACEHOLDER_ID]).map((id) => ({ id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return { title: `Estación ${id}` };
}

export default async function EstacionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const stations = await serverData.stations();
  const station = stations.status === 'ok' ? stations.data.stations.find((s) => s.id === id) : undefined;
  if (!station) {
    return (
      <>
        <h1>Estación</h1>
        <div className="empty" role="status">
          <strong>Sin datos publicados todavía.</strong> No hay una estación publicada con el identificador «{id}».
        </div>
      </>
    );
  }
  const series = await serverData.series(id);
  const extremes = await serverData.annualExtremes(id);
  const obs = series.status === 'ok' ? series.data.observations : [];
  const lastObs = obs[obs.length - 1];

  return (
    <>
      <h1>{station.name}</h1>
      <p className="muted">{station.river ?? 'Río sin dato'} · Fuente: {station.source_id} · Código {station.source_station_code}</p>
      <Disclaimer />
      <p><Freshness status={station.freshness.status} /> Último éxito: {formatDateTime(station.freshness.last_success_at)}</p>
      {station.latest ? (
        <p>Última lectura: <strong>{formatMeters(station.latest.value)}</strong> el {formatDate(station.latest.date)}.</p>
      ) : (
        <p>Sin lectura todavía.</p>
      )}
      {station.location && (
        <p className="muted">
          Ubicación {PRECISION_LABEL[station.location.precision]}: {station.location.lat.toFixed(5)}, {station.location.lon.toFixed(5)}. {station.location.note}
        </p>
      )}

      <h2>Serie de nivel (m)</h2>
      <DataProblem loaded={series} what="datos de la serie de esta estación" />
      {series.status === 'ok' && obs.length === 0 && <div className="empty">La serie no tiene observaciones.</div>}
      {series.status === 'ok' && obs.length > 0 && (
        <>
          <SeriesChartLoader series={series.data} stationName={station.name} />
          <p className="muted">
            Unidad: metros · Fuente: {lastObs?.source_dataset} · Última fecha: {lastObs ? formatDate(lastObs.date) : '—'}. Los huecos se
            muestran cortados y sombreados; no se interpolan.
          </p>
          <p className="muted">
            Serie diaria publicada: 2021–2025 (Anuarios DMH) y desde diciembre 2026 (acumulación diaria). 1904–2020 no está disponible
            públicamente. El anuario 2023 no pasó la validación contra sus propios promedios y máximos y no se publica (queda como hueco). El gráfico abre en los últimos 90 días; usá el control inferior para ampliar el rango.
          </p>
          <div className="actions">
            <a className="btn" href={dataUrl(`series/${id}.csv`)} download>Descargar CSV</a>
            <a className="btn btn-secondary" href={dataUrl(`series/${id}.json`)} download>Descargar JSON</a>
          </div>
          <details>
            <summary>Ver tabla de los últimos {TABLE_ROWS} días con dato (alternativa accesible al gráfico)</summary>
            <div className="table-scroll">
              <table>
                <caption>Últimas {TABLE_ROWS} observaciones, más recientes primero. La serie completa está en el CSV.</caption>
                <thead><tr><th scope="col">Fecha</th><th scope="col">Nivel (m)</th><th scope="col">Calidad</th><th scope="col">Texto original</th></tr></thead>
                <tbody>
                  {obs.slice(-TABLE_ROWS).reverse().map((o) => (
                    <tr key={o.date}><td>{formatDate(o.date)}</td><td>{o.value.toFixed(2)}</td><td>{o.quality}</td><td>{o.raw_value}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <h2>Revisiones</h2>
          {series.data.revisions.length === 0 ? (
            <p>Sin revisiones: la fuente no cambió valores ya publicados.</p>
          ) : (
            <ul>
              {series.data.revisions.map((r) => (
                <li key={`${r.date}-${r.detected_at}`}>
                  {formatDate(r.date)}: {r.previous_value} → {r.new_value} m (detectado {formatDateTime(r.detected_at)})
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {extremes.status !== 'missing' && <AnnualExtremesSection loaded={extremes} highlightYear={1983} />}
    </>
  );
}
