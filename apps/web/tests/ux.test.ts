import { describe, expect, it } from 'vitest';
import { TOUR_KEY, TOUR_STEPS, TOUR_VERSION, hasSeenTour, markTourSeen, shouldAutoStart } from '../lib/ux/tour';
import { SHARE_DISCLAIMER, buildShareLink, buildShareMessage, exportFileName, whatsappUrl } from '../lib/share/text';
import { GIF_MAX_FRAMES, VIDEO_MAX_FRAMES, holdMs, outputSize, planFrames } from '../lib/share/frames';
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
      expect(planFrames(r, 500)).toEqual(playbackDates(r));
    }
  });
  it('un solo día da un cuadro', () => {
    expect(planFrames({ from: '2026-03-01', to: '2026-03-01' }, 40)).toEqual(['2026-03-01']);
  });
  it('si hay demasiados cuadros, se reparten con la primera y la última', () => {
    const r = { from: '2026-01-01', to: '2026-12-31' };
    const all = playbackDates(r);
    expect(all.length).toBeGreaterThan(40);
    const f = planFrames(r, 40);
    expect(f.length).toBeLessThanOrEqual(40);
    expect(f[0]).toBe(all[0]);
    expect(f[f.length - 1]).toBe(all[all.length - 1]);
    expect([...f].sort()).toEqual(f);
    expect(new Set(f).size).toBe(f.length);
    for (const d of f) expect(all).toContain(d);
  });
  it('los topes de video y GIF son los acordados', () => {
    expect(VIDEO_MAX_FRAMES).toBeLessThanOrEqual(60);
    expect(GIF_MAX_FRAMES).toBeLessThanOrEqual(60);
  });
  it('el tamaño de salida es par y nunca se agranda', () => {
    expect(outputSize(1440, 900, 720)).toEqual({ w: 720, h: 450 });
    expect(outputSize(390, 801, 720)).toEqual({ w: 390, h: 802 });
    expect(outputSize(1000, 1001, 640).w % 2).toBe(0);
  });
  it('cada cuadro dura más cuando hay pocos', () => {
    expect(holdMs(4).each).toBeGreaterThan(holdMs(30).each);
    expect(holdMs(4).last).toBeGreaterThan(holdMs(4).each);
    // El último cuadro se queda unos segundos: el video/GIF no se corta de golpe al llegar al final.
    expect(holdMs(4).last).toBeGreaterThanOrEqual(3000);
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
