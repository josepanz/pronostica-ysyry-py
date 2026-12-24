import type { DateRange } from '../citizen/range';
import { longDate } from '../citizen/simple';
import { fullDate } from '../history/level';
import { diffDays } from '../scenarios/trend';
import { SHARE_BRAND, SHARE_DISCLAIMER } from './text';

export type PlaceTone = 'safe' | 'near' | 'likely' | 'unknown';

export interface FramePlace {
  lat: number;
  lon: number;
  name: string;
  tone: PlaceTone;
  symbol: string;
  /** «Es probable que el agua llegue» (respuesta del lugar para ese cuadro). */
  verdict: string;
}
export interface LegendItem {
  /** Color del cuadrito (CSS) y si es relleno, rayado o línea. */
  color: string;
  kind: 'fill' | 'hatch' | 'line';
  label: string;
}
/** Todo lo que cambia de un cuadro a otro. */
export interface FrameInfo {
  range: DateRange;
  date: string;
  /** «río en Asunción 4,10 m (entre 3,9 y 4,3)» o null si no hay nivel para esa fecha. */
  levelText: string | null;
  /** «medido (DMH)», «perspectiva», … */
  tag: string | null;
  /** Escenario elegido si no es el más probable: «caso pesimista razonable (1 de cada 10)». Va en la cabecera de cada cuadro. */
  scenarioLabel?: string | null;
  /** Aviso «menos confiable» de la fecha del cuadro: va en la cabecera. */
  lowConfidence?: string | null;
  places: FramePlace[];
  /** Aviso extra del cuadro (p. ej. zona con estimación más incierta): va junto al aviso general. */
  warning?: string | null;
  /** Cabecera propia (p. ej. «cota hipotética»: no hay fechas ni barra de avance). */
  title?: string;
  subtitle?: string;
}

export const ATTRIBUTION_LINE = 'Mapa base © OpenStreetMap contributors (OpenFreeMap) · relieve FABDEM (Copernicus GLO-30 sin edificios ni árboles, CC BY-NC-SA 4.0; Univ. de Bristol/Fathom) © DLR/Airbus, ESA · Lluvia: Open-Meteo (CC BY 4.0)';
export const FOOTER_DISCLAIMER = `${SHARE_DISCLAIMER} — ${SHARE_BRAND}`;

const withYear = (d: string) => `${longDate(d)} de ${d.slice(0, 4)}`;

/** Título de la cabecera: el mismo texto que la cabecera de la pantalla. */
export function headerTitle(range: DateRange): string {
  return diffDays(range.from, range.to) <= 0 ? `Simulación del ${fullDate(range.from)}` : `Simulación del ${fullDate(range.from)} al ${fullDate(range.to)}`;
}
/** «Mostrando: miércoles 5 de marzo de 2026 — río en Asunción 4,10 m (medido (DMH))». */
export function headerSubtitle(i: Pick<FrameInfo, 'date' | 'levelText' | 'tag'> & { scenarioLabel?: string | null; lowConfidence?: string | null }): string {
  return `Mostrando: ${withYear(i.date)}${i.levelText ? ` — ${i.levelText}` : ' — sin nivel para esa fecha'}${i.tag ? ` (${i.tag})` : ''}${i.scenarioLabel ? ` · Escenario: ${i.scenarioLabel}` : ''}${i.lowConfidence ? ` · ⚠ ${i.lowConfidence}` : ''}`;
}
export const frameTitle = (i: FrameInfo): string => i.title ?? headerTitle(i.range);
export const frameSubtitle = (i: FrameInfo): string => i.subtitle ?? headerSubtitle(i);
/** Avance 0–1 dentro del rango (1 si el rango es de un día). */
export function progressOf(i: Pick<FrameInfo, 'range' | 'date'>): number {
  const span = diffDays(i.range.from, i.range.to);
  return span <= 0 ? 1 : Math.max(0, Math.min(1, diffDays(i.range.from, i.date) / span));
}

/** Parte `text` en líneas de ancho ≤ `maxW` según `measure` (palabras largas se dejan enteras). */
export function wrapText(text: string, maxW: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  let line = '';
  for (const w of text.split(/\s+/).filter(Boolean)) {
    const t = line ? `${line} ${w}` : w;
    if (line && measure(t) > maxW) {
      out.push(line);
      line = w;
    } else line = t;
  }
  if (line) out.push(line);
  return out.length ? out : [''];
}

export const TONE_FILL: Record<PlaceTone, { bg: string; fg: string }> = {
  safe: { bg: '#17663a', fg: '#ffffff' },
  near: { bg: '#f2b705', fg: '#1b1300' },
  likely: { bg: '#a31d1d', fg: '#ffffff' },
  unknown: { bg: '#44596b', fg: '#ffffff' },
};

interface Sizes {
  font: number;
  pad: number;
  line: number;
}
const sizesFor = (w: number): Sizes => {
  const font = Math.max(12, Math.round(w / 50));
  return { font, pad: Math.round(font * 0.9), line: Math.round(font * 1.4) };
};

export interface Layout {
  topH: number;
  botH: number;
}

/** Texto que va debajo del mapa en un cuadro: leyenda, respuestas por lugar, aviso y atribución. */
function bottomBlocks(i: FrameInfo, legend: readonly LegendItem[]) {
  return {
    legend,
    verdicts: i.places.filter((p) => p.verdict).map((p) => `${p.symbol} ${p.name}: ${p.verdict}`),
  };
}

/** Alto de las franjas de arriba y abajo para el cuadro MÁS exigente de la lista (todos los cuadros comparten tamaño). */
export function computeLayout(ctx: CanvasRenderingContext2D, w: number, infos: readonly FrameInfo[], legend: readonly LegendItem[]): Layout {
  const s = sizesFor(w);
  const inner = w - s.pad * 2;
  let topH = 0;
  let botH = 0;
  ctx.save();
  for (const i of infos) {
    ctx.font = `700 ${s.font}px system-ui, sans-serif`;
    const t = wrapText(frameTitle(i), inner, (x) => ctx.measureText(x).width).length;
    ctx.font = `${s.font}px system-ui, sans-serif`;
    const sub = wrapText(frameSubtitle(i), inner, (x) => ctx.measureText(x).width).length;
    topH = Math.max(topH, s.pad * 2 + (t + sub) * s.line + s.font * 1.2);
    const b = bottomBlocks(i, legend);
    ctx.font = `${s.font}px system-ui, sans-serif`;
    let n = 0;
    for (const l of b.legend) n += wrapText(l.label, inner - s.font * 2, (x) => ctx.measureText(x).width).length;
    for (const v of b.verdicts) n += wrapText(v, inner, (x) => ctx.measureText(x).width).length;
    ctx.font = `700 ${s.font}px system-ui, sans-serif`;
    if (i.warning) n += wrapText(i.warning, inner, (x) => ctx.measureText(x).width).length;
    n += wrapText(FOOTER_DISCLAIMER, inner, (x) => ctx.measureText(x).width).length;
    ctx.font = `${Math.round(s.font * 0.82)}px system-ui, sans-serif`;
    n += wrapText(ATTRIBUTION_LINE, inner, (x) => ctx.measureText(x).width).length * 0.85;
    botH = Math.max(botH, s.pad * 2 + n * s.line);
  }
  ctx.restore();
  return { topH: Math.ceil(topH), botH: Math.ceil(botH) };
}

function hatch(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, size, size);
  ctx.clip();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.5, size / 7);
  for (let k = -size; k < size * 2; k += size / 2.5) {
    ctx.beginPath();
    ctx.moveTo(x + k, y + size);
    ctx.lineTo(x + k + size, y);
    ctx.stroke();
  }
  ctx.restore();
}

export interface DrawOptions {
  w: number;
  /** Mapa ya capturado (canvas 2D con los píxeles del mapa en ese cuadro). */
  mapImage: CanvasImageSource;
  mapH: number;
  layout: Layout;
  info: FrameInfo;
  legend: readonly LegendItem[];
  /** Posición en píxeles del mapa de salida (0..w, 0..mapH) de cada lugar; null si queda fuera de la vista. */
  project: (lat: number, lon: number) => { x: number; y: number } | null;
}

/** Dibuja un cuadro completo: cabecera, mapa, marcadores, leyenda, respuestas, aviso y atribución. */
export function drawFrame(ctx: CanvasRenderingContext2D, o: DrawOptions): void {
  const { w, mapH, layout, info, legend } = o;
  const s = sizesFor(w);
  const inner = w - s.pad * 2;
  const H = layout.topH + mapH + layout.botH;
  const ink = '#0b2236';
  const measure = (x: string) => ctx.measureText(x).width;
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, H);
  ctx.textBaseline = 'alphabetic';

  // Cabecera
  let y = s.pad;
  ctx.fillStyle = ink;
  ctx.font = `700 ${s.font}px system-ui, sans-serif`;
  for (const l of wrapText(frameTitle(info), inner, measure)) {
    y += s.line;
    ctx.fillText(l, s.pad, y - s.font * 0.3);
  }
  ctx.font = `${s.font}px system-ui, sans-serif`;
  for (const l of wrapText(frameSubtitle(info), inner, measure)) {
    y += s.line;
    ctx.fillText(l, s.pad, y - s.font * 0.3);
  }
  // Barra de avance con los extremos del rango
  const barY = layout.topH - s.pad - s.font * 0.5;
  const multi = info.title === undefined && diffDays(info.range.from, info.range.to) > 0;
  if (multi) {
    ctx.fillStyle = '#cfe0e6';
    ctx.fillRect(s.pad, barY, inner, Math.max(4, s.font * 0.4));
    ctx.fillStyle = '#0b5394';
    ctx.fillRect(s.pad, barY, inner * progressOf(info), Math.max(4, s.font * 0.4));
  }

  // Mapa y marcadores
  ctx.drawImage(o.mapImage, 0, layout.topH, w, mapH);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, layout.topH, w, mapH);
  ctx.clip();
  const r = Math.max(10, s.font * 0.85);
  for (const p of info.places) {
    const pt = o.project(p.lat, p.lon);
    if (!pt) continue;
    const cx = pt.x;
    const cy = layout.topH + pt.y;
    const c = TONE_FILL[p.tone];
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = c.bg;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = c.fg;
    ctx.font = `700 ${Math.round(r * 1.2)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(p.symbol, cx, cy + r * 0.42);
    ctx.textAlign = 'left';
    if (info.places.length <= 3) {
      ctx.font = `700 ${s.font}px system-ui, sans-serif`;
      const label = p.name;
      const tw = measure(label);
      const lx = Math.min(w - tw - 8, cx + r + 4);
      ctx.fillStyle = 'rgba(255,255,255,.92)';
      ctx.fillRect(lx - 3, cy - s.font * 0.85, tw + 6, s.font * 1.3);
      ctx.fillStyle = ink;
      ctx.fillText(label, lx, cy + s.font * 0.25);
    }
  }
  ctx.restore();

  // Pie: leyenda, respuestas, aviso y atribución
  y = layout.topH + mapH + s.pad;
  ctx.font = `${s.font}px system-ui, sans-serif`;
  for (const item of legend) {
    const sw = s.font;
    const lines = wrapText(item.label, inner - sw * 1.6, measure);
    const top = y + (s.line - sw) / 2;
    if (item.kind === 'hatch') hatch(ctx, s.pad, top, sw, item.color);
    else if (item.kind === 'line') {
      ctx.fillStyle = item.color;
      ctx.fillRect(s.pad, top + sw * 0.4, sw, Math.max(3, sw * 0.25));
    } else {
      ctx.fillStyle = item.color;
      ctx.fillRect(s.pad, top, sw, sw);
      ctx.strokeStyle = '#587084';
      ctx.lineWidth = 1;
      ctx.strokeRect(s.pad + 0.5, top + 0.5, sw - 1, sw - 1);
    }
    ctx.fillStyle = ink;
    for (const l of lines) {
      y += s.line;
      ctx.fillText(l, s.pad + sw * 1.6, y - s.font * 0.3);
    }
  }
  for (const v of bottomBlocks(info, legend).verdicts) {
    ctx.fillStyle = ink;
    ctx.font = `700 ${s.font}px system-ui, sans-serif`;
    for (const l of wrapText(v, inner, measure)) {
      y += s.line;
      ctx.fillText(l, s.pad, y - s.font * 0.3);
    }
  }
  ctx.fillStyle = '#8f2d07';
  ctx.font = `700 ${s.font}px system-ui, sans-serif`;
  for (const l of [...(info.warning ? wrapText(info.warning, inner, measure) : []), ...wrapText(FOOTER_DISCLAIMER, inner, measure)]) {
    y += s.line;
    ctx.fillText(l, s.pad, y - s.font * 0.3);
  }
  ctx.fillStyle = '#44596b';
  const small = Math.round(s.font * 0.82);
  ctx.font = `${small}px system-ui, sans-serif`;
  for (const l of wrapText(ATTRIBUTION_LINE, inner, measure)) {
    y += s.line * 0.85;
    ctx.fillText(l, s.pad, y - small * 0.3);
  }
  ctx.restore();
}
