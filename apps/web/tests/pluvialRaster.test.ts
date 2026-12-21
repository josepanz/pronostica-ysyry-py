import { describe, expect, it } from 'vitest';
import { pondingCellOf, pondingClassAt, pondingToRgba, type PondingRaster } from '../lib/pluvial/raster';

// Raster SINTÉTICO de 4×2 celdas sobre [-58, -26, -57, -25] (solo para el test): fila 0 = norte.
const r: PondingRaster = {
  width: 4,
  height: 2,
  bbox: [-58, -26, -57, -25],
  nodata: 255,
  data: Uint8Array.from([0, 1, 2, 255, 2, 0, 0, 1]),
};

describe('pondingCellOf', () => {
  it('ubica la celda por lat/lon (fila 0 = borde norte)', () => {
    expect(pondingCellOf(r, -25.1, -57.9)).toEqual({ col: 0, row: 0 });
    expect(pondingCellOf(r, -25.9, -57.1)).toEqual({ col: 3, row: 1 });
  });
  it('los bordes quedan dentro y fuera del recorte es null', () => {
    expect(pondingCellOf(r, -26, -57)).toEqual({ col: 3, row: 1 });
    expect(pondingCellOf(r, -24.9, -57.5)).toBeNull();
    expect(pondingCellOf(r, -25.5, -56.9)).toBeNull();
  });
});

describe('pondingClassAt', () => {
  it('devuelve la clase de la celda', () => {
    expect(pondingClassAt(r, -25.1, -57.6)).toBe(1); // col 1, fila 0
    expect(pondingClassAt(r, -25.1, -57.4)).toBe(2); // col 2, fila 0
    expect(pondingClassAt(r, -25.9, -57.9)).toBe(2); // col 0, fila 1
    expect(pondingClassAt(r, -25.9, -57.6)).toBe(0);
  });
  it('nodata y fuera del recorte', () => {
    expect(pondingClassAt(r, -25.1, -57.1)).toBe('nodata');
    expect(pondingClassAt(r, -30, -57.5)).toBe('outside');
  });
});

describe('pondingToRgba', () => {
  it('pinta solo las clases 1 y 2', () => {
    const px = pondingToRgba(r, [1, 2, 3, 100], [4, 5, 6, 200]);
    expect(px).toHaveLength(8 * 4);
    expect(Array.from(px.slice(0, 4))).toEqual([0, 0, 0, 0]); // clase 0
    expect(Array.from(px.slice(4, 8))).toEqual([1, 2, 3, 100]); // somera
    expect(Array.from(px.slice(8, 12))).toEqual([4, 5, 6, 200]); // profunda
    expect(Array.from(px.slice(12, 16))).toEqual([0, 0, 0, 0]); // nodata: transparente
  });
});

describe('raster publicado', () => {
  it('decodificado con geotiff coincide con las estadísticas del manifest y con la consulta por coordenadas', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const { fromArrayBuffer } = await import('geotiff');
    const dir = resolve(__dirname, '../../../data/published/v1/pluvial');
    const m = JSON.parse(readFileSync(resolve(dir, 'manifest.json'), 'utf8'));
    const buf = readFileSync(resolve(dir, 'ponding-gran-asuncion-limpio.tif'));
    const image = await (await fromArrayBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))).getImage();
    const data = (await image.readRasters({ samples: [0], interleave: true })) as unknown as Uint8Array;
    const raster: PondingRaster = { width: m.width, height: m.height, bbox: m.bbox, nodata: m.nodata, data };
    expect(data.length).toBe(m.width * m.height);
    let shallow = 0;
    let deep = 0;
    for (const v of data) {
      if (v === 1) shallow++;
      else if (v === 2) deep++;
    }
    expect(shallow).toBe(m.stats.shallow_cells);
    expect(deep).toBe(m.stats.deep_cells);
    // El centro de cada celda devuelve exactamente la clase almacenada
    const [w, s, e, n] = m.bbox as [number, number, number, number];
    for (const [col, row] of [[0, 0], [700, 600], [1439, 1259], [300, 900]] as const) {
      const lon = w + ((col + 0.5) / m.width) * (e - w);
      const lat = n - ((row + 0.5) / m.height) * (n - s);
      const v = data[row * m.width + col] as number;
      expect(pondingClassAt(raster, lat, lon)).toBe(v === m.nodata ? 'nodata' : v >= 2 ? 2 : v >= 1 ? 1 : 0);
    }
  });
});
