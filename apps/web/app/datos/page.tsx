import type { Metadata } from 'next';
import { DataProblem } from '@/components/Notices';
import { dataUrl } from '@/lib/config';
import { serverData } from '@/lib/data/server';
import { RUN_STATUS_LABEL, SOURCE_STATUS_LABEL, formatDateTime } from '@/lib/labels';
import { safeHref } from '@/lib/series';

export const metadata: Metadata = { title: 'Datos' };

export default async function Datos() {
  const [sources, runs, stations, dem] = await Promise.all([
    serverData.sources(),
    serverData.runs(),
    serverData.stations(),
    serverData.demManifest(),
  ]);
  return (
    <>
      <h1>Datos</h1>
      <h2>Fuentes</h2>
      <DataProblem loaded={sources} what="fuentes" />
      {sources.status === 'ok' &&
        sources.data.sources.map((s) => (
          <article className="card" key={s.id} style={{ marginBottom: '1rem' }}>
            <h3>{s.name}</h3>
            <dl className="facts">
              <dt>Organización</dt><dd>{s.organization}</dd>
              <dt>Estado</dt><dd>{SOURCE_STATUS_LABEL[s.status]}</dd>
              {s.kind && (<><dt>Tipo de dato</dt><dd>{s.kind}</dd></>)}
              {s.frequency && (<><dt>Frecuencia</dt><dd>{s.frequency}</dd></>)}
              {s.requires_account !== undefined && (<><dt>¿Pide cuenta?</dt><dd>{s.requires_account ? 'Sí, gratuita' : 'No'}</dd></>)}
              <dt>Licencia</dt><dd>{s.license}</dd>
              <dt>Atribución</dt><dd>{s.attribution}</dd>
              <dt>Sitio</dt><dd>{safeHref(s.url) ? <a href={s.url}>{s.url}</a> : s.url}</dd>
              {s.terms_url && safeHref(s.terms_url) && (<><dt>Términos</dt><dd><a href={s.terms_url}>{s.terms_url}</a></dd></>)}
              <dt>Verificada</dt><dd>{formatDateTime(s.last_verified_at)}</dd>
            </dl>
            {s.limitations.length > 0 && (
              <>
                <h4>Limitaciones</h4>
                <ul>{s.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
              </>
            )}
          </article>
        ))}

      <h2>Últimas corridas de ingesta</h2>
      <DataProblem loaded={runs} what="corridas de ingesta" />
      {runs.status === 'ok' && runs.data.runs.length === 0 && <div className="empty">Sin corridas registradas.</div>}
      {runs.status === 'ok' && runs.data.runs.length > 0 && (
        <div className="table-wide">
          <table>
            <caption>Corridas más recientes primero (se muestran hasta 20)</caption>
            <thead>
              <tr><th>Inicio</th><th>Fuente</th><th>Dataset</th><th>Estado</th><th>Leídos</th><th>Escritos</th><th>Rechazados</th><th>Error</th></tr>
            </thead>
            <tbody>
              {runs.data.runs.slice(0, 20).map((r) => (
                <tr key={r.id}>
                  <td>{formatDateTime(r.started_at)}</td><td>{r.source_id}</td><td>{r.dataset}</td>
                  <td>{RUN_STATUS_LABEL[r.status]}</td><td>{r.records_read}</td><td>{r.records_written}</td>
                  <td>{r.records_rejected}</td><td>{r.error_message ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2>Descargas</h2>
      <ul>
        {sources.status === 'ok' && <li><a href={dataUrl('sources.json')}>sources.json</a></li>}
        {stations.status === 'ok' && <li><a href={dataUrl('stations.json')}>stations.json</a></li>}
        {runs.status === 'ok' && <li><a href={dataUrl('ingestion/runs.json')}>ingestion/runs.json</a></li>}
        {dem.status === 'ok' && <li><a href={dataUrl('dem/manifest.json')}>dem/manifest.json</a> ({dem.data.attribution})</li>}
        {stations.status === 'ok' &&
          stations.data.stations.map((s) => (
            <li key={s.id}>
              Serie {s.name}: <a href={dataUrl(`series/${s.id}.csv`)}>CSV</a> · <a href={dataUrl(`series/${s.id}.json`)}>JSON</a>
            </li>
          ))}
      </ul>
      {sources.status !== 'ok' && stations.status !== 'ok' && <p className="muted">Aún no hay archivos para descargar.</p>}
    </>
  );
}
