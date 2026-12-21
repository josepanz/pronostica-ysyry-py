import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createDataLoader, type ReadText } from '@/lib/data/load';
import {
  EMAS_NEAR_KM,
  ageText,
  chooseNearby,
  joinEmas,
  kmText,
  localDayHm,
  localDmy,
  localHm,
  markerText,
  markerTone,
  mmText,
  nearEmas,
  todayYesterdayText,
} from '@/lib/emas/nearby';

const FIX = path.join(__dirname, 'fixtures');
const MAP: Record<string, string> = {
  'emas/stations.json': 'emas-stations.synthetic.json',
  'emas/latest.json': 'emas-latest.synthetic.json',
  'emas/daily/2026.json': 'emas-daily.synthetic.json',
  'emas/recent.json': 'emas-recent.synthetic.json',
};
const read: ReadText = async (rel) => (MAP[rel] ? readFile(path.join(FIX, MAP[rel]), 'utf8') : null);
const loader = createDataLoader(read);

async function joined() {
  const st = await loader.emasStations();
  const lt = await loader.emasLatest();
  if (st.status !== 'ok' || lt.status !== 'ok') throw new Error('fixtures inválidos');
  return { all: joinEmas(st.data.stations, lt.data), latest: lt.data };
}

describe('contratos EMAS', () => {
  it('las fixtures cumplen el contrato', async () => {
    for (const r of [await loader.emasStations(), await loader.emasLatest(), await loader.emasDaily(2026), await loader.emasRecent()]) expect(r.status).toBe('ok');
    expect(await loader.emasDaily(2025)).toEqual({ status: 'missing' });
  });
  it('propiedad extra o coordenadas fuera de Paraguay → invalid', async () => {
    const doc = JSON.parse(await readFile(path.join(FIX, 'emas-stations.synthetic.json'), 'utf8'));
    doc.stations[0].extra = 1;
    expect((await createDataLoader(async () => JSON.stringify(doc)).emasStations()).status).toBe('invalid');
    doc.stations[0] = { ...doc.stations[0], lat: 10 };
    delete doc.stations[0].extra;
    expect((await createDataLoader(async () => JSON.stringify(doc)).emasStations()).status).toBe('invalid');
  });
  it('estado desconocido → invalid', async () => {
    const doc = JSON.parse(await readFile(path.join(FIX, 'emas-latest.synthetic.json'), 'utf8'));
    doc.stations[0].status = 'lento';
    expect((await createDataLoader(async () => JSON.stringify(doc)).emasLatest()).status).toBe('invalid');
  });
  it('lo publicado de verdad cumple el mismo contrato que valida Python', async () => {
    const dir = path.join(__dirname, '../../../data/published/v1/emas');
    if (!existsSync(dir)) return;
    const real = createDataLoader(async (rel) => {
      const f = path.join(__dirname, '../../../data/published/v1', rel);
      return existsSync(f) ? readFileSync(f, 'utf8') : null;
    });
    expect((await real.emasStations()).status).toBe('ok');
    expect((await real.emasLatest()).status).toBe('ok');
    expect((await real.emasRecent()).status).toBe('ok');
    expect((await real.emasDaily(2026)).status).toBe('ok');
  });
});

describe('estación cercana', () => {
  it('regla: la más cercana al día dentro de 25 km; la cercana sin transmitir se avisa y no se usa', async () => {
    const { all } = await joined();
    const c = chooseNearby(-25.28, -57.65, all);
    expect(c.used?.station.code).toBe('S0001');
    expect(c.used?.km).toBeLessThan(2);
    expect(c.closerStale).toBeNull(); // la de S0002 está a ~1,6 km pero S0001 es aún más cercana
    const c2 = chooseNearby(-25.291, -57.639, all);
    expect(c2.used?.station.code).toBe('S0001');
    expect(c2.closerStale?.station.code).toBe('S0002');
    expect(c2.closerStale?.km).toBeLessThan(c2.used!.km);
  });
  it('fuera de 25 km no hay estación; lo lejano no se usa', async () => {
    const { all } = await joined();
    const c = chooseNearby(-24.0, -56.0, all);
    expect(c.used).toBeNull();
    expect(nearEmas(-25.84, -54.97, all)[0]?.station.code).toBe('S0003');
    expect(nearEmas(-25.28, -57.65, all, 1)).toHaveLength(1);
    expect(EMAS_NEAR_KM).toBe(25);
  });
});

describe('frases y formatos', () => {
  it('mm, distancia y edad', () => {
    expect(mmText(0)).toBe('sin lluvia registrada');
    expect(mmText(0.4)).toBe('0,4 mm');
    expect(mmText(236.2)).toBe('236 mm');
    expect(mmText(null)).toBe('sin dato');
    expect(kmText(1.64)).toBe('1,6 km');
    expect(kmText(18.2)).toBe('18 km');
    expect(ageText(0.2)).toBe('hace menos de 1 h');
    expect(ageText(5.7)).toBe('hace 6 h');
    expect(ageText(100)).toBe('hace 4 días');
    expect(ageText(null)).toBe('sin lecturas');
  });
  it('horas en hora de Paraguay (UTC−3)', () => {
    expect(localHm('2026-12-21T12:40:00Z')).toBe('09:40');
    expect(localDayHm('2026-12-21T02:10:00Z')).toBe('20/12 23:10');
    expect(localDmy('2025-08-04T02:00:00Z')).toBe('03/08/2025');
  });
  it('hoy y ayer; sin dato no se inventa 0', async () => {
    const { all } = await joined();
    expect(todayYesterdayText(all[0]!.live!)).toBe('hoy 2,4 mm (última lluvia 08:30); ayer sin lluvia registrada');
    expect(todayYesterdayText(all[1]!.live!)).toBe('hoy sin dato; ayer sin lluvia registrada');
  });
  it('marcadores: estación sin transmitir en gris y sin valor', async () => {
    const { all } = await joined();
    expect(markerText(all[0]!)).toBe('2,4');
    expect(markerTone(all[0]!)).toBe('light');
    expect(markerText(all[1]!)).toBe('—');
    expect(markerTone(all[1]!)).toBe('stale');
    expect(markerTone(all[2]!)).toBe('dry');
    expect(markerTone(all[3]!)).toBe('stale');
  });
});
