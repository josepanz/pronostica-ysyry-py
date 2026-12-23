import type { Affected, AffectedRecord } from './contracts';

const QUALIFIER_PREFIX: Record<AffectedRecord['qualifier'], string> = { exact: '', approx: 'unas ', at_least: 'más de ' };

export function formatCount(n: number): string {
  return n.toLocaleString('es-PY').replace(/,/g, '.');
}

/** «más de 1.000», «unas 41.000» o «4.356»: el calificativo de la fuente nunca se pierde. */
export function formatRecord(r: Pick<AffectedRecord, 'value' | 'qualifier'>): string {
  return `${QUALIFIER_PREFIX[r.qualifier]}${formatCount(r.value)}`;
}

/** Registros de una métrica, del más viejo al más nuevo (a igual fecha, el más reciente publicado al final). */
export function seriesOf(a: Affected, metric: string): AffectedRecord[] {
  return a.records
    .filter((r) => r.metric === metric)
    .sort((x, y) => x.as_of.localeCompare(y.as_of) || x.published_date.localeCompare(y.published_date) || (x.qualifier === 'exact' ? 1 : 0) - (y.qualifier === 'exact' ? 1 : 0));
}

/** Última cifra de una métrica; si el mismo día hay una exacta y una aproximada, gana la exacta. */
export function latestOf(a: Affected, metric: string): AffectedRecord | null {
  const s = seriesOf(a, metric);
  const last = s[s.length - 1];
  if (!last) return null;
  const sameDay = s.filter((r) => r.as_of === last.as_of);
  return sameDay.find((r) => r.qualifier === 'exact') ?? last;
}

/** Línea de tiempo sin duplicados por fecha (si hay una exacta y una aproximada el mismo día, queda la exacta). */
export function timelineOf(a: Affected, metric: string): AffectedRecord[] {
  const byDate = new Map<string, AffectedRecord>();
  for (const r of seriesOf(a, metric)) {
    const cur = byDate.get(r.as_of);
    if (!cur || (cur.qualifier !== 'exact' && r.qualifier === 'exact') || cur.qualifier === r.qualifier) byDate.set(r.as_of, r);
  }
  return [...byDate.values()];
}
