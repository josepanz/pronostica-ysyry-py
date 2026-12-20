import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createDataLoader, type ReadText } from '@/lib/data/load';

const FIXTURES = path.join(__dirname, 'fixtures');
const MAP: Record<string, string> = {
  'sources.json': 'sources.synthetic.json',
  'stations.json': 'stations.synthetic.json',
  'series/test-0001.json': 'series-test-0001.synthetic.json',
  'ingestion/runs.json': 'runs.synthetic.json',
  'events/test.json': 'event.synthetic.json',
  'dem/manifest.json': 'dem-manifest.synthetic.json',
  'annual-extremes/test-0001.json': 'annual-extremes.synthetic.json',
  'corrections/test-0001.json': 'corrections.synthetic.json',
};

const fromFixtures: ReadText = async (rel) => {
  const file = MAP[rel];
  return file ? readFile(path.join(FIXTURES, file), 'utf8') : null;
};

describe('carga y validación de contratos', () => {
  const loader = createDataLoader(fromFixtures);

  it('todas las fixtures cumplen el contrato', async () => {
    expect((await loader.sources()).status).toBe('ok');
    expect((await loader.stations()).status).toBe('ok');
    expect((await loader.series('test-0001')).status).toBe('ok');
    expect((await loader.runs()).status).toBe('ok');
    expect((await loader.event('test')).status).toBe('ok');
    expect((await loader.demManifest()).status).toBe('ok');
    expect((await loader.annualExtremes('test-0001')).status).toBe('ok');
    expect((await loader.corrections('test-0001')).status).toBe('ok');
  });

  it('archivo inexistente → missing (estado vacío honesto)', async () => {
    expect(await loader.series('nada')).toEqual({ status: 'missing' });
    expect(await createDataLoader(async () => null).stations()).toEqual({ status: 'missing' });
  });

  it('propiedad extra (additionalProperties:false) → invalid', async () => {
    const text = JSON.parse((await fromFixtures('stations.json')) ?? '{}');
    text.stations[0].extra = 1;
    const l = createDataLoader(async () => JSON.stringify(text));
    const r = await l.stations();
    expect(r.status).toBe('invalid');
    if (r.status === 'invalid') expect(r.message).toMatch(/stations\.json/);
  });

  it('valor fuera de enum → invalid', async () => {
    const text = JSON.parse((await fromFixtures('events/test.json')) ?? '{}');
    text.peak.verification = 'verified_for_sure';
    expect((await createDataLoader(async () => JSON.stringify(text)).event('test')).status).toBe('invalid');
  });

  it('JSON roto → invalid', async () => {
    expect((await createDataLoader(async () => '{no').stations()).status).toBe('invalid');
  });

  it('error de lectura → invalid con mensaje', async () => {
    const l = createDataLoader(async () => {
      throw new Error('boom');
    });
    expect(await l.runs()).toMatchObject({ status: 'invalid' });
  });

  it('extremos anuales: faltante → missing; campo extra o fecha mala → invalid', async () => {
    expect(await loader.annualExtremes('nada')).toEqual({ status: 'missing' });
    const base = JSON.parse((await fromFixtures('annual-extremes/test-0001.json')) ?? '{}');
    const extra = structuredClone(base);
    extra.years[0].date = '1980-01-01';
    expect((await createDataLoader(async () => JSON.stringify(extra)).annualExtremes('x')).status).toBe('invalid');
    const bad = structuredClone(base);
    bad.years[0].partial_until = '17/06/2026';
    expect((await createDataLoader(async () => JSON.stringify(bad)).annualExtremes('x')).status).toBe('invalid');
  });

  it('correcciones: faltante → missing; campo extra, sin evidencia o calidad distinta → invalid', async () => {
    expect(await loader.corrections('nada')).toEqual({ status: 'missing' });
    const base = JSON.parse((await fromFixtures('corrections/test-0001.json')) ?? '{}');
    const check = async (mutate: (d: typeof base) => void) => {
      const d = structuredClone(base);
      mutate(d);
      return (await createDataLoader(async () => JSON.stringify(d)).corrections('x')).status;
    };
    expect(await check((d) => (d.corrections[0].extra = 1))).toBe('invalid');
    expect(await check((d) => (d.corrections[0].evidence = []))).toBe('invalid');
    expect(await check((d) => (d.corrections[0].quality = 'raw'))).toBe('invalid');
    expect(await check((d) => (d.corrections = []))).toBe('invalid');
    expect(await check((d) => (d.corrections[0].decided_on = '04/01/2000'))).toBe('invalid');
    expect(await check(() => undefined)).toBe('ok');
  });
});
