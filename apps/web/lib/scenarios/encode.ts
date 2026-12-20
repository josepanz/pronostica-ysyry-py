/**
 * Fallback sin texturas float: codifica un valor a RGBA8 (24 bits en RGB, alfa 255 = válido, 0 = sin dato).
 * Resolución = (max − min) / 16 777 215 (≈ 0,00002 m para un rango de 400 m). La decodificación idéntica va en el shader.
 */
export function encodeRgba8(values: ArrayLike<number>, nodata: number, min: number, max: number): Uint8Array {
  const out = new Uint8Array(values.length * 4);
  const span = max - min;
  for (let i = 0; i < values.length; i++) {
    const v = values[i] as number;
    const o = i * 4;
    if (Number.isNaN(v) || v === nodata) continue; // 0,0,0,0
    const q = Math.min(16_777_215, Math.max(0, Math.round(((v - min) / span) * 16_777_215)));
    out[o] = (q >>> 16) & 255;
    out[o + 1] = (q >>> 8) & 255;
    out[o + 2] = q & 255;
    out[o + 3] = 255;
  }
  return out;
}

/** Decodifica un texel RGBA8 (bytes) → valor, o null si sin dato. Espejo de la función GLSL. */
export function decodeRgba8(r: number, g: number, b: number, a: number, min: number, max: number): number | null {
  if (a < 128) return null;
  return min + (((r * 65536 + g * 256 + b) / 16_777_215) * (max - min));
}
