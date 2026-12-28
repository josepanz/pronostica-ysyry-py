'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  atajoRange,
  canPlay,
  clampRange,
  matchingQuick,
  pastQuickRanges,
  playbackPosition,
  quickRanges,
  setFrom,
  setTo,
  stepLabel,
  stepNote,
  type DateRange,
  type QuickRange,
} from '@/lib/citizen/range';
import { reducePlayback, type PlaybackAction, type PlaybackStatus } from '@/lib/citizen/playback';
import type { LevelHistory } from '@/lib/history/level';
import { useSar } from '@/lib/sar/useSar';
import { longDate, shortDate } from '@/lib/citizen/simple';
import { diffDays } from '@/lib/scenarios/trend';
import { SPEEDS, parseSpeed, setSpeed, useSpeed } from '@/lib/ux/speed';
import { Disclosure } from './Disclosure';

/**
 * ▶ recorre el rango elegido (máquina de estados en `lib/citizen/playback.ts`). Al terminar NO vuelve a «desde»: se queda en el
 * último cuadro («hasta») hasta que la persona cambie algo; «Pausa» conserva el cuadro actual. `setDate` mueve la fecha que se muestra.
 */
export function useRangePlayer(range: DateRange, date: string, setDate: (d: string) => void) {
  const { ms: intervalMs } = useSpeed();
  const [status, setStatus] = useState<PlaybackStatus>('idle');
  // El intervalo es estable: lee siempre lo último desde refs (el rango suele ser un objeto nuevo en cada render).
  const latest = useRef({ status, range, date, setDate });
  useEffect(() => {
    latest.current = { status, range, date, setDate };
  });
  const apply = useCallback((action: PlaybackAction) => {
    const cur = latest.current;
    const next = reducePlayback({ status: cur.status, date: cur.date }, action, cur.range);
    latest.current = { ...cur, status: next.status, date: next.date };
    setStatus(next.status);
    if (next.date !== cur.date) cur.setDate(next.date);
  }, []);
  useEffect(() => {
    if (status !== 'playing') return;
    const t = setInterval(() => apply({ type: 'tick' }), intervalMs);
    return () => clearInterval(t);
  }, [status, apply, intervalMs]);
  const playable = canPlay(range);
  const playing = status === 'playing';
  return {
    status,
    playing,
    playable,
    pos: playbackPosition(date, range),
    /** Corta ▶ sin tocar la fecha mostrada (el host cambia el rango o la fecha a continuación). */
    stop: () => setStatus('idle'),
    toggle: () => apply({ type: playing ? 'pause' : 'play' }),
  };
}

interface Props {
  idPrefix: string;
  today: string;
  /** Primera fecha elegible (S22: la más antigua con nivel medido o reconstruido); sin ella, hoy. */
  min?: string;
  /** Última fecha elegible (fin de la perspectiva publicada, o hoy + 14). */
  max: string;
  /** Serie histórica: habilita los atajos «Pico 1983…». */
  history?: LevelHistory | null;
  /** Fuente y marca de satélite del cuadro mostrado («medido (DMH)», «reconstruido · satélite»…). */
  frameTag?: string | null;
  /** Atajos del futuro (por defecto sí); /escenarios con fuentes solo pasadas los apaga. */
  showFuture?: boolean;
  range: DateRange;
  /** Fecha que se está mostrando (la de «hasta», o la que va recorriendo ▶). */
  date: string;
  player: ReturnType<typeof useRangePlayer>;
  /** El host aplica el rango (y pone la fecha mostrada en «hasta»). */
  onRange: (r: DateRange) => void;
}

/** Rango «desde / hasta» con calendario nativo, atajos (que marcan el botón que corresponde) y ▶ día por día. */
export function DateRangeControls({ idPrefix, today, min: minProp, max, history, frameTag, showFuture = true, range, date, player, onRange }: Props) {
  const min = minProp ?? today;
  const speed = useSpeed();
  const sar = useSar();
  const eventStart = sar.status === 'ready' ? sar.data.manifest.event_window_start : null;
  const future = useMemo(() => (showFuture ? quickRanges(today, max) : []), [today, max, showFuture]);
  const past = useMemo(() => (min < today ? pastQuickRanges({ today, min, history, eventStart }) : []), [today, min, history, eventStart]);
  const quicks = useMemo<QuickRange[]>(() => [...past, ...future], [past, future]);
  const pressed = matchingQuick(range, quicks);
  const apply = (r: DateRange) => {
    player.stop();
    onRange(clampRange(r, min, max));
  };
  const button = (q: QuickRange) => (
    <button key={q.id} type="button" className="btn btn-secondary" onClick={() => apply(atajoRange(q))} aria-pressed={pressed?.id === q.id} title={q.rule}>
      {q.label}
      {q.id.startsWith('fin-') ? ' (perspectiva)' : ''}
    </button>
  );
  const span = diffDays(range.from, range.to);
  const midway = date > range.from && date < range.to;
  return (
    <div className="date-range" data-testid="rango-fechas" data-playback={player.status}>
      <div className="date-row" role="group" aria-label="Rango de fechas">
        <label htmlFor={`${idPrefix}-desde`}>Desde</label>
        <input id={`${idPrefix}-desde`} type="date" min={min} max={max} value={range.from} onChange={(e) => e.target.value && apply(setFrom(range, e.target.value, min, max))} />
        <label htmlFor={`${idPrefix}-hasta`}>Hasta</label>
        <input id={`${idPrefix}-hasta`} type="date" min={min} max={max} value={range.to} onChange={(e) => e.target.value && apply(setTo(range, e.target.value, min, max))} />
      </div>
      <p className="date-long" data-testid="fecha-mostrada">
        Mostrando: {longDate(date)}
        {date === today ? ' (hoy)' : ''}
        {player.playing || date !== range.to ? ` · paso ${player.pos.index} de ${player.pos.total}` : ''}
        {frameTag ? <span data-testid="fuente-cuadro"> · {frameTag}</span> : null}
      </p>
      {future.length > 0 && (
        <div className="actions" role="group" aria-label="Atajos de fecha (desde hoy hasta…)">
          {future.map(button)}
        </div>
      )}
      {past.length > 0 && (
        <Disclosure title="Fechas del pasado (crecidas históricas)" memoryKey={`${idPrefix}-pasado`}>
          <div className="actions" role="group" aria-label="Atajos hacia el pasado (hasta hoy)" data-testid="atajos-pasado">
            {past.map(button)}
          </div>
        </Disclosure>
      )}
      <div className="timeline">
        <button type="button" className="btn btn-accent play" data-tour="reproducir" onClick={player.toggle} aria-pressed={player.playing} disabled={!player.playable && !player.playing} aria-describedby={`${idPrefix}-play-help`}>
          {player.playing ? '⏸ Pausa' : midway ? '▶ Seguir' : '▶ Ver día por día'}
        </button>
        <p id={`${idPrefix}-play-help`} className="help" style={{ margin: 0 }}>
          {player.playable
            ? `Recorre de ${shortDate(range.from)} a ${shortDate(range.to)}, ${stepLabel(span)}. ${stepNote(span)}`
            : 'Elegí un «hasta» posterior a «desde» (por ejemplo «En 1 semana» o «Hace 1 semana») para ver cómo cambia día por día.'}
        </p>
      </div>
      <div className="play-speed">
        <label htmlFor={`${idPrefix}-velocidad`}>Velocidad día por día</label>
        <select id={`${idPrefix}-velocidad`} data-testid="velocidad" value={speed.id} onChange={(e) => setSpeed(parseSpeed(e.target.value))}>
          {SPEEDS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
