import { describe, expect, it } from 'vitest';
import {
  atajoRange,
  canPlay,
  clampRange,
  endOfMonths,
  matchingQuick,
  nextPlaybackDate,
  playbackDates,
  playbackPosition,
  quickRanges,
  setFrom,
  setTo,
} from '@/lib/citizen/range';

const TODAY = '2026-12-20';
const MAX = '2027-03-31';

describe('atajos de fecha', () => {
  it('Hoy / 3 días / 1 semana / 2 semanas y los fines de enero, febrero y marzo que entran en el rango', () => {
    const q = quickRanges(TODAY, MAX);
    expect(q.map((x) => [x.label, x.to])).toEqual([
      ['Hoy', '2026-12-20'],
      ['En 3 días', '2026-12-23'],
      ['En 1 semana', '2026-12-27'],
      ['En 2 semanas', '2027-01-03'],
      ['Fin de enero', '2027-01-31'],
      ['Fin de febrero', '2027-02-28'],
      ['Fin de marzo', '2027-03-31'],
    ]);
  });
  it('solo los que caen dentro del rango publicado', () => {
    expect(quickRanges(TODAY, '2027-02-10').map((x) => x.id)).toEqual(['hoy', '3d', '1s', '2s', 'fin-1']);
    expect(quickRanges(TODAY, '2027-01-03').map((x) => x.id)).toEqual(['hoy', '3d', '1s', '2s']);
    expect(quickRanges(TODAY, '2026-12-30').map((x) => x.id)).toEqual(['hoy', '3d', '1s']);
  });
  it('fin de mes pasa al año siguiente cuando ya pasó', () => {
    expect(endOfMonths('2027-02-15').map((e) => e.date)).toEqual(['2028-01-31', '2027-02-28', '2027-03-31']);
    expect(endOfMonths('2028-02-15')[1]?.date).toBe('2028-02-29');
    expect(endOfMonths('2028-03-01')[1]?.date).toBe('2029-02-28');
    expect(endOfMonths('2027-12-01')[1]?.date).toBe('2028-02-29');
  });
  it('el botón se marca solo si desde = hoy y hasta coincide; elegir en el calendario lo marca o lo desmarca', () => {
    const q = quickRanges(TODAY, MAX);
    expect(matchingQuick({ from: TODAY, to: '2026-12-27' }, TODAY, q)?.id).toBe('1s');
    expect(matchingQuick({ from: TODAY, to: '2027-02-28' }, TODAY, q)?.id).toBe('fin-2');
    expect(matchingQuick({ from: TODAY, to: '2026-12-28' }, TODAY, q)).toBeNull();
    expect(matchingQuick({ from: '2026-12-21', to: '2026-12-27' }, TODAY, q)).toBeNull();
    const first = q[2];
    if (!first) throw new Error('x');
    expect(atajoRange(first, TODAY)).toEqual({ from: TODAY, to: '2026-12-27' });
  });
});

describe('rango desde/hasta', () => {
  it('desde posterior a hasta arrastra a hasta; hasta anterior a desde arrastra a desde', () => {
    expect(setFrom({ from: TODAY, to: '2026-12-25' }, '2026-12-28', TODAY, MAX)).toEqual({ from: '2026-12-28', to: '2026-12-28' });
    expect(setTo({ from: '2026-12-25', to: '2026-12-30' }, '2026-12-22', TODAY, MAX)).toEqual({ from: '2026-12-22', to: '2026-12-22' });
  });
  it('queda acotado entre hoy y el fin de lo publicado', () => {
    expect(clampRange({ from: '2026-01-01', to: '2030-01-01' }, TODAY, MAX)).toEqual({ from: TODAY, to: MAX });
    expect(setTo({ from: TODAY, to: TODAY }, '2031-01-01', TODAY, MAX).to).toBe(MAX);
  });
});

describe('▶ recorre el rango elegido', () => {
  it('rangos de hasta 21 días: de a un día, de desde a hasta', () => {
    const d = playbackDates({ from: '2026-12-22', to: '2026-12-26' });
    expect(d).toEqual(['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26']);
    expect(playbackDates({ from: TODAY, to: '2027-01-10' })).toHaveLength(22); // 21 días + 1
  });
  it('rangos más largos: de a una semana y siempre termina en «hasta»', () => {
    const d = playbackDates({ from: TODAY, to: '2027-02-28' });
    expect(d[0]).toBe(TODAY);
    expect(d[1]).toBe('2026-12-27');
    expect(d[d.length - 1]).toBe('2027-02-28');
    expect(d.every((x, i) => i === 0 || x > (d[i - 1] as string))).toBe(true);
    expect(d.every((x) => x >= TODAY && x <= '2027-02-28')).toBe(true);
  });
  it('nunca sale del rango, sin importar cuál sea', () => {
    for (const r of [{ from: '2026-12-21', to: '2026-12-23' }, { from: '2026-12-25', to: '2027-03-31' }, { from: TODAY, to: TODAY }]) {
      const ds = playbackDates(r);
      expect(ds[0]).toBe(r.from);
      expect(ds[ds.length - 1]).toBe(r.to);
    }
  });
  it('siguiente fecha y fin de la animación', () => {
    const r = { from: '2026-12-22', to: '2026-12-24' };
    expect(nextPlaybackDate('2026-12-22', r)).toBe('2026-12-23');
    expect(nextPlaybackDate('2026-12-23', r)).toBe('2026-12-24');
    expect(nextPlaybackDate('2026-12-24', r)).toBeNull();
  });
  it('un rango de un solo día no se puede animar', () => {
    expect(canPlay({ from: TODAY, to: TODAY })).toBe(false);
    expect(canPlay({ from: TODAY, to: '2026-12-21' })).toBe(true);
  });
  it('posición «paso N de M»', () => {
    expect(playbackPosition('2026-12-23', { from: '2026-12-22', to: '2026-12-26' })).toEqual({ index: 2, total: 5 });
  });
});
