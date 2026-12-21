import { describe, expect, it } from 'vitest';
import { reducePlayback, type PlaybackAction, type PlaybackState } from '../lib/citizen/playback';
import { playbackDates } from '../lib/citizen/range';

const range = { from: '2026-12-21', to: '2026-12-25' };
const run = (s: PlaybackState, ...as: PlaybackAction[]) => as.reduce((st, a) => reducePlayback(st, a, range), s);
const idle: PlaybackState = { status: 'idle', date: range.to };

describe('máquina de estados de ▶', () => {
  it('play desde «hasta» empieza en «desde»', () => {
    expect(run(idle, { type: 'play' })).toEqual({ status: 'playing', date: '2026-12-21' });
  });
  it('recorre todos los cuadros y TERMINA en el último, sin volver a «desde»', () => {
    let s = run(idle, { type: 'play' });
    const seen = [s.date];
    for (let i = 0; i < 10 && s.status === 'playing'; i++) {
      s = reducePlayback(s, { type: 'tick' }, range);
      seen.push(s.date);
    }
    expect(s).toEqual({ status: 'finished', date: range.to });
    expect(seen.filter((d, i) => seen.indexOf(d) === i)).toEqual(playbackDates(range));
  });
  it('en finished los tick siguientes no mueven nada (el mapa queda en el último cuadro)', () => {
    const fin: PlaybackState = { status: 'finished', date: range.to };
    expect(run(fin, { type: 'tick' }, { type: 'tick' })).toEqual(fin);
  });
  it('pausa conserva el cuadro y play sigue desde ahí', () => {
    let s = run(idle, { type: 'play' }, { type: 'tick' }, { type: 'tick' });
    expect(s).toEqual({ status: 'playing', date: '2026-12-23' });
    s = run(s, { type: 'pause' });
    expect(s).toEqual({ status: 'paused', date: '2026-12-23' });
    expect(run(s, { type: 'tick' })).toEqual(s);
    expect(run(s, { type: 'play' })).toEqual({ status: 'playing', date: '2026-12-23' });
  });
  it('después de terminar, play empieza de nuevo (pedido explícito)', () => {
    expect(run({ status: 'finished', date: range.to }, { type: 'play' })).toEqual({ status: 'playing', date: range.from });
  });
  it('cambiar el rango o elegir una fecha detiene y muestra «hasta» / la fecha elegida', () => {
    const playing: PlaybackState = { status: 'playing', date: '2026-12-22' };
    expect(reducePlayback(playing, { type: 'range', range: { from: '2026-12-01', to: '2026-12-10' } }, range)).toEqual({ status: 'idle', date: '2026-12-10' });
    expect(reducePlayback(playing, { type: 'pick', date: '2026-12-24' }, range)).toEqual({ status: 'idle', date: '2026-12-24' });
  });
  it('rango de un solo día: no hay nada que animar', () => {
    const one = { from: '2026-12-21', to: '2026-12-21' };
    expect(reducePlayback({ status: 'idle', date: one.to }, { type: 'play' }, one)).toEqual({ status: 'idle', date: one.to });
  });
  it('rangos largos (de a 7 días / mensual) también terminan en «hasta»', () => {
    for (const r of [{ from: '2026-01-01', to: '2026-06-15' }, { from: '2010-01-01', to: '2026-12-21' }]) {
      let s: PlaybackState = reducePlayback({ status: 'idle', date: r.to }, { type: 'play' }, r);
      for (let i = 0; i < 2000 && s.status === 'playing'; i++) s = reducePlayback(s, { type: 'tick' }, r);
      expect(s).toEqual({ status: 'finished', date: r.to });
    }
  });
});
