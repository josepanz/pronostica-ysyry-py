import { describe, expect, it, vi } from 'vitest';
import { createGeocoder } from '@/lib/location/geocode';

function okFetch(body: unknown) {
  return vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status: 200 }));
}

describe('geocoder (Nominatim)', () => {
  it('parsea resultados y cachea en memoria', async () => {
    const fetchFn = okFetch([{ lat: '-25.28', lon: '-57.63', display_name: 'Asunción' }, { lat: 'x', lon: '1', display_name: 'roto' }]);
    const g = createGeocoder({ fetchFn, sleep: async () => undefined });
    const a = await g.search('Asunción');
    expect(a).toEqual({ status: 'ok', fromCache: false, results: [{ lat: -25.28, lon: -57.63, displayName: 'Asunción' }] });
    const b = await g.search('  asunción ');
    expect(b.status === 'ok' && b.fromCache).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(String(fetchFn.mock.calls[0]?.[0])).toContain('countrycodes=py');
  });

  it('respeta 1 req/s entre consultas distintas', async () => {
    let t = 0;
    const sleeps: number[] = [];
    const g = createGeocoder({
      fetchFn: okFetch([]),
      now: () => t,
      sleep: async (ms) => {
        sleeps.push(ms);
        t += ms;
      },
    });
    await g.search('a');
    t += 200;
    await g.search('b');
    expect(sleeps).toEqual([800]);
  });

  it('errores de red y HTTP se explican, no se simula éxito', async () => {
    const net = createGeocoder({ fetchFn: vi.fn(async () => { throw new TypeError('fail'); }), sleep: async () => undefined });
    expect(await net.search('x')).toMatchObject({ status: 'error', message: expect.stringContaining('conectar') });
    const http = createGeocoder({ fetchFn: vi.fn(async () => new Response('', { status: 429 })), sleep: async () => undefined });
    expect(await http.search('x')).toMatchObject({ status: 'error', message: expect.stringContaining('429') });
    const bad = createGeocoder({ fetchFn: okFetch({ no: 'array' }), sleep: async () => undefined });
    expect(await bad.search('x')).toMatchObject({ status: 'error' });
  });
});
