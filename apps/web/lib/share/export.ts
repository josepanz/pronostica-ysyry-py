/**
 * Exportación de la simulación (S26): imagen PNG, video corto (WebM/MP4 con MediaRecorder) y GIF animado (gifenc, MIT).
 * Se cargan con `import()` desde el botón, así no pesan en la carga inicial.
 *
 * Cada cuadro = píxeles del mapa de MapLibre (se copian dentro del evento `render`, antes de que el navegador limpie el búfer;
 * no hace falta `preserveDrawingBuffer`) + lo que dibuja `drawFrame` (cabecera con fechas y nivel, marcadores, leyenda,
 * respuesta por lugar, aviso «experimental, no oficial» y atribución del mapa base).
 * Los cuadros los da el host (`setFrame`), que mueve la misma fecha que ▶; aquí no se duplica la lógica de reproducción.
 */
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { DateRange } from '../citizen/range';
import { IMAGE_MAX_WIDTH, VIDEO_MAX_WIDTH, durationMs, gifSettings, holdMs, outputSize, planFrames, videoBitrate } from './frames';
import { computeLayout, drawFrame, type FrameInfo, type Layout, type LegendItem } from './overlay';

export interface ExportHost {
  map: MapLibreMap;
  range: DateRange;
  /** Fecha que se estaba mostrando (se restaura al terminar). */
  date: string;
  /** Pone la simulación en esa fecha y resuelve cuando el mapa ya la muestra. */
  setFrame: (date: string) => Promise<void>;
  /** Datos del cuadro de una fecha (cálculo puro, no toca la pantalla). */
  frameInfo: (date: string) => FrameInfo;
  legend: () => LegendItem[];
}
export interface ExportOptions {
  /** Cuánto se queda cada fecha (ms): la velocidad elegida para ▶. */
  speedMs?: number;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}
export interface ExportResult {
  blob: Blob;
  mime: string;
  ext: string;
  frames: number;
  width: number;
  height: number;
}

export class ExportCancelled extends Error {
  constructor() {
    super('Exportación cancelada');
  }
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new ExportCancelled());
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); reject(new ExportCancelled()); }, { once: true });
  });
const check = (s?: AbortSignal) => { if (s?.aborted) throw new ExportCancelled(); };

/** Los rangos largos tardan minutos: se pide que la pantalla no se apague (si el navegador lo permite). */
async function keepAwake(): Promise<() => void> {
  try {
    const lock = await navigator.wakeLock.request('screen');
    return () => void lock.release().catch(() => undefined);
  } catch {
    return () => undefined;
  }
}

/** Copia el mapa en un canvas 2D (dentro del evento `render`; con respaldo si no llega). */
async function grabMap(map: MapLibreMap, into: HTMLCanvasElement): Promise<void> {
  const src = map.getCanvas();
  into.width = src.width;
  into.height = src.height;
  const cx = into.getContext('2d');
  if (!cx) throw new Error('No se pudo crear el lienzo.');
  await new Promise<void>((resolve) => {
    let done = false;
    const copy = () => {
      if (done) return;
      done = true;
      cx.drawImage(src, 0, 0);
      resolve();
    };
    map.once('render', copy);
    map.triggerRepaint();
    setTimeout(copy, 2500);
  });
}

interface Composer {
  out: HTMLCanvasElement;
  w: number;
  h: number;
  /** Dibuja el cuadro de `info` en `out` (captura el mapa en ese momento). */
  render: (info: FrameInfo) => Promise<void>;
}

function makeComposer(host: ExportHost, infos: readonly FrameInfo[], maxWidth: number): Composer {
  const src = host.map.getCanvas();
  const css = { w: src.clientWidth || src.width, h: src.clientHeight || src.height };
  const { w, h: mapH } = outputSize(src.width, src.height, maxWidth);
  const out = document.createElement('canvas');
  const tmp = document.createElement('canvas');
  const legend = host.legend();
  const measureCtx = out.getContext('2d');
  if (!measureCtx) throw new Error('No se pudo crear el lienzo.');
  const layout: Layout = computeLayout(measureCtx, w, infos, legend);
  out.width = w;
  out.height = layout.topH + mapH + layout.botH;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('No se pudo crear el lienzo.');
  const project = (lat: number, lon: number) => {
    const p = host.map.project([lon, lat]);
    if (p.x < 0 || p.y < 0 || p.x > css.w || p.y > css.h) return null;
    return { x: (p.x / css.w) * w, y: (p.y / css.h) * mapH };
  };
  return {
    out,
    w: out.width,
    h: out.height,
    render: async (info) => {
      await grabMap(host.map, tmp);
      drawFrame(ctx, { w, mapImage: tmp, mapH, layout, info, legend, project });
    },
  };
}

const toBlob = (c: HTMLCanvasElement, type: string, q?: number) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('No se pudo crear el archivo.'))), type, q));

/** PNG del cuadro que se está mostrando. */
export async function exportPng(host: ExportHost): Promise<ExportResult> {
  const info = host.frameInfo(host.date);
  const c = makeComposer(host, [info], IMAGE_MAX_WIDTH);
  await c.render(info);
  return { blob: await toBlob(c.out, 'image/png'), mime: 'image/png', ext: 'png', frames: 1, width: c.w, height: c.h };
}

/** Formatos que este navegador puede grabar, en orden de preferencia (MP4 si hay, que es lo que mejor abre WhatsApp). */
export function pickVideoMime(): { mime: string; ext: string } | null {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return null;
  const cands: [string, string][] = [
    ['video/mp4;codecs=avc1.42E01E', 'mp4'],
    ['video/mp4', 'mp4'],
    ['video/webm;codecs=vp9', 'webm'],
    ['video/webm;codecs=vp8', 'webm'],
    ['video/webm', 'webm'],
  ];
  for (const [mime, ext] of cands) if (MediaRecorder.isTypeSupported(mime)) return { mime, ext };
  return null;
}
export const canRecordVideo = (): boolean => typeof HTMLCanvasElement !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype && pickVideoMime() !== null;

async function withFrames<T>(host: ExportHost, dates: readonly string[], opt: ExportOptions, body: (infos: FrameInfo[], step: (i: number) => Promise<FrameInfo>) => Promise<T>): Promise<T> {
  const infos = dates.map((d) => host.frameInfo(d));
  const release = await keepAwake();
  try {
    return await body(infos, async (i) => {
      check(opt.signal);
      await host.setFrame(dates[i] as string);
      check(opt.signal);
      return infos[i] as FrameInfo;
    });
  } finally {
    release();
    await host.setFrame(host.date).catch(() => undefined);
  }
}

/** Video del rango (un cuadro por cada fecha de ▶, sin saltear), grabado en tiempo real con MediaRecorder. */
export async function exportVideo(host: ExportHost, opt: ExportOptions = {}): Promise<ExportResult> {
  const fmt = pickVideoMime();
  if (!fmt) throw new Error('Este navegador no puede grabar video. Probá con la imagen o el GIF.');
  const dates = planFrames(host.range);
  const speed = opt.speedMs ?? 1500;
  return withFrames(host, dates, opt, async (infos, step) => {
    const c = makeComposer(host, infos, VIDEO_MAX_WIDTH);
    // Se graba un segundo lienzo: el cuadro siguiente se arma aparte y entra justo cuando al anterior se le cumple el tiempo.
    const live = document.createElement('canvas');
    live.width = c.w;
    live.height = c.h;
    const lx = live.getContext('2d');
    if (!lx) throw new Error('No se pudo crear el lienzo.');
    const stream = live.captureStream(0);
    const track = stream.getVideoTracks()[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
    // Chrome solo entrega un cuadro si el lienzo se volvió a dibujar: sin esto las pausas (y el final) se pierden del video.
    const push = () => {
      lx.drawImage(live, 0, 0);
      track?.requestFrame?.();
    };
    const rec = new MediaRecorder(stream, { mimeType: fmt.mime, videoBitsPerSecond: videoBitrate(durationMs(dates.length, speed)) });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    const stopped = new Promise<void>((res) => { rec.onstop = () => res(); });
    const hold = holdMs(speed);
    // Cuadros continuos durante las pausas: sin ellos algunos reproductores cortan el video al llegar al último cuadro.
    let beat: ReturnType<typeof setInterval> | undefined;
    try {
      let shownAt = 0;
      for (let i = 0; i < dates.length; i++) {
        await c.render(await step(i));
        if (i > 0) await sleep(Math.max(0, shownAt + hold.each - performance.now()), opt.signal);
        lx.drawImage(c.out, 0, 0);
        if (i === 0) {
          rec.start();
          beat = setInterval(push, 100);
        }
        push();
        shownAt = performance.now();
        opt.onProgress?.(i + 1, dates.length);
      }
      await sleep(hold.last, opt.signal);
    } finally {
      clearInterval(beat);
      if (rec.state !== 'inactive') rec.stop();
      else stream.getTracks().forEach((t) => t.stop());
    }
    await stopped;
    stream.getTracks().forEach((t) => t.stop());
    const blob = new Blob(chunks, { type: fmt.mime.split(';')[0] });
    if (blob.size === 0) throw new Error('El navegador no pudo grabar el video.');
    return { blob, mime: blob.type, ext: fmt.ext, frames: dates.length, width: c.w, height: c.h };
  });
}

/** GIF animado con todas las fechas. Desde el segundo cuadro solo se guardan los píxeles que cambian; en rangos largos, más chico. */
export async function exportGif(host: ExportHost, opt: ExportOptions = {}): Promise<ExportResult> {
  const { GIFEncoder, quantize, applyPalette } = await import('gifenc');
  const dates = planFrames(host.range);
  const { maxWidth, colors } = gifSettings(dates.length);
  return withFrames(host, dates, opt, async (infos, step) => {
    const c = makeComposer(host, infos, maxWidth);
    const ctx = c.out.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('No se pudo crear el lienzo.');
    const gif = GIFEncoder();
    const hold = holdMs(opt.speedMs ?? 1500);
    let prev: Uint32Array | null = null;
    for (let i = 0; i < dates.length; i++) {
      await c.render(await step(i));
      const { data } = ctx.getImageData(0, 0, c.w, c.h);
      const palette = quantize(data, colors - 1, { format: 'rgb444' });
      const index = applyPalette(data, palette, 'rgb444');
      const pixels = new Uint32Array(data.buffer);
      const delay = i === dates.length - 1 ? hold.last : hold.each;
      if (prev) {
        const clear = palette.length;
        palette.push([0, 0, 0]);
        for (let p = 0; p < pixels.length; p++) if (pixels[p] === prev[p]) index[p] = clear;
        gif.writeFrame(index, c.w, c.h, { palette, delay, transparent: true, transparentIndex: clear, dispose: 1 });
      } else gif.writeFrame(index, c.w, c.h, { palette, delay, dispose: 1 });
      prev = pixels;
      opt.onProgress?.(i + 1, dates.length);
      await tick();
    }
    gif.finish();
    const blob = new Blob([gif.bytes() as BlobPart], { type: 'image/gif' });
    return { blob, mime: 'image/gif', ext: 'gif', frames: dates.length, width: c.w, height: c.h };
  });
}
