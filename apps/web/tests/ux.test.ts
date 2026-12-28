import { describe, expect, it } from 'vitest';
import { TOUR_KEY, TOUR_STEPS, TOUR_VERSION, hasSeenTour, markTourSeen, shouldAutoStart } from '../lib/ux/tour';
import { SHARE_DISCLAIMER, buildShareLink, buildShareMessage, exportFileName, whatsappUrl } from '../lib/share/text';
import { GIF_LIMIT_BYTES, LONG_EXPORT_MS, VIDEO_LIMIT_BYTES, VIDEO_MAX_BITRATE, durationMs, formatDuration, formatMB, gifBytes, gifSettings, holdMs, outputSize, planFrames, shortenRange, videoBitrate, videoBytes } from '../lib/share/frames';
import { DEFAULT_SPEED, SPEEDS, parseSpeed, speedMs } from '../lib/ux/speed';
import { addDays } from '../lib/scenarios/trend';
import { playbackDates } from '../lib/citizen/range';
import { ATTRIBUTION_LINE, FOOTER_DISCLAIMER, frameSubtitle, frameTitle, headerSubtitle, headerTitle, progressOf, wrapText, type FrameInfo } from '../lib/share/overlay';

function memStorage(initial: Record<string, string> = {}) {
  const m = new Map(Object.entries(initial));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), raw: m };
}

describe('guía paso a paso: persistencia por navegador', () => {
  it('arranca sola la primera vez y no después de verla', () => {
    const st = memStorage();
    expect(shouldAutoStart(st, 'ciudadano', '')).toBe(true);
    expect(markTourSeen(st, 'ciudadano')).toBe(true);
    expect(hasSeenTour(st, 'ciudadano')).toBe(true);
    expect(shouldAutoStart(st, 'ciudadano', '')).toBe(false);
  });
  it('cada pantalla lleva su propia marca', () => {
    const st = memStorage();
    markTourSeen(st, 'ciudadano');
    expect(shouldAutoStart(st, 'escenarios', '')).toBe(true);
    markTourSeen(st, 'escenarios');
    expect(JSON.parse(st.raw.get(TOUR_KEY) ?? '{}')).toEqual({ v: TOUR_VERSION, seen: { ciudadano: true, escenarios: true } });
  });
  it('?guia=1 la fuerza y ?guia=0 la apaga', () => {
    const st = memStorage();
    markTourSeen(st, 'ciudadano');
    expect(shouldAutoStart(st, 'ciudadano', '?lat=1&guia=1')).toBe(true);
    expect(shouldAutoStart(memStorage(), 'ciudadano', '?guia=0')).toBe(false);
  });
  it('una versión anterior o un valor roto cuentan como «no vista»', () => {
    expect(shouldAutoStart(memStorage({ [TOUR_KEY]: JSON.stringify({ v: TOUR_VERSION - 1, seen: { ciudadano: true } }) }), 'ciudadano', '')).toBe(true);
    expect(shouldAutoStart(memStorage({ [TOUR_KEY]: '{no es json' }), 'ciudadano', '')).toBe(true);
    expect(shouldAutoStart(memStorage({ [TOUR_KEY]: 'null' }), 'ciudadano', '')).toBe(true);
    expect(shouldAutoStart(memStorage({ [TOUR_KEY]: JSON.stringify({ v: TOUR_VERSION, seen: { ciudadano: 'sí' } }) }), 'ciudadano', '')).toBe(true);
  });
  it('sin almacenamiento (modo privado) no rompe', () => {
    expect(shouldAutoStart(null, 'ciudadano', '')).toBe(true);
    expect(markTourSeen(null, 'ciudadano')).toBe(false);
    const full = { getItem: () => null, setItem: () => { throw new Error('QuotaExceeded'); } };
    expect(markTourSeen(full, 'ciudadano')).toBe(false);
  });
  it('los pasos tienen texto y un destino único', () => {
    expect(TOUR_STEPS.ciudadano.length).toBeGreaterThanOrEqual(4);
    expect(TOUR_STEPS.ciudadano.length).toBeLessThanOrEqual(6);
    for (const steps of Object.values(TOUR_STEPS)) {
      expect(new Set(steps.map((s) => s.target)).size).toBe(steps.length);
      for (const s of steps) expect(s.title && s.body).toBeTruthy();
    }
  });
});

describe('texto y enlace para compartir', () => {
  const msg = buildShareMessage({ emoji: '🟡', who: 'Mi casa: ', head: 'Podría llegar el agua', when: 'para el 5 de marzo', url: 'https://x.test/me-llega-el-agua/?lat=-25.28&lon=-57.63' });
  it('lleva la respuesta, el aviso de no oficial y el enlace', () => {
    expect(msg).toContain('🟡 Mi casa: Podría llegar el agua (para el 5 de marzo).');
    expect(msg).toMatch(/EXPERIMENTAL, no oficial, puede fallar/);
    expect(msg).toMatch(/DMH.*SEN/);
    expect(msg.endsWith('?lat=-25.28&lon=-57.63')).toBe(true);
  });
  it('el enlace de WhatsApp codifica todo el mensaje', () => {
    const u = whatsappUrl(msg);
    expect(u.startsWith('https://wa.me/?text=')).toBe(true);
    expect(decodeURIComponent(u.slice('https://wa.me/?text='.length))).toBe(msg);
  });
  it('arma el enlace con y sin consulta', () => {
    expect(buildShareLink('https://x.test', '/a/', 'lat=1&hasta=2026-03-01')).toBe('https://x.test/a/?lat=1&hasta=2026-03-01');
    expect(buildShareLink('https://x.test', '/a/', '')).toBe('https://x.test/a/');
  });
  it('nombra el archivo con las fechas', () => {
    expect(exportFileName({ from: '2026-03-01', to: '2026-03-08' }, 'mp4')).toBe('simulacion-2026-03-01_2026-03-08.mp4');
    expect(exportFileName({ from: '2026-03-01', to: '2026-03-01' }, 'png')).toBe('simulacion-2026-03-01.png');
  });
});

describe('plan de cuadros de la exportación', () => {
  it('son exactamente las fechas que recorre ▶', () => {
    for (const r of [{ from: '2026-03-01', to: '2026-03-06' }, { from: '2026-01-01', to: '2026-01-21' }, { from: '2026-01-01', to: '2026-06-01' }, { from: '1983-05-19', to: '1983-06-08' }]) {
      expect(planFrames(r)).toEqual(playbackDates(r));
    }
  });
  it('un solo día da un cuadro', () => {
    expect(planFrames({ from: '2026-03-01', to: '2026-03-01' })).toEqual(['2026-03-01']);
  });
  it('todos los días, sin saltear: 90 días y un año entero', () => {
    for (const days of [90, 366]) {
      const r = { from: '2027-01-01', to: addDays('2027-01-01', days - 1) };
      const f = planFrames(r);
      expect(f).toHaveLength(days);
      expect(f.every((d, i) => d === addDays(r.from, i))).toBe(true);
    }
    expect(planFrames({ from: '2027-01-01', to: addDays('2027-01-01', 366) })).toHaveLength(367);
  });
  it('más de un año (366 días): de a un mes', () => {
    const f = planFrames({ from: '2025-01-15', to: '2026-03-15' });
    expect(f).toHaveLength(15);
    expect(f.slice(0, 3)).toEqual(['2025-01-15', '2025-02-15', '2025-03-15']);
  });
  it('el tamaño de salida es par y nunca se agranda', () => {
    expect(outputSize(1440, 900, 720)).toEqual({ w: 720, h: 450 });
    expect(outputSize(390, 801, 720)).toEqual({ w: 390, h: 802 });
    expect(outputSize(1000, 1001, 640).w % 2).toBe(0);
  });
  it('cada cuadro dura lo que dice la velocidad elegida y el último 4 s', () => {
    expect(SPEEDS.map((s) => s.ms)).toEqual([2500, 1500, 800]);
    expect(speedMs(DEFAULT_SPEED)).toBe(1500);
    expect(parseSpeed('rapida')).toBe('rapida');
    expect(parseSpeed('turbo')).toBe('normal');
    expect(parseSpeed(null)).toBe('normal');
    for (const s of SPEEDS) expect(holdMs(s.ms)).toEqual({ each: s.ms, last: 4000 });
    expect(durationMs(90, 1500)).toBe(89 * 1500 + 4000);
    expect(formatDuration(durationMs(90, 1500))).toBe('2 min 18 s');
    expect(formatDuration(23_500)).toBe('24 s');
    expect(formatMB(4_406_250)).toBe('4,4 MB');
  });
  it('bitrate según duración: los videos largos entran en WhatsApp', () => {
    expect(videoBitrate(durationMs(14, 1500))).toBe(VIDEO_MAX_BITRATE);
    expect(videoBitrate(137_500)).toBe(Math.round((14_000_000 * 8) / 137.5));
    for (const n of [14, 30, 90, 367, 470]) for (const s of SPEEDS) expect(videoBytes(durationMs(n, s.ms))).toBeLessThan(VIDEO_LIMIT_BYTES);
  });
  it('GIF: más chico y con menos colores en rangos largos, y 90 días entran', () => {
    expect(gifSettings(14)).toEqual({ maxWidth: 640, colors: 128 });
    expect(gifSettings(366).maxWidth).toBeLessThan(gifSettings(90).maxWidth);
    expect(gifSettings(366).colors).toBeLessThan(gifSettings(14).colors);
    expect(gifBytes(90, gifSettings(90).maxWidth, 900)).toBeLessThan(GIF_LIMIT_BYTES);
    expect(gifBytes(30, 640, 900)).toBeGreaterThan(gifBytes(14, 640, 900));
  });
  it('ofrece acortar solo si pasa de unos 2 minutos, sin cambiar «hasta»', () => {
    expect(shortenRange({ from: '2027-01-01', to: '2027-01-30' }, 1500)).toBeNull();
    const r = shortenRange({ from: '2027-01-01', to: '2027-03-31' }, 1500);
    expect(r?.to).toBe('2027-03-31');
    if (!r) throw new Error('x');
    expect(durationMs(planFrames(r).length, 1500)).toBeLessThanOrEqual(LONG_EXPORT_MS);
    const long = shortenRange({ from: '1910-01-01', to: '2026-12-01' }, 1500);
    if (!long) throw new Error('x');
    expect(durationMs(planFrames(long).length, 1500)).toBeLessThanOrEqual(LONG_EXPORT_MS);
  });
});

describe('texto de la cabecera y el pie de la imagen', () => {
  const info: FrameInfo = { range: { from: '2026-03-01', to: '2026-03-11' }, date: '2026-03-06', levelText: 'río en Asunción 4,10 m', tag: 'medido (DMH)', places: [] };
  it('cabecera: del … al …, fecha mostrada, nivel y fuente', () => {
    expect(headerTitle(info.range)).toBe('Simulación del 1 de marzo de 2026 al 11 de marzo de 2026');
    expect(headerSubtitle(info)).toMatch(/^Mostrando: .*6 de marzo de 2026 — río en Asunción 4,10 m \(medido \(DMH\)\)$/);
    expect(headerTitle({ from: '2026-03-01', to: '2026-03-01' })).toBe('Simulación del 1 de marzo de 2026');
  });
  it('el escenario elegido aparece en la cabecera de cada cuadro y en el texto compartido', () => {
    const pes = { ...info, scenarioLabel: 'caso pesimista razonable (se superaría solo 1 de cada 10 veces)' };
    expect(headerSubtitle(pes)).toContain('Escenario: caso pesimista razonable');
    expect(frameSubtitle(pes)).toContain('Escenario: caso pesimista razonable');
    expect(headerSubtitle(info)).not.toContain('Escenario');
    const m = buildShareMessage({ emoji: '🟡', who: '', head: 'Podría llegar el agua', when: 'para el 5 de marzo', scenario: 'caso pesimista razonable', url: 'https://x.test/' });
    expect(m).toContain('(para el 5 de marzo), caso pesimista razonable.');
    expect(buildShareMessage({ emoji: '🟡', who: '', head: 'h', when: 'w', url: 'u' })).not.toContain('pesimista');
  });
  it('sin nivel lo dice y no inventa', () => {
    expect(headerSubtitle({ ...info, levelText: null, tag: null })).toMatch(/sin nivel para esa fecha$/);
  });
  it('cabecera propia (cota hipotética) reemplaza a las fechas', () => {
    const c = { ...info, title: 'Cota hipotética de 60,00 m', subtitle: 'no es una fecha' };
    expect(frameTitle(c)).toBe('Cota hipotética de 60,00 m');
    expect(frameSubtitle(c)).toBe('no es una fecha');
  });
  it('avance dentro del rango', () => {
    expect(progressOf(info)).toBe(0.5);
    expect(progressOf({ range: { from: '2026-03-01', to: '2026-03-01' }, date: '2026-03-01' })).toBe(1);
  });
  it('el aviso y la atribución van siempre', () => {
    expect(FOOTER_DISCLAIMER).toContain(SHARE_DISCLAIMER);
    expect(FOOTER_DISCLAIMER).toMatch(/no oficial/);
    expect(FOOTER_DISCLAIMER).toMatch(/Pronostica Ysyry PY/);
    expect(ATTRIBUTION_LINE).toMatch(/OpenStreetMap/);
    expect(ATTRIBUTION_LINE).toMatch(/OpenFreeMap/);
    expect(ATTRIBUTION_LINE).toMatch(/Copernicus/);
  });
  it('wrapText parte por palabras sin pasarse del ancho', () => {
    const measure = (s: string) => s.length * 10;
    const lines = wrapText('uno dos tres cuatro cinco seis', 100, measure);
    for (const l of lines) expect(measure(l)).toBeLessThanOrEqual(100);
    expect(lines.join(' ')).toBe('uno dos tres cuatro cinco seis');
    expect(wrapText('', 100, measure)).toEqual(['']);
    expect(wrapText('palabralarguisima', 50, measure)).toEqual(['palabralarguisima']);
  });
});
