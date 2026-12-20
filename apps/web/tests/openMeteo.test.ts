import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildForecastUrl, clearForecastCache, fetchForecast, parseForecast } from '@/lib/openMeteo';

const BODY = {
  latitude: -25.3,
  longitude: -57.6,
  daily_units: { time: 'iso8601', precipitation_sum: 'mm', precipitation_probability_max: '%' },
  daily: {
    time: ['2026-12-20', '2026-12-21'],
    precipitation_sum: [0, 12.4],
    precipitation_probability_max: [5, null],
  },
};
const ok = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

beforeEach(() => clearForecastCache());

describe('Open-Meteo', () => {
  it('arma la URL con variables, 7 días y zona horaria de Paraguay', () => {
    const u = new URL(buildForecastUrl(-25.2764, -57.6406, 'https://example.test/v1/forecast'));
    expect(u.origin + u.pathname).toBe('https://example.test/v1/forecast');
    expect(u.searchParams.get('daily')).toBe('precipitation_sum,precipitation_probability_max');
    expect(u.searchParams.get('forecast_days')).toBe('7');
    expect(u.searchParams.get('timezone')).toBe('America/Asuncion');
    expect(u.searchParams.get('latitude')).toBe('-25.2764');
  });
  it('parsea y conserva null donde la fuente no da valor', () => {
    expect(parseForecast(BODY)).toEqual({
      status: 'ok',
      days: [
        { date: '2026-12-20', precipitationMm: 0, probabilityPct: 5 },
        { date: '2026-12-21', precipitationMm: 12.4, probabilityPct: null },
      ],
    });
  });
  it('rechaza unidad distinta, largos desparejos y formato inesperado', () => {
    expect(parseForecast({ ...BODY, daily_units: { precipitation_sum: 'inch' } }).status).toBe('error');
    expect(parseForecast({ ...BODY, daily: { ...BODY.daily, precipitation_sum: [1] } }).status).toBe('error');
    expect(parseForecast({ nada: 1 }).status).toBe('error');
  });
  it('cachea en memoria por punto y no cachea fallas', async () => {
    const f = vi.fn(() => ok(BODY));
    await fetchForecast(-25.3, -57.6, f as unknown as typeof fetch, 'https://x.test/f');
    await fetchForecast(-25.3001, -57.6001, f as unknown as typeof fetch, 'https://x.test/f');
    expect(f).toHaveBeenCalledTimes(1);
    const bad = vi.fn(() => Promise.resolve(new Response('', { status: 503 })));
    const r = await fetchForecast(1, 1, bad as unknown as typeof fetch, 'https://x.test/f');
    expect(r).toEqual({ status: 'error', message: 'Open-Meteo respondió HTTP 503.' });
    await fetchForecast(1, 1, bad as unknown as typeof fetch, 'https://x.test/f');
    expect(bad).toHaveBeenCalledTimes(2);
  });
  it('error de red → error honesto', async () => {
    const f = vi.fn(() => Promise.reject(new Error('offline')));
    const r = await fetchForecast(2, 2, f as unknown as typeof fetch, 'https://x.test/f');
    expect(r.status).toBe('error');
  });
});
