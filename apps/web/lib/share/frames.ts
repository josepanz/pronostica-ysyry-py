import { reducePlayback, type PlaybackState } from '../citizen/playback';
import { canPlay, type DateRange } from '../citizen/range';

export const VIDEO_MAX_FRAMES = 40;
export const GIF_MAX_FRAMES = 40;
export const GIF_MAX_WIDTH = 640;
export const VIDEO_MAX_WIDTH = 720;
export const IMAGE_MAX_WIDTH = 1200;

/**
 * Fechas de los cuadros de una exportación. NO se vuelve a calcular el paso: se «da play» a la máquina de estados de ▶
 * (`reducePlayback`, S19/S22) y se anotan las fechas hasta que termina, así que son exactamente las que recorre ▶
 * (de a 1 día si el rango dura ≤ 21 días, de a 7 hasta un año, luego por mes; siempre «desde» … «hasta»).
 * Si son más que `maxFrames` se toman repartidas de forma pareja, siempre con la primera y la última.
 * Un rango de un solo día da un solo cuadro.
 */
export function planFrames(range: DateRange, maxFrames: number): string[] {
  if (!canPlay(range)) return [range.to];
  let s: PlaybackState = reducePlayback({ status: 'idle', date: range.to }, { type: 'play' }, range);
  const all: string[] = [s.date];
  for (let guard = 0; guard < 5000 && s.status === 'playing'; guard++) {
    const prev = s.date;
    s = reducePlayback(s, { type: 'tick' }, range);
    if (s.date !== prev) all.push(s.date);
  }
  if (all.length <= maxFrames) return all;
  if (maxFrames < 2) return [all[all.length - 1] as string];
  const out: string[] = [];
  for (let k = 0; k < maxFrames; k++) {
    const d = all[Math.round((k * (all.length - 1)) / (maxFrames - 1))] as string;
    if (out[out.length - 1] !== d) out.push(d);
  }
  return out;
}

/** Tamaño de salida (par, como piden los codificadores de video): se achica si el mapa es más ancho que `maxWidth`; nunca se agranda. */
export function outputSize(srcW: number, srcH: number, maxWidth: number): { w: number; h: number } {
  const k = Math.min(1, maxWidth / srcW);
  return { w: Math.max(2, Math.round((srcW * k) / 2) * 2), h: Math.max(2, Math.round((srcH * k) / 2) * 2) };
}

/** Cuánto se queda cada cuadro del video (ms): más despacio cuando hay pocos cuadros; el último se queda más. */
export function holdMs(frames: number): { each: number; last: number } {
  return { each: frames <= 8 ? 900 : frames <= 20 ? 600 : 450, last: 4000 };
}
