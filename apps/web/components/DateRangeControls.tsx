'use client';
import { useEffect, useMemo, useState } from 'react';
import {
  atajoRange,
  canPlay,
  clampRange,
  matchingQuick,
  nextPlaybackDate,
  playbackPosition,
  quickRanges,
  setFrom,
  setTo,
  type DateRange,
} from '@/lib/citizen/range';
import { longDate, shortDate } from '@/lib/citizen/simple';
import { diffDays } from '@/lib/scenarios/trend';

/** ▶ recorre el rango elegido: pausa/seguir, y al terminar vuelve a «desde». `setDate` mueve la fecha que se muestra. */
export function useRangePlayer(range: DateRange, date: string, setDate: (d: string) => void, intervalMs = 900) {
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => {
      const next = nextPlaybackDate(date, range);
      if (!next) setPlaying(false);
      else setDate(next);
    }, intervalMs);
    return () => clearInterval(t);
  }, [playing, date, range, setDate, intervalMs]);
  const playable = canPlay(range);
  return {
    playing,
    playable,
    pos: playbackPosition(date, range),
    stop: () => setPlaying(false),
    toggle: () => {
      if (playing) return setPlaying(false);
      if (!playable) return;
      if (date >= range.to || date < range.from) setDate(range.from);
      setPlaying(true);
    },
  };
}

interface Props {
  idPrefix: string;
  today: string;
  /** Última fecha elegible (fin de la perspectiva publicada, o hoy + 14). */
  max: string;
  range: DateRange;
  /** Fecha que se está mostrando (la de «hasta», o la que va recorriendo ▶). */
  date: string;
  player: ReturnType<typeof useRangePlayer>;
  /** El host aplica el rango (y pone la fecha mostrada en «hasta»). */
  onRange: (r: DateRange) => void;
}

/** Rango «desde / hasta» con calendario nativo, atajos (que marcan el botón que corresponde) y ▶ día por día. */
export function DateRangeControls({ idPrefix, today, max, range, date, player, onRange }: Props) {
  const quicks = useMemo(() => quickRanges(today, max), [today, max]);
  const pressed = matchingQuick(range, today, quicks);
  const apply = (r: DateRange) => {
    player.stop();
    onRange(clampRange(r, today, max));
  };
  const span = diffDays(range.from, range.to);
  const midway = date > range.from && date < range.to;
  return (
    <div className="date-range" data-testid="rango-fechas">
      <div className="date-row" role="group" aria-label="Rango de fechas">
        <label htmlFor={`${idPrefix}-desde`}>Desde</label>
        <input id={`${idPrefix}-desde`} type="date" min={today} max={max} value={range.from} onChange={(e) => e.target.value && apply(setFrom(range, e.target.value, today, max))} />
        <label htmlFor={`${idPrefix}-hasta`}>Hasta</label>
        <input id={`${idPrefix}-hasta`} type="date" min={range.from} max={max} value={range.to} onChange={(e) => e.target.value && apply(setTo(range, e.target.value, today, max))} />
      </div>
      <p className="date-long" data-testid="fecha-mostrada">
        Mostrando: {longDate(date)}
        {date === today ? ' (hoy)' : ''}
        {player.playing || date !== range.to ? ` · paso ${player.pos.index} de ${player.pos.total}` : ''}
      </p>
      <div className="actions" role="group" aria-label="Atajos de fecha (desde hoy hasta…)">
        {quicks.map((q) => (
          <button key={q.id} type="button" className="btn btn-secondary" onClick={() => apply(atajoRange(q, today))} aria-pressed={pressed?.id === q.id}>
            {q.label}
            {q.id.startsWith('fin-') ? ' (perspectiva)' : ''}
          </button>
        ))}
      </div>
      <div className="timeline">
        <button type="button" className="btn btn-accent play" onClick={player.toggle} aria-pressed={player.playing} disabled={!player.playable && !player.playing} aria-describedby={`${idPrefix}-play-help`}>
          {player.playing ? '⏸ Pausa' : midway ? '▶ Seguir' : '▶ Ver día por día'}
        </button>
        <p id={`${idPrefix}-play-help`} className="help" style={{ margin: 0 }}>
          {player.playable
            ? `Recorre de ${shortDate(range.from)} a ${shortDate(range.to)}, ${span <= 21 ? 'de a un día' : 'de a una semana'}.`
            : 'Elegí un «hasta» posterior a «desde» (por ejemplo «En 1 semana») para ver cómo cambia día por día.'}
        </p>
      </div>
    </div>
  );
}
