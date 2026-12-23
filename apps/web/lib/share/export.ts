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
import { GIF_MAX_FRAMES, GIF_MAX_WIDTH, IMAGE_MAX_WIDTH, VIDEO_MAX_FRAMES, VIDEO_MAX_WIDTH, holdMs, outputSize, planFrames } from './frames';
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
  try {
    return await body(infos, async (i) => {
      check(opt.signal);
      await host.setFrame(dates[i] as string);
      check(opt.signal);
      return infos[i] as FrameInfo;
    });
  } finally {
    await host.setFrame(host.date).catch(() => undefined);
  }
}

/** Video corto del rango (un cuadro por fecha de ▶), grabado en tiempo real con MediaRecorder. */
export async function exportVideo(host: ExportHost, opt: ExportOptions = {}): Promise<ExportResult> {
  const fmt = pickVideoMime();
  if (!fmt) throw new Error('Este navegador no puede grabar video. Probá con la imagen o el GIF.');
  const dates = planFrames(host.range, VIDEO_MAX_FRAMES);
  return withFrames(host, dates, opt, async (infos, step) => {
    const c = makeComposer(host, infos, VIDEO_MAX_WIDTH);
    const stream = c.out.captureStream(0);
    const track = stream.getVideoTracks()[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
    const push = () => track?.requestFrame?.();
    const rec = new MediaRecorder(stream, { mimeType: fmt.mime, videoBitsPerSecond: 1_500_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    const stopped = new Promise<void>((res) => { rec.onstop = () => res(); });
    rec.start();
    const hold = holdMs(dates.length);
    try {
      for (let i = 0; i < dates.length; i++) {
        await c.render(await step(i));
        push();
        opt.onProgress?.(i + 1, dates.length);
        // Cuadros continuos durante la pausa: sin ellos algunos reproductores cortan el video al llegar al último cuadro.
        const until = Date.now() + (i === dates.length - 1 ? hold.last : hold.each);
        while (Date.now() < until) {
          await sleep(Math.min(100, Math.max(0, until - Date.now())), opt.signal);
          push();
        }
      }
    } finally {
      if (rec.state !== 'inactive') rec.stop();
      stream.getTracks().forEach((t) => t.stop());
    }
    await stopped;
    const blob = new Blob(chunks, { type: fmt.mime.split(';')[0] });
    if (blob.size === 0) throw new Error('El navegador no pudo grabar el video.');
    return { blob, mime: blob.type, ext: fmt.ext, frames: dates.length, width: c.w, height: c.h };
  });
}

/** GIF animado (≤ 40 cuadros, ≤ 640 px de ancho). */
export async function exportGif(host: ExportHost, opt: ExportOptions = {}): Promise<ExportResult> {
  const { GIFEncoder, quantize, applyPalette } = await import('gifenc');
  const dates = planFrames(host.range, GIF_MAX_FRAMES);
  return withFrames(host, dates, opt, async (infos, step) => {
    const c = makeComposer(host, infos, GIF_MAX_WIDTH);
    const ctx = c.out.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('No se pudo crear el lienzo.');
    const gif = GIFEncoder();
    const hold = holdMs(dates.length);
    for (let i = 0; i < dates.length; i++) {
      await c.render(await step(i));
      const { data } = ctx.getImageData(0, 0, c.w, c.h);
      const palette = quantize(data, 128, { format: 'rgb444' });
      const index = applyPalette(data, palette, 'rgb444');
      gif.writeFrame(index, c.w, c.h, { palette, delay: i === dates.length - 1 ? hold.last : hold.each });
      opt.onProgress?.(i + 1, dates.length);
      await tick();
    }
    gif.finish();
    const blob = new Blob([gif.bytes() as BlobPart], { type: 'image/gif' });
    return { blob, mime: 'image/gif', ext: 'gif', frames: dates.length, width: c.w, height: c.h };
  });
}
