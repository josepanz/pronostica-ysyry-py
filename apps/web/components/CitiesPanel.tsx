import Link from 'next/link';
import type { CityRow } from '@/lib/cities';
import { formatDate, formatMeters } from '@/lib/series';
import { IconArrowDown, IconArrowFlat, IconArrowUp } from './Icons';
import { Freshness } from './StatusIcon';
import { Disclosure } from './Disclosure';

const NEAR = 2;

function CityItem({ r, highlightId }: { r: CityRow; highlightId: string }) {
  return (
    <li className={`city${r.id === highlightId ? ' city-highlight' : ''}`}>
      <div className="city-name">
        <Link href={`/estaciones/${r.id}/`} prefetch={false}>{r.name}</Link>
        {r.abroad && <span className="city-tag"> (Brasil)</span>}
      </div>
      <div className="city-level">
        {r.latest ? <><strong>{formatMeters(r.latest.value)}</strong><span className="muted"> · {formatDate(r.latest.date)}</span></> : <span className="muted">sin lectura</span>}
      </div>
      <div className="city-meta"><Change row={r} /> <Freshness status={r.freshness} /></div>
    </li>
  );
}

function Change({ row }: { row: CityRow }) {
  if (!row.change7d || !row.trend) return <span className="muted">sin lectura de hace 7 días</span>;
  const cm = Math.round(row.change7d.delta * 100);
  const word = row.trend === 'up' ? 'subió' : row.trend === 'down' ? 'bajó' : 'estable';
  return (
    <span className={`city-change trend-${row.trend}`}>
      {row.trend === 'up' ? <IconArrowUp /> : row.trend === 'down' ? <IconArrowDown /> : <IconArrowFlat />}
      <span>{cm > 0 ? '+' : cm < 0 ? '−' : ''}{Math.abs(cm)} cm en 7 días</span>
      <span className="sr-only"> ({word})</span>
    </span>
  );
}

export function CitiesPanel({ rows, highlightId }: { rows: CityRow[]; highlightId: string }) {
  if (rows.length === 0) return <div className="empty" role="status">Sin estaciones del río Paraguay publicadas todavía.</div>;
  const hi = Math.max(0, rows.findIndex((r) => r.id === highlightId));
  const from = Math.max(0, Math.min(hi - NEAR, rows.length - (2 * NEAR + 1)));
  const near = rows.slice(from, from + 2 * NEAR + 1);
  const rest = rows.filter((r) => !near.includes(r));
  return (
    <section aria-labelledby="ciudades-title" id="otras-ciudades" data-testid="ciudades">
      <h2 id="ciudades-title">El río en otras ciudades</h2>
      <p className="help">De aguas arriba (norte) a aguas abajo (sur). Datos de la DMH. <strong>No compares los números entre ciudades:</strong> cada puerto tiene su propio cero; mirá si <em>sube o baja</em>.</p>
      <ul className="cities">
        {near.map((r) => <CityItem key={r.id} r={r} highlightId={highlightId} />)}
      </ul>
      {rest.length > 0 && (
        <Disclosure title={`Ver las ${rows.length} ciudades`} memoryKey="ciudades-todas" testId="ciudades-todas">
          <p className="msg msg-warn" role="note">
            Cada puerto tiene su propia regla (escala) con su propio cero, a distinta altura sobre el mar: 8 m en un puerto no es lo mismo que 8 m en otro.
          </p>
          <ul className="cities">
            {rest.map((r) => <CityItem key={r.id} r={r} highlightId={highlightId} />)}
          </ul>
        </Disclosure>
      )}
    </section>
  );
}
