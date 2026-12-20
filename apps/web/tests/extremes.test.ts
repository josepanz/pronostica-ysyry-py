import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { buildExtremesModel } from '@/lib/extremes';
import { annualExtremesSchema } from '@/lib/schemas';

describe('modelo de extremos anuales', () => {
  it('ordena por año, no rellena huecos y marca años parciales', async () => {
    const raw = await readFile(path.join(__dirname, 'fixtures', 'annual-extremes.synthetic.json'), 'utf8');
    const data = annualExtremesSchema.parse(JSON.parse(raw));
    const m = buildExtremesModel({ ...data, years: [...data.years].reverse() });
    expect(m.years).toEqual([...m.years].sort((a, b) => a - b));
    expect(m.years).toHaveLength(data.years.length);
    expect(Object.keys(m.partial)).toEqual(['2026']);
  });
});
