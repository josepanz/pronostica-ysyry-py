import { describe, expect, it } from 'vitest';
import type { PlaceRainDay } from '../lib/citizen/rain';
import { GRAN_ASUNCION, rainSummarySentence, summarizeRain } from '../lib/rain/summary';

const day = (date: string, mm: number | null, probabilityPct: number | null = 80, maxHourMm: number | null = 0): PlaceRainDay => ({ date, mm, probabilityPct, maxHourMm });

describe('summarizeRain', () => {
  const days = [day('2026-12-21', 2), day('2026-12-22', 25), day('2026-12-23', 62), day('2026-12-24', null), day('2026-12-25', 30, 20)];
  it('suma solo los días con dato y limita a n días', () => {
    const s = summarizeRain(days, 3);
    expect(s.days).toHaveLength(3);
    expect(s.totalMm).toBe(89);
    expect(s.missing).toBe(0);
    expect(s.wettest?.date).toBe('2026-12-23');
  });
  it('cuenta días sin dato y no los suma', () => {
    const s = summarizeRain(days, 5);
    expect(s.missing).toBe(1);
    expect(s.totalMm).toBe(119);
  });
  it('usa los umbrales de lluvia fuerte de rain.ts (≥ 20 mm y ≥ 50 % de probabilidad; ≥ 50 mm muy fuerte)', () => {
    const s = summarizeRain(days, 5);
    expect(s.heavyDays.map((d) => d.date)).toEqual(['2026-12-22', '2026-12-23']); // el del 25 tiene 20 % de probabilidad: no cuenta
    expect(s.veryHeavyDays.map((d) => d.date)).toEqual(['2026-12-23']);
  });
  it('lluvia fuerte por intensidad horaria (7,6 mm/h)', () => {
    expect(summarizeRain([day('2026-12-21', 5, 70, 9)], 1).heavyDays).toHaveLength(1);
  });
  it('n = 0 o sin días no rompe', () => {
    expect(summarizeRain(days, 0).days).toHaveLength(0);
    expect(summarizeRain([], 16).wettest).toBeNull();
  });
});

describe('rainSummarySentence', () => {
  it('redacta total y días de lluvia fuerte', () => {
    const s = summarizeRain([day('2026-12-21', 25), day('2026-12-22', 62)], 2);
    expect(rainSummarySentence(s)).toBe('En los próximos 2 días se pronostican ~85 mm en total; 2 días de lluvia fuerte (1 muy fuerte).');
  });
  it('sin lluvia fuerte ni cantidad relevante', () => {
    expect(rainSummarySentence(summarizeRain([day('2026-12-21', 0.2)], 1))).toBe('En los próximos 1 día se pronostican casi nada de lluvia en total; ningún día de lluvia fuerte.');
  });
  it('sin días', () => {
    expect(rainSummarySentence(summarizeRain([], 5))).toBe('Sin pronóstico de lluvia.');
  });
});

it('el punto de Gran Asunción coincide con el del aviso de Telegram', () => {
  expect(GRAN_ASUNCION).toEqual({ lat: -25.28, lon: -57.63 });
});
