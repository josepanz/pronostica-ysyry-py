import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { newsSchema } from '../lib/schemas';

const doc = {
  updated_at: '2026-12-23T18:00:00Z',
  retention_days: 90,
  max_items: 200,
  sources: [{ id: 'a', outlet: 'Medio', feed_url: 'https://medio.example/rss', ok: true }],
  items: [{ title: 'Crecida', outlet: 'Medio', published_at: '2026-12-23T13:00:00Z', url: 'https://medio.example/a', summary: null }],
};

describe('contrato news', () => {
  it('acepta un documento válido y rechaza extras o enlaces que no sean https', () => {
    expect(newsSchema.safeParse(doc).success).toBe(true);
    expect(newsSchema.safeParse({ ...doc, items: [{ ...doc.items[0], body: 'texto' }] }).success).toBe(false);
    expect(newsSchema.safeParse({ ...doc, items: [{ ...doc.items[0], url: 'javascript:alert(1)' }] }).success).toBe(false);
  });

  it('el archivo publicado cumple el contrato', () => {
    const text = readFileSync(new URL('../../../data/published/v1/news/latest.json', import.meta.url), 'utf8');
    expect(newsSchema.safeParse(JSON.parse(text)).success).toBe(true);
  });
});
