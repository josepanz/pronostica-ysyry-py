import type { Metadata } from 'next';
import Link from 'next/link';
import { AnnualExtremesSection } from '@/components/AnnualExtremesSection';
import { EventReplaySection } from '@/components/EventReplaySection';
import { DataProblem, Disclaimer } from '@/components/Notices';
import { serverData } from '@/lib/data/server';
import { EVIDENCE_KIND_LABEL, VERIFICATION_LABEL } from '@/lib/labels';
import { formatDate, formatMeters, safeHref } from '@/lib/series';

export const metadata: Metadata = { title: 'Evento 1983' };

export default async function Evento1983() {
  const loaded = await serverData.event('1983');
  const extremes = loaded.status === 'ok' ? await serverData.annualExtremes(loaded.data.reference_station_id) : null;
  const recon = loaded.status === 'ok' ? await serverData.reconstructed(loaded.data.reference_station_id) : null;
  return (
    <>
      <h1>Evento 1983</h1>
      <Disclaimer />
      <DataProblem loaded={loaded} what="datos del evento 1983" />
      {loaded.status === 'ok' && (() => {
        const e = loaded.data;
        return (
          <>
            <p className="lead">{e.name}</p>
            <p>
              Estación de referencia: <Link href={`/estaciones/${e.reference_station_id}/`}>{e.reference_station_id}</Link>
              {e.period.start || e.period.end ? ` · Período: ${e.period.start ?? '?'} a ${e.period.end ?? '?'}` : ''}
            </p>
            <h2>Pico</h2>
            {e.peak ? (
              <div className="card card-feature">
                <p className="big">{formatMeters(e.peak.value)}</p>
                <p>Fecha: {e.peak.date ? formatDate(e.peak.date) : 'sin fecha documentada'}</p>
                <p>Estado de verificación: <strong>{VERIFICATION_LABEL[e.peak.verification]}</strong></p>
                <p>{e.peak.note}</p>
                {safeHref(e.peak.source_url) && <p><a href={e.peak.source_url}>Fuente del valor</a></p>}
              </div>
            ) : (
              <div className="empty">No hay pico registrado.</div>
            )}
            <h2>Serie diaria</h2>
            {e.series_available ? (
              <p>Disponible en la <Link href={`/estaciones/${e.reference_station_id}/`}>página de la estación</Link>.</p>
            ) : (
              <div className="empty">No hay serie diaria <strong>medida</strong> de 1983: la DMH no la publica. Más abajo, una reconstrucción diaria (no medida).</div>
            )}
            {recon && <EventReplaySection loaded={recon} year={1983} peak={e.peak} />}
            {extremes && <AnnualExtremesSection loaded={extremes} highlightYear={1983} />}
            <h2>Evidencia</h2>
            {e.evidence.length === 0 ? (
              <div className="empty">Sin evidencia registrada.</div>
            ) : (
              <ul>
                {e.evidence.map((ev) => (
                  <li key={ev.url}>
                    {safeHref(ev.url) ? <a href={ev.url}>{ev.title}</a> : ev.title} — {EVIDENCE_KIND_LABEL[ev.kind]}, consultada el {formatDate(ev.accessed_on)}
                  </li>
                ))}
              </ul>
            )}
            <h2>Limitaciones</h2>
            <ul>{e.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
            <p className="muted">No se dibuja ningún perímetro de inundación: no hay evidencia georreferenciada verificada.</p>
          </>
        );
      })()}
    </>
  );
}
