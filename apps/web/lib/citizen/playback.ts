/**
 * Máquina de estados de ▶ «ver día por día» (S19). Función pura: la usan `/me-llega-el-agua` y `/escenarios` (hook `useRangePlayer`).
 *
 * Regla de producto: al terminar, la simulación se queda en el ÚLTIMO cuadro (la fecha «hasta»): el mapa, la cabecera, la
 * respuesta y los marcadores siguen mostrando ese estado hasta que la persona cambie algo. «Pausa» también conserva el cuadro actual.
 * Nada de lo que hace esta máquina vuelve la fecha a «desde» salvo un nuevo ▶ (pedido explícito de empezar de nuevo).
 *
 *   idle ──play──▶ playing ──tick…──▶ finished (fecha = «hasta»)
 *                    │  ▲                │
 *                  pause play(sigue)      └─play─▶ playing (desde «desde»)
 *                    ▼  │
 *                   paused (conserva el cuadro)
 * `range` (cambio de rango) y `pick` (elegir una fecha) devuelven a `idle` mostrando «hasta» / la fecha elegida.
 */
import { canPlay, nextPlaybackDate, type DateRange } from './range';

export type PlaybackStatus = 'idle' | 'playing' | 'paused' | 'finished';
export interface PlaybackState {
  status: PlaybackStatus;
  /** Fecha del cuadro que se muestra. */
  date: string;
}
export type PlaybackAction = { type: 'play' } | { type: 'tick' } | { type: 'pause' } | { type: 'range'; range: DateRange } | { type: 'pick'; date: string };

export function reducePlayback(s: PlaybackState, a: PlaybackAction, range: DateRange): PlaybackState {
  switch (a.type) {
    case 'play': {
      if (!canPlay(range)) return s;
      // Sigue desde donde estaba (pausa, o enlace con `fecha` a mitad de camino); desde el final o fuera del rango, empieza de nuevo.
      const midway = s.date >= range.from && s.date < range.to;
      return midway ? { status: 'playing', date: s.date } : { status: 'playing', date: range.from };
    }
    case 'tick': {
      if (s.status !== 'playing') return s;
      const next = nextPlaybackDate(s.date, range);
      // Fin: se queda en el último cuadro («hasta»); nunca se vuelve a «desde» ni se borra la fecha mostrada.
      return next ? { status: 'playing', date: next } : { status: 'finished', date: s.date < range.to ? range.to : s.date };
    }
    case 'pause':
      return s.status === 'playing' ? { status: 'paused', date: s.date } : s;
    case 'range':
      return { status: 'idle', date: a.range.to };
    case 'pick':
      return { status: 'idle', date: a.date };
  }
}
