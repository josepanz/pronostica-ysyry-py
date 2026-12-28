import { reducePlayback, type PlaybackState } from '../citizen/playback';
import { addMonths, canPlay, DAILY_MAX_SPAN_DAYS, type DateRange } from '../citizen/range';
import { addDays, diffDays } from '../scenarios/trend';

export const GIF_MAX_WIDTH = 640;
export const VIDEO_MAX_WIDTH = 720;
export const IMAGE_MAX_WIDTH = 1200;

/** El último cuadro se queda al menos esto: el video/GIF no se corta de golpe al llegar al final. */
export const LAST_HOLD_MS = 4000;
/** A partir de esta duración se avisa y se ofrece (sin obligar) acortar el rango. */
export const LONG_EXPORT_MS = 120_000;
/** WhatsApp admite videos de hasta unos 16 MB: se apunta a 14 MB porque el grabador no respeta el bitrate al pie de la letra. */
export const VIDEO_TARGET_BYTES = 14_000_000;
export const VIDEO_LIMIT_BYTES = 16_000_000;
export const VIDEO_MAX_BITRATE = 1_500_000;
export const VIDEO_MIN_BITRATE = 100_000;
export const GIF_LIMIT_BYTES = 15_000_000;

/**
 * Fechas de los cuadros de una exportación: TODAS las que recorre ▶, sin muestrear. No se vuelve a calcular el paso: se «da play»
 * a la máquina de estados de ▶ (`reducePlayback`, S19/S22) y se anotan las fechas hasta que termina (de a 1 día hasta un año,
 * más allá por mes; siempre «desde» … «hasta»). Un rango de un solo día da un solo cuadro.
 */
export function planFrames(range: DateRange): string[] {
  if (!canPlay(range)) return [range.to];
  let s: PlaybackState = reducePlayback({ status: 'idle', date: range.to }, { type: 'play' }, range);
  const all: string[] = [s.date];
  for (let guard = 0; guard < 5000 && s.status === 'playing'; guard++) {
    const prev = s.date;
    s = reducePlayback(s, { type: 'tick' }, range);
    if (s.date !== prev) all.push(s.date);
  }
  return all;
}

/** Tamaño de salida (par, como piden los codificadores de video): se achica si el mapa es más ancho que `maxWidth`; nunca se agranda. */
export function outputSize(srcW: number, srcH: number, maxWidth: number): { w: number; h: number } {
  const k = Math.min(1, maxWidth / srcW);
  return { w: Math.max(2, Math.round((srcW * k) / 2) * 2), h: Math.max(2, Math.round((srcH * k) / 2) * 2) };
}

/** Cuánto se queda cada cuadro (ms): lo mismo que la velocidad elegida para ▶; el último se queda más. */
export function holdMs(speed: number): { each: number; last: number } {
  return { each: speed, last: Math.max(LAST_HOLD_MS, speed) };
}

/** Duración del video/GIF de `frames` cuadros. */
export function durationMs(frames: number, speed: number): number {
  const h = holdMs(speed);
  return Math.max(0, frames - 1) * h.each + h.last;
}

/** Bitrate del video según su duración: 1,5 Mbit/s en los cortos; en los largos, lo que haga falta para no pasar `VIDEO_TARGET_BYTES`. */
export function videoBitrate(ms: number): number {
  return Math.round(Math.min(VIDEO_MAX_BITRATE, Math.max(VIDEO_MIN_BITRATE, (VIDEO_TARGET_BYTES * 8000) / Math.max(1, ms))));
}
/** Tamaño máximo esperable del video (bitrate × duración); los mapas quietos suelen pesar menos. */
export const videoBytes = (ms: number): number => Math.round((videoBitrate(ms) * ms) / 8000);

/** Ancho y colores del GIF: cuantos más cuadros, más chico, para que se pueda compartir. */
export function gifSettings(frames: number): { maxWidth: number; colors: number } {
  if (frames <= 31) return { maxWidth: GIF_MAX_WIDTH, colors: 128 };
  if (frames <= 92) return { maxWidth: 540, colors: 96 };
  if (frames <= 185) return { maxWidth: 420, colors: 64 };
  return { maxWidth: 360, colors: 64 };
}

/** Bytes por píxel del primer cuadro (entero) y de cada uno de los siguientes (solo lo que cambia): medido en la web, con margen. */
export const GIF_FIRST_BPP = 0.18;
export const GIF_NEXT_BPP = 0.03;
/** Tamaño aproximado del GIF de `frames` cuadros de `w` × `h` píxeles. */
export function gifBytes(frames: number, w: number, h: number): number {
  return Math.round(w * h * (GIF_FIRST_BPP + Math.max(0, frames - 1) * GIF_NEXT_BPP));
}

/** Cuántos cuadros entran en `ms` a esa velocidad (al menos 2: un rango animable). */
export function framesWithin(ms: number, speed: number): number {
  return Math.max(2, Math.floor((ms - holdMs(speed).last) / speed) + 1);
}

/** Rango que termina en el mismo «hasta» y entra en unos 2 minutos; null si el actual ya entra. */
export function shortenRange(range: DateRange, speed: number): DateRange | null {
  const frames = framesWithin(LONG_EXPORT_MS, speed);
  if (planFrames(range).length <= frames) return null;
  const daily = diffDays(range.from, range.to) <= DAILY_MAX_SPAN_DAYS;
  const from = daily ? addDays(range.to, -(frames - 1)) : addMonths(range.to, -(frames - 1));
  return from > range.from ? { from, to: range.to } : null;
}

/** «23 s», «2 min», «2 min 18 s». */
export function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  const min = Math.floor(s / 60);
  const rest = s % 60;
  if (!min) return `${s} s`;
  return rest ? `${min} min ${rest} s` : `${min} min`;
}
/** «4,4 MB» (MB de 1.000.000 de bytes). */
export const formatMB = (bytes: number): string => `${(Math.max(bytes, 100_000) / 1e6).toFixed(1).replace('.', ',')} MB`;
