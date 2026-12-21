import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RAIN_THRESHOLDS,
  buildRainUrl,
  classifyRainDay,
  clearPlaceRainCache,
  fetchPlaceRain,
  inRainWindow,
  parseRain,
  rainDaySentence,
  rainForRange,
  rainWindowLastDay,
} from '@/lib/citizen/rain';

const BODY = {
  daily_units: { time: 'iso8601', precipitation_sum: 'mm', precipitation_probability_max: '%' },
  daily: { time: ['2026-12-24', '2026-12-25'], precipitation_sum: [45.2, 0.2], precipitation_probability_max: [70, null] },
  hourly: { time: ['2026-12-24T00:00', '2026-12-24T01:00', '2026-12-25T00:00'], precipitation: [2.1, 9.4, null] },
};
beforeEach(() => clearPlaceRainCache());

describe('lluvia por lugar (Open-Meteo, 16 días)', () => {
  it('pide 16 días, diaria y horaria, en hora de Paraguay', () => {
    const u = new URL(buildRainUrl(-25.28, -57.63, 'https://example.test/v1/forecast'));
    expect(u.searchParams.get('forecast_days')).toBe('16');
    expect(u.searchParams.get('daily')).toBe('precipitation_sum,precipitation_probability_max');
    expect(u.searchParams.get('hourly')).toBe('precipitation');
    expect(u.searchParams.get('timezone')).toBe('America/Asuncion');
  });
  it('parsea, calcula el máximo por hora del día y conserva null', () => {
    expect(parseRain(BODY)).toEqual({
      status: 'ok',
      days: [
        { date: '2026-12-24', mm: 45.2, probabilityPct: 70, maxHourMm: 9.4 },
        { date: '2026-12-25', mm: 0.2, probabilityPct: null, maxHourMm: null },
      ],
    });
  });
  it('rechaza unidad distinta o formato inesperado', () => {
    expect(parseRain({ ...BODY, daily_units: { precipitation_sum: 'inch' } }).status).toBe('error');
    expect(parseRain({ nada: 1 }).status).toBe('error');
  });
  it('frase en español: «jueves: 70 % de probabilidad, ~45 mm»', () => {
    expect(rainDaySentence({ date: '2026-12-24', mm: 45.2, probabilityPct: 70, maxHourMm: 9.4 })).toBe('jueves: 70 % de probabilidad, ~45 mm');
    expect(rainDaySentence({ date: '2026-12-25', mm: 0.2, probabilityPct: null, maxHourMm: null })).toBe('viernes: sin probabilidad publicada, casi nada de lluvia');
  });
  it('umbrales: 20 mm/día o 7,6 mm/h con al menos 50 % = fuerte; 50 mm = muy fuerte; con poca probabilidad no avisa', () => {
    const d = (mm: number, p: number | null, h: number | null) => classifyRainDay({ date: '2026-12-24', mm, probabilityPct: p, maxHourMm: h });
    expect(RAIN_THRESHOLDS).toMatchObject({ heavyDayMm: 20, veryHeavyDayMm: 50, heavyHourMm: 7.6, likelyPct: 50 });
    expect(d(19.9, 90, 3)).toBe('light');
    expect(d(20, 50, 3)).toBe('heavy');
    expect(d(10, 80, 7.6)).toBe('heavy');
    expect(d(50, 60, null)).toBe('very-heavy');
    expect(d(80, 30, 20)).toBe('light');
    expect(d(80, null, null)).toBe('very-heavy');
    expect(d(0.4, 10, 0.4)).toBe('none');
  });
  it('ventana de 16 días y recorte por rango', () => {
    expect(rainWindowLastDay('2026-12-20')).toBe('2027-01-04');
    expect(inRainWindow('2026-12-20', '2027-01-04')).toBe(true);
    expect(inRainWindow('2026-12-20', '2027-01-05')).toBe(false);
    const days = [24, 25, 26].map((n) => ({ date: `2026-12-${n}`, mm: 1, probabilityPct: 10, maxHourMm: 1 }));
    expect(rainForRange(days, '2026-12-25', '2026-12-26')).toHaveLength(2);
  });
  it('una sola consulta por lugar y las fallas no se cachean ni se inventan', async () => {
    const f = vi.fn().mockResolvedValue(new Response(JSON.stringify(BODY), { status: 200 }));
    await fetchPlaceRain(-25.28, -57.63, f as unknown as typeof fetch, 'https://e.test');
    await fetchPlaceRain(-25.281, -57.631, f as unknown as typeof fetch, 'https://e.test');
    expect(f).toHaveBeenCalledTimes(1);
    clearPlaceRainCache();
    const bad = vi.fn().mockResolvedValue(new Response('x', { status: 500 }));
    const r = await fetchPlaceRain(-25.28, -57.63, bad as unknown as typeof fetch, 'https://e.test');
    expect(r).toEqual({ status: 'error', message: 'Open-Meteo respondió HTTP 500.' });
    await fetchPlaceRain(-25.28, -57.63, bad as unknown as typeof fetch, 'https://e.test');
    expect(bad).toHaveBeenCalledTimes(2);
  });
});
