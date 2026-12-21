import { describe, expect, it } from 'vitest';
import { assessPluvial, summarizePonding } from '@/lib/citizen/pluvial';
import { pluvialManifestSchema } from '@/lib/schemas';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const day = (mm: number, p: number | null, h: number | null) => ({ date: '2026-12-24', mm, probabilityPct: p, maxHourMm: h });

describe('aviso de anegamiento por lluvia (separado del río)', () => {
  it('ventana de clases: celda del lugar y entorno', () => {
    // 3×3, lugar al centro, hondonada profunda en una esquina
    expect(summarizePonding([0, 0, 2, 0, 0, 0, 0, 0, 0], 3, 1, 1, 255)).toEqual({ status: 'ok', ponding: { here: 0, near: 2 } });
    expect(summarizePonding([0, 0, 0, 0, 1, 0, 0, 0, 0], 3, 1, 1, 255)).toEqual({ status: 'ok', ponding: { here: 1, near: 1 } });
    expect(summarizePonding([0, 0, 0, 0, 255, 0, 0, 0, 0], 3, 1, 1, 255)).toEqual({ status: 'nodata' });
  });
  it('sin hondonada no hay aviso aunque llueva muy fuerte', () => {
    expect(assessPluvial({ here: 0, near: 0 }, [day(90, 90, 20)]).level).toBe('none');
  });
  it('hondonada pero sin lluvia fuerte: no hay aviso', () => {
    expect(assessPluvial({ here: 1, near: 1 }, [day(10, 90, 3)]).level).toBe('none');
    expect(assessPluvial({ here: 1, near: 1 }, [day(80, 20, 20)]).level).toBe('none'); // poca probabilidad
  });
  it('hondonada en el lugar + lluvia muy fuerte = aviso fuerte; lluvia fuerte en somera = atención', () => {
    expect(assessPluvial({ here: 1, near: 1 }, [day(60, 80, 5)]).level).toBe('warning');
    expect(assessPluvial({ here: 1, near: 1 }, [day(25, 70, 5)]).level).toBe('watch');
    expect(assessPluvial({ here: 2, near: 2 }, [day(25, 70, 5)]).level).toBe('warning');
    expect(assessPluvial({ here: 0, near: 1 }, [day(60, 80, 5)]).level).toBe('watch');
  });
  it('sin dato de hondonadas no inventa nada', () => {
    expect(assessPluvial(null, [day(90, 90, 20)]).level).toBe('none');
  });
  it('el manifest publicado cumple el contrato (Zod)', () => {
    const p = resolve(__dirname, '../../../data/published/v1/pluvial/manifest.json');
    expect(pluvialManifestSchema.safeParse(JSON.parse(readFileSync(p, 'utf-8'))).success).toBe(true);
  });
});
