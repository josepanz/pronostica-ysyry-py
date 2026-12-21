import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createDataLoader, type ReadText } from '@/lib/data/load';
import { cellOf, sarAtPoint, SAR_CHANNEL, SAR_FLOOD, SAR_NODATA, type SarMask } from '@/lib/sar/mask';
import { sarDate, sarSentence } from '@/lib/sar/text';

const FIXTURES = path.join(__dirname, 'fixtures');
const MAP: Record<string, string> = {
  'sar/manifest.json': 'sar-manifest.synthetic.json',
  'sar/flooded-area.json': 'sar-flooded-area.synthetic.json',
};
const read: ReadText = async (rel) => (MAP[rel] ? readFile(path.join(FIXTURES, MAP[rel]), 'utf8') : null);

/** Máscara 5×4 de prueba, bbox [0,0,5,4]: celda (x,y) cubre lon x..x+1, lat 4-y-1..4-y. */
function mask(cells: Record<string, number>): SarMask {
  const data = new Uint8Array(20);
  for (const [k, v] of Object.entries(cells)) {
    const [x, y] = k.split(',').map(Number);
    data[(y as number) * 5 + (x as number)] = v;
  }
  return { width: 5, height: 4, bbox: [0, 0, 5, 4], data };
}

describe('contratos de agua observada por radar', () => {
  const loader = createDataLoader(read);
  it('las fixtures sintéticas cumplen el contrato', async () => {
    expect((await loader.sarManifest()).status).toBe('ok');
    const s = await loader.sarFloodedArea();
    expect(s.status).toBe('ok');
    if (s.status === 'ok') expect(s.data.synthetic).toBe(true);
  });
  it('rechaza campos extra (additionalProperties false)', async () => {
    const bad = createDataLoader(async () => JSON.stringify({ ...JSON.parse(await readFile(path.join(FIXTURES, 'sar-manifest.synthetic.json'), 'utf8')), extra: 1 }));
    expect((await bad.sarManifest()).status).toBe('invalid');
  });
  it('sin archivo → missing', async () => {
    expect(await createDataLoader(async () => null).sarManifest()).toEqual({ status: 'missing' });
  });
});

describe('muestreo de la máscara en un punto', () => {
  it('cellOf respeta el borde y el eje de latitud', () => {
    const m = mask({});
    expect(cellOf(m, 3.5, 0.5)).toEqual({ x: 0, y: 0 });
    expect(cellOf(m, 0.5, 4.5)).toEqual({ x: 4, y: 3 });
    expect(cellOf(m, 10, 0.5)).toBeNull();
    expect(cellOf(m, 0.5, 5)).toBeNull();
  });
  it('agua en el punto, permanente o no', () => {
    const m = mask({ '2,1': SAR_FLOOD, '4,3': SAR_CHANNEL });
    expect(sarAtPoint(m, 2.5, 2.5)).toEqual({ kind: 'water-here', permanent: false });
    expect(sarAtPoint(m, 0.5, 4.5)).toEqual({ kind: 'water-here', permanent: true });
  });
  it('agua en celdas vecinas, seco y sin dato', () => {
    const m = mask({ '2,1': SAR_FLOOD, '0,3': SAR_NODATA });
    expect(sarAtPoint(m, 2.5, 1.5)).toEqual({ kind: 'water-near', cells: 1 });
    expect(sarAtPoint(m, 0.5, 4.5)).toEqual({ kind: 'dry' });
    expect(sarAtPoint(m, 0.5, 0.5)).toEqual({ kind: 'nodata' });
    expect(sarAtPoint(m, 50, 50)).toEqual({ kind: 'outside' });
  });
});

describe('textos', () => {
  it('fecha en español y frases con cautela', () => {
    expect(sarDate('2026-12-19')).toBe('19 de diciembre de 2026');
    const dry = sarSentence({ kind: 'dry' }, '2026-12-19');
    expect(dry).toContain('19 de diciembre de 2026');
    expect(dry).toMatch(/edificios/);
    expect(sarSentence({ kind: 'water-here', permanent: false }, '2026-12-19')).toMatch(/pista/);
  });
});
