import type { Affected, AffectedRecord } from '@/lib/contracts';
import type { Loaded } from '@/lib/data/load';
import { formatRecord, latestOf, timelineOf } from '@/lib/affected';
import { formatDate, safeHref } from '@/lib/series';
import { DataProblem } from './Notices';
import { Disclosure } from './Disclosure';

const SHORT = (d: string) => {
  const [, m, day] = d.split('-');
  const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  return `${Number(day)} ${months[Number(m) - 1] ?? m}`;
};

function Source({ r }: { r: AffectedRecord }) {
  const href = safeHref(r.url);
  return href ? <a href={href} rel="noopener noreferrer" target="_blank">{r.outlet}</a> : <>{r.outlet}</>;
}

function BigCard({ a, metric, tid }: { a: Affected; metric: string; tid: string }) {
  const m = a.metrics.find((x) => x.id === metric);
  const last = latestOf(a, metric);
  if (!m || !last) return null;
  const line = timelineOf(a, metric);
  return (
    <article className="card card-feature affected-card" data-testid={tid}>
      <h3>{m.label}</h3>
      <p className="big">{formatRecord(last)} <span className="affected-unit">{m.unit}</span></p>
      <p>
        {last.as_of_inferred ? 'Alrededor del' : 'Al'} <strong>{formatDate(last.as_of)}</strong> · informó: {m.reported_by}. Fuente: <Source r={last} /> (publicado el {formatDate(last.published_date)}).
      </p>
      {line.length > 1 && (
        <Disclosure title="Ver cómo fue cambiando" memoryKey={`afectados-${metric}`}>
          <ol className="affected-line" aria-label={`Evolución: ${m.label}`}>
            {line.map((r) => (
              <li key={`${r.as_of}-${r.value}`}><span className="muted">{SHORT(r.as_of)}</span> <strong>{formatRecord(r)}</strong></li>
            ))}
          </ol>
        </Disclosure>
      )}
    </article>
  );
}

export function AffectedPanel({ affected }: { affected: Loaded<Affected> }) {
  if (affected.status !== 'ok') {
    return (
      <section aria-labelledby="afectados-title" id="familias-afectadas">
        <h2 id="afectados-title">Familias evacuadas y afectadas</h2>
        <DataProblem loaded={affected} what="cifras de familias afectadas" />
      </section>
    );
  }
  const a = affected.data;
  const extra = ['affected_country_people', 'affected_capital_families', 'sheltered_country_families'];
  return (
    <section aria-labelledby="afectados-title" id="familias-afectadas">
      <h2 id="afectados-title">Familias evacuadas y afectadas</h2>
      <p className="help">Cifras de balances oficiales citadas por la prensa o por un organismo, con su fecha y su fuente. No son un conteo propio y no se estiman ni se proyectan.</p>
      <div className="grid">
        <BigCard a={a} metric="evacuated_asuncion_families" tid="familias-asuncion" />
        <BigCard a={a} metric="affected_country_families" tid="familias-pais" />
      </div>
      <Disclosure title="Otras cifras y definiciones" memoryKey="afectados-otras" testId="afectados-otras">
      <ul className="affected-extra">
        {extra.map((id) => {
          const m = a.metrics.find((x) => x.id === id);
          const r = latestOf(a, id);
          if (!m || !r) return null;
          return (
            <li key={id}>
              <strong>{m.label}:</strong> {formatRecord(r)} {m.unit} ({r.as_of_inferred ? 'alrededor del ' : 'al '}{formatDate(r.as_of)}; {m.reported_by}; <Source r={r} />)
            </li>
          );
        })}
      </ul>
      <div className="msg msg-warn" role="note">
        <strong>Ojo con las definiciones.</strong> «Evacuadas/desplazadas» son familias que salieron de su casa; «afectadas» incluye también familias rodeadas de agua que siguen en su casa. La Municipalidad y el Gobierno miden distinto y en días distintos: no se suman ni se restan entre sí.
      </div>
      </Disclosure>
      <Disclosure title={`Ver cada cifra con su cita y su enlace (${a.records.length})`} memoryKey="afectados-citas">
        <ul className="quotes">
          {[...a.records].sort((x, y) => y.as_of.localeCompare(x.as_of) || x.metric.localeCompare(y.metric)).map((r) => {
            const m = a.metrics.find((x) => x.id === r.metric);
            return (
              <li key={`${r.metric}-${r.as_of}-${r.url}-${r.value}`}>
                <strong>{m?.label ?? r.metric}: {formatRecord(r)}</strong> — {r.as_of_inferred ? 'alrededor del ' : 'al '}{formatDate(r.as_of)}.<br />
                <q>{r.quote}</q> — <Source r={r} />, {formatDate(r.published_date)}.{' '}
                <span className="muted">{r.quote_verified === true ? 'Cita comprobada en la página.' : r.quote_verified === false ? 'La cita no se encontró textual al revisar la página.' : 'Cita sin comprobar automáticamente.'}</span>
                {r.notes ? <><br /><span className="muted">{r.notes}</span></> : null}
              </li>
            );
          })}
        </ul>
        <ul>{a.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
        <p className="muted">Recopilado el {formatDate(a.compiled_on)}{a.verified_on ? `; citas revisadas el ${formatDate(a.verified_on)}` : ''}.</p>
      </Disclosure>
    </section>
  );
}
