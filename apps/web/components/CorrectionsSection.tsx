import type { CorrectionsFile } from '@/lib/contracts';
import { safeHref, formatDate } from '@/lib/series';

const fmt = (v: number): string => v.toFixed(2).replace('.', ',');

/** «Correcciones aplicadas»: cada corrección manual con su motivo, evidencia y quién la decidió. */
export function CorrectionsSection({ corrections }: { corrections: CorrectionsFile }) {
  return (
    <section aria-labelledby="correcciones-title">
      <h2 id="correcciones-title">Correcciones aplicadas</h2>
      <p className="muted">
        Valores que el proyecto corrigió respecto de la fuente, con su motivo y evidencia. En la serie figuran con
        calidad «estimated» y el texto original de la fuente en «Texto original».
      </p>
      {corrections.corrections.map((c) => (
        <article className="card" key={`${c.date}-${c.source_dataset}`} style={{ marginBottom: '1rem' }}>
          <h3>
            {formatDate(c.date)}: «{c.original_raw}» → {fmt(c.corrected_value)} m
          </h3>
          <dl className="facts">
            <dt>Fuente</dt>
            <dd>{c.source_dataset}</dd>
            <dt>Motivo</dt>
            <dd>{c.reason}</dd>
            <dt>Decidido por</dt>
            <dd>
              {c.decided_by}, el {formatDate(c.decided_on)}
            </dd>
          </dl>
          <h4>Evidencia</h4>
          <ul>
            {c.evidence.map((e) => {
              const href = safeHref(e.url);
              return <li key={e.url}>{href ? <a href={href}>{e.title}</a> : e.title}</li>;
            })}
          </ul>
        </article>
      ))}
      {corrections.notes.length > 0 && (
        <ul className="muted">
          {corrections.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
