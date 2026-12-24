import type { DateRange } from '@/lib/citizen/range';
import { longDate } from '@/lib/citizen/simple';
import { fullDate } from '@/lib/history/level';
import { diffDays } from '@/lib/scenarios/trend';

const withYear = (d: string) => `${longDate(d)} de ${d.slice(0, 4)}`;

/**
 * Cabecera siempre visible sobre el mapa (S22): de qué fecha a qué fecha va la simulación, qué fecha se está mostrando,
 * el nivel del río y de dónde sale, más una barra de avance con los extremos del rango. Se actualiza en cada cuadro de ▶.
 */
export function SimulationHeader({ range, date, levelText, tag, lowConfidence = null }: { range: DateRange; date: string; levelText: string | null; tag: string | null; lowConfidence?: string | null }) {
  const span = diffDays(range.from, range.to);
  const pct = span <= 0 ? 100 : Math.max(0, Math.min(100, Math.round((diffDays(range.from, date) / span) * 100)));
  return (
    <div className="sim-header" data-testid="cabecera-simulacion">
      <p>
        <strong>{span <= 0 ? `Simulación del ${fullDate(range.from)}` : `Simulación del ${fullDate(range.from)} al ${fullDate(range.to)}`}</strong>
        {' · '}mostrando: <strong data-testid="cabecera-fecha">{withYear(date)}</strong>
        {levelText ? ` — ${levelText}` : ' — sin nivel para esa fecha'}
        {tag ? ` (${tag})` : ''}
      </p>
      {lowConfidence && <p className="msg msg-warn" role="note" data-testid="cabecera-menos-confiable">{lowConfidence}</p>}
      {span > 0 && (
        <>
          <div className="sim-progress" role="progressbar" aria-label="Posición dentro del rango de la simulación" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <i style={{ width: `${pct}%` }} />
          </div>
          <div className="sim-ends" aria-hidden="true">
            <span>{fullDate(range.from)}</span>
            <span>{fullDate(range.to)}</span>
          </div>
        </>
      )}
    </div>
  );
}
