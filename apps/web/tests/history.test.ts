import { describe, expect, it } from 'vitest';
import type { ReconstructedSeries, SarFloodedArea, SarManifest } from '@/lib/contracts';
import { clampRange, matchingQuick, pastQuickRanges, playbackDates, playbackStep, quickRanges, setFrom, setTo, stepLabel, stepNote, addMonths, atajoRange } from '@/lib/citizen/range';
import { parseCitizenQuery, serializeCitizenQuery } from '@/lib/citizen/url';
import { centralVerdict, gapSentence, riverForDate, riverSourceTag, toneTitleFor, worstVerdict, answerForPlace } from '@/lib/citizen/simple';
import { buildHistory, fullDate, NO_DATA_PAST, pastLevel } from '@/lib/history/level';
import { estimateLevel, estimateTag } from '@/lib/scenarios/estimate';
import { sarDateSummary, sarForDate, sarWhen } from '@/lib/sar/retro';
import { sarSentence } from '@/lib/sar/text';

const TODAY = '2026-12-21';
const OBS = [
  { date: '2026-12-19', value: 8.07 },
  { date: '2026-12-20', value: 8.26 },
  { date: '2026-12-21', value: 8.3 },
];
const recon = (rows: ReconstructedSeries['observations']): ReconstructedSeries => ({ observations: rows }) as unknown as ReconstructedSeries;
const H = buildHistory(
  recon([
    ['1983-05-28', 8.8, 'p', 0.186],
    ['1983-05-29', 8.834, 'p', 0.186],
    ['1924-07-27', 2.109, 'i', 0.469],
    ['1975-03-01', 3, 'p', 0.186],
    ['2026-12-18', 7.9, 'p', 0.11], // el proxy no pisa a la DMH
    ['2026-12-19', 8.0, 'p', 0.11],
    ['2026-12-17', 7.7, 'd', null],
    ['2019-05-28', 7.644, 'p', 0.11],
    ['1992-06-05', 8.414, 'p', 0.11],
    ['2014-07-11', 7.464, 'p', 0.11],
  ]),
  OBS,
);

describe('serie histórica', () => {
  it('empieza en la fecha más antigua con dato y termina en la última', () => {
    expect(H?.start).toBe('1924-07-27');
    expect(H?.end).toBe('2026-12-21');
  });
  it('la lectura de la DMH pisa al proxy del mismo día', () => {
    expect(H?.get('2026-12-19')).toEqual({ value: 8.07, quality: 'd', sigma: null });
  });
  it('máximo del año y sin datos', () => {
    expect(H?.peakOfYear(1983)).toMatchObject({ date: '1983-05-29', value: 8.834 });
    expect(H?.peakOfYear(1900)).toBeNull();
    expect(buildHistory(null, [])).toBeNull();
  });
});

describe('nivel de una fecha pasada: reglas de fuente', () => {
  it('medido por la DMH, sin banda', () => {
    const p = pastLevel('2026-12-20', H, OBS);
    expect(p).toMatchObject({ ok: true, source: 'medido', sigma: null, sourceText: 'medido por la DMH' });
    if (p.ok) expect(p.level).toEqual({ central: 8.26, low: 8.26, high: 8.26 });
  });
  it('reconstruido a partir de Puerto Pilcomayo, con ±σ como banda', () => {
    const p = pastLevel('1983-05-29', H, OBS);
    if (!p.ok) throw new Error('x');
    expect(p.source).toBe('reconstruido');
    expect(p.level.low).toBeCloseTo(8.834 - 0.186, 6);
    expect(p.level.high).toBeCloseTo(8.834 + 0.186, 6);
    expect(p.sourceText).toBe('reconstruido a partir de Puerto Pilcomayo (INA), ±0,19 m');
    expect(p.assumption).toMatch(/no es una lectura de la DMH/i);
  });
  it('interpolado y aviso antes de 1980', () => {
    const i = pastLevel('1924-07-27', H, OBS);
    if (!i.ok) throw new Error('x');
    expect(i.source).toBe('interpolado');
    expect(i.cautions.join(' ')).toMatch(/Antes de 1980/);
    const post = pastLevel('2019-05-28', H, OBS);
    if (!post.ok) throw new Error('x');
    expect(post.cautions).toEqual([]);
  });
  it('sin dato: no hay agua que dibujar', () => {
    expect(pastLevel('1950-01-01', H, OBS)).toEqual({ ok: false, reason: NO_DATA_PAST });
    expect(pastLevel('1950-01-01', null, [])).toEqual({ ok: false, reason: NO_DATA_PAST });
  });
  it('sin serie reconstruida igual usa las lecturas de la DMH', () => {
    expect(pastLevel('2026-12-19', null, OBS)).toMatchObject({ ok: true, source: 'medido' });
  });
});

describe('riverForDate con fechas pasadas (mismo ayudante para texto, color y mapa)', () => {
  const base = { today: TODAY, observations: OBS, presets: [], trend: null, history: H };
  it('en pasado: frase en pasado con año y fuente', () => {
    const r = riverForDate({ ...base, date: '1983-05-29' });
    if (!r.ok) throw new Error('x');
    expect(r.source).toBe('reconstruido');
    expect(r.sentence).toMatch(/^El 29 de mayo de 1983, el río en Asunción estaba en torno a 8,83 m \(entre 8,65 y 9,02 m\) \(reconstruido a partir de Puerto Pilcomayo \(INA\), ±0,19 m\)\.$/);
    expect(r.daysAhead).toBeLessThan(0);
    expect(riverSourceTag(r)).toBe('reconstruido');
  });
  it('medido y sin dato', () => {
    expect(riverForDate({ ...base, date: '2026-12-20' })).toMatchObject({ ok: true, source: 'medido' });
    expect(riverForDate({ ...base, date: '1950-02-02' })).toMatchObject({ ok: false, kind: 'nodata' });
  });
  it('hoy (con lectura) sigue siendo «observado»: la lógica de futuro no cambió', () => {
    const r = riverForDate({ ...base, date: TODAY });
    expect(r).toMatchObject({ ok: true, source: 'observado' });
    expect(riverForDate({ ...base, history: null, date: TODAY })).toEqual(r);
  });
  it('misma banda para texto y mapa: la respuesta por lugar usa el nivel reconstruido', () => {
    const gauge = { zero_msnm: 54.04, slope_cm_per_km: { min: 0, max: 5 }, vertical_uncertainty_m: 2.5, port: { lat: -25.2833, lon: -57.6 } } as never;
    const r = riverForDate({ ...base, date: '1983-05-29' });
    const a = answerForPlace(gauge, r, { status: 'ok', connectLevel: 55, elevation: 54 }, -25.3);
    expect(a.tone).toBe('likely'); // 54,04 + 8,83 ≫ 55 m
    if (a.tone === 'unknown') throw new Error('x');
    expect(centralVerdict(a, false, true)).toMatch(/Ese día el agua del río SÍ llegó/);
    expect(worstVerdict(a, true)).toMatch(/habría llegado/);
    expect(gapSentence(-2, true)).toMatch(/superó/);
    expect(toneTitleFor('safe', false, true)).toMatch(/Ese día/);
    expect(centralVerdict(a, false, false)).toMatch(/SÍ llega a este lugar/);
    const dry = answerForPlace(gauge, r, { status: 'ok', connectLevel: 90, elevation: 90 }, -25.3);
    if (dry.tone === 'unknown') throw new Error('x');
    expect(centralVerdict(dry, false, true)).toMatch(/NO llegó/);
  });
});

describe('rango retrospectivo', () => {
  const MIN = H?.start ?? TODAY;
  const MAX = '2027-03-31';
  it('las fechas pueden ir hacia atrás hasta la primera con dato, y cruzar pasado→futuro', () => {
    expect(clampRange({ from: '1800-01-01', to: '2030-01-01' }, MIN, MAX)).toEqual({ from: MIN, to: MAX });
    expect(clampRange({ from: '2026-12-01', to: '2027-01-31' }, MIN, MAX)).toEqual({ from: '2026-12-01', to: '2027-01-31' });
    expect(setFrom({ from: TODAY, to: TODAY }, '1983-05-19', MIN, MAX)).toEqual({ from: '1983-05-19', to: TODAY });
    expect(setTo({ from: '2026-12-10', to: '2026-12-15' }, '2026-12-01', MIN, MAX)).toEqual({ from: '2026-12-01', to: '2026-12-01' });
    // como antes cuando no hay serie: mínimo = hoy
    expect(clampRange({ from: '2026-01-01', to: '2030-01-01' }, TODAY, MAX)).toEqual({ from: TODAY, to: MAX });
  });
  it('atajos del pasado: reglas y límites', () => {
    const q = pastQuickRanges({ today: TODAY, min: MIN, history: H, eventStart: '2026-10-01' });
    const by = Object.fromEntries(q.map((x) => [x.id, x]));
    expect(by['p-1s']).toMatchObject({ from: '2026-12-14', to: TODAY });
    expect(by['p-1m']).toMatchObject({ from: '2026-11-21', to: TODAY });
    expect(by['p-evento']).toMatchObject({ from: '2026-10-01', to: TODAY, label: 'Inicio de la crecida (1 oct)' });
    expect(by['p-pico-1983']).toMatchObject({ from: '1983-05-19', to: '1983-06-08', label: 'Pico 1983' });
    expect(by['p-pico-1992']).toBeDefined();
    expect(by['p-pico-2014']).toBeDefined();
    expect(by['p-pico-2019']).toBeDefined();
    // solo si la serie tiene ese año
    const noOld = pastQuickRanges({ today: TODAY, min: '2026-12-01', history: H, eventStart: '2026-10-01' }).map((x) => x.id);
    expect(noOld).toEqual(['p-1s']);
    expect(pastQuickRanges({ today: TODAY, min: MIN, history: null, eventStart: null }).map((x) => x.id)).toEqual(['p-1s', 'p-1m']);
  });
  it('el botón del pasado se marca solo si desde y hasta coinciden; los del futuro, como antes', () => {
    const quicks = [...pastQuickRanges({ today: TODAY, min: MIN, history: H, eventStart: '2026-10-01' }), ...quickRanges(TODAY, MAX)];
    expect(matchingQuick({ from: '2026-12-14', to: TODAY }, quicks)?.id).toBe('p-1s');
    expect(matchingQuick({ from: '2026-12-15', to: TODAY }, quicks)).toBeNull();
    expect(matchingQuick({ from: TODAY, to: '2026-12-28' }, quicks)?.id).toBe('1s');
    const e = quicks.find((x) => x.id === 'p-evento');
    if (!e) throw new Error('x');
    expect(matchingQuick(atajoRange(e), quicks)?.id).toBe('p-evento');
  });
});

describe('▶ de pasado a futuro', () => {
  it('un rango de pasado→futuro va de a un día', () => {
    const d = playbackDates({ from: '2026-12-15', to: '2026-12-25' });
    expect(d).toHaveLength(11);
    expect(d[0]).toBe('2026-12-15');
    expect(d.includes(TODAY)).toBe(true);
  });
  it('pasos: día (hasta un año), mes, 3 meses; y se explica en lenguaje simple', () => {
    expect(stepLabel(10)).toBe('de a un día');
    expect(stepLabel(60)).toBe('de a un día');
    expect(stepLabel(400)).toBe('de a un mes');
    expect(stepLabel(20000)).toBe('de a tres meses');
    expect(stepNote(366)).toBe('');
    expect(stepNote(400)).toBe('Para rangos de más de un año avanza de a un mes.');
    expect(playbackStep(366)).toEqual({ unit: 'day', n: 1 });
    expect(playbackStep(367)).toEqual({ unit: 'month', n: 1 });
  });
  it('de 1 dic a fin de enero: todos los días, empieza en desde y termina en hasta', () => {
    const d = playbackDates({ from: '2026-12-01', to: '2027-01-31' });
    expect(d[0]).toBe('2026-12-01');
    expect(d[d.length - 1]).toBe('2027-01-31');
    expect(d).toHaveLength(62);
    expect(d.every((x, i) => i === 0 || x > (d[i - 1] as string))).toBe(true);
  });
  it('más de un año: mensual; décadas: trimestral; siempre termina en «hasta»', () => {
    const a = playbackDates({ from: '2019-05-31', to: '2026-12-21' });
    expect(a.slice(0, 3)).toEqual(['2019-05-31', '2019-06-30', '2019-07-31']);
    expect(a[a.length - 1]).toBe('2026-12-21');
    const b = playbackDates({ from: '1910-01-02', to: TODAY });
    expect(b[1]).toBe('1910-04-02');
    expect(b[b.length - 1]).toBe(TODAY);
    expect(b.length).toBeLessThan(500);
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2026-11-30', 3)).toBe('2027-02-28');
    expect(addMonths('2026-12-15', -12)).toBe('2025-12-15');
  });
});

describe('enlace con rango retrospectivo', () => {
  it('ida y vuelta de un rango pasado→futuro con fecha mostrada', () => {
    const qs = serializeCitizenQuery({ lat: -25.28, lon: -57.63, range: { from: '1983-05-19', to: '2027-01-31' }, shown: '1983-05-29' });
    const p = parseCitizenQuery(`?${qs}`, TODAY, '1924-07-27');
    expect(p.range).toEqual({ from: '1983-05-19', to: '2027-01-31' });
    expect(p.shown).toBe('1983-05-29');
  });
  it('fechas anteriores al mínimo se llevan al mínimo; sin mínimo (sin serie) se llevan a hoy, como antes', () => {
    expect(parseCitizenQuery('?desde=1800-01-01&hasta=2026-12-25', TODAY, '1924-07-27').range).toEqual({ from: '1924-07-27', to: '2026-12-25' });
    expect(parseCitizenQuery('?desde=1800-01-01&hasta=2026-12-25', TODAY).range).toEqual({ from: TODAY, to: '2026-12-25' });
  });
  it('un enlace viejo con solo fecha futura sigue valiendo; con solo fecha pasada es ese día', () => {
    expect(parseCitizenQuery('?fecha=2026-12-28', TODAY, '1924-07-27').range).toEqual({ from: TODAY, to: '2026-12-28' });
    expect(parseCitizenQuery('?fecha=2026-12-10', TODAY, '1924-07-27').range).toEqual({ from: '2026-12-10', to: '2026-12-10' });
  });
});

describe('/escenarios: fuente histórica', () => {
  const inp = { today: TODAY, windowDays: 7 as const, manualLevel: null, presetId: null, observations: OBS, presets: [], trend: null, history: H };
  it('histórico para una fecha pasada usa el mismo ayudante', () => {
    const e = estimateLevel({ ...inp, source: 'historico', date: '1983-05-29' });
    if (!e.ok) throw new Error('x');
    expect(e.kind).toBe('historic');
    expect(e.level.central).toBeCloseTo(8.834, 6);
    expect(e.label).toMatch(/29 de mayo de 1983/);
    expect(estimateTag(e)).toBe('reconstruido');
    expect(estimateTag(estimateLevel({ ...inp, source: 'historico', date: '2026-12-20' }))).toBe('medido (DMH)');
  });
  it('histórico sin dato y para el futuro: error claro', () => {
    expect(estimateLevel({ ...inp, source: 'historico', date: '1950-01-01' })).toEqual({ ok: false, reason: NO_DATA_PAST });
    expect(estimateLevel({ ...inp, source: 'historico', date: '2026-12-30' })).toMatchObject({ ok: false });
  });
  it('tendencia y perspectiva con fecha pasada se resuelven con el histórico (▶ pasado→futuro)', () => {
    for (const source of ['tendencia', 'perspectiva'] as const) {
      const e = estimateLevel({ ...inp, source, date: '2026-12-20' });
      expect(e).toMatchObject({ ok: true, kind: 'historic' });
    }
  });
});

describe('satélite en retrospectiva', () => {
  const pass = (id: string, date: string, status: 'ok' | 'partial' | 'low_coverage', km2: number | null, mask: string | null, coverage = 1) => ({ id, date, datetime: `${date}T09:12:00Z`, status, flooded_km2: km2, mask, coverage }) as never;
  const series = { passes: [pass('a', '2026-12-07', 'ok', 30.2, 'sar/masks/a.tif'), pass('b', '2026-12-12', 'partial', 31.9, 'sar/masks/b.tif', 0.59), pass('c', '2026-12-19', 'ok', 105.1, 'sar/masks/c.tif'), pass('d', '2020-02-01', 'ok', 20, null), pass('e', '2015-05-14', 'low_coverage', null, null)].sort((x: { date: string }, y: { date: string }) => x.date.localeCompare(y.date)) } as unknown as SarFloodedArea;
  const manifest = { masks: [{ id: 'a', date: '2026-12-07', path: 'sar/masks/a.tif' }, { id: 'b', date: '2026-12-12', path: 'sar/masks/b.tif' }, { id: 'c', date: '2026-12-19', path: 'sar/masks/c.tif' }] } as unknown as SarManifest;
  it('misma fecha: máscara de ese día', () => {
    const r = sarForDate(manifest, series, '2026-12-19');
    expect(r.mask).toMatchObject({ offsetDays: 0 });
    expect(sarWhen(r.mask as never)).toMatch(/de ese día/);
  });
  it('a ±3 días: la más cercana, con la diferencia; a 4 días no cuenta', () => {
    const r = sarForDate(manifest, series, '2026-12-16');
    expect(r.mask?.entry.id).toBe('c');
    expect(r.mask?.offsetDays).toBe(3);
    expect(sarDateSummary(r, '2026-12-16')).toMatch(/3 días después/);
    expect(sarForDate(manifest, series, '2026-12-15').mask?.entry.id).toBe('b'); // b a 3 días antes, c a 4 después
    expect(sarForDate(manifest, series, '2026-12-15').mask?.offsetDays).toBe(-3);
    expect(sarForDate(manifest, series, '2026-12-03').mask).toBeNull();
  });
  it('sin máscara: informa la pasada más cercana y su área, sin inventar imagen', () => {
    const r = sarForDate(manifest, series, '2026-12-03');
    expect(r.mask).toBeNull();
    const t = sarDateSummary(r, '2026-12-03');
    expect(t).toMatch(/No hay una imagen de agua publicada para ese día/);
    expect(t).toMatch(/7 de diciembre de 2026/);
    expect(t).toMatch(/30,2 km²/);
    const old = sarDateSummary(sarForDate(manifest, series, '2020-02-03'), '2020-02-03');
    expect(old).toMatch(/no se publica su imagen/);
  });
  it('antes del primer dato del radar: lo dice', () => {
    const t = sarDateSummary(sarForDate(manifest, series, '1983-05-29'), '1983-05-29');
    expect(t).toMatch(/empieza el 14 de mayo de 2015/);
  });
  it('la frase por lugar nombra la pasada', () => {
    expect(sarSentence({ kind: 'dry' }, '2026-12-19', 'la pasada del satélite de ese día (19 de diciembre de 2026)')).toMatch(/En la pasada del satélite de ese día/);
  });
  it('fecha larga', () => {
    expect(fullDate('1983-05-29')).toBe('29 de mayo de 1983');
  });
});

describe('fuente combinada de /escenarios = la misma regla que ¿Me llega el agua?', () => {
  const inp = { today: TODAY, windowDays: 7 as const, manualLevel: null, presetId: null, observations: OBS, presets: [], trend: null, history: H, outlook: null };
  it('mismo nivel, banda y frase que riverForDate, en pasado, hoy y fecha sin dato', async () => {
    const { estimateAny } = await import('@/lib/scenarios/combined');
    for (const date of ['1983-05-29', '2026-12-20', TODAY, '1950-01-01']) {
      const r = riverForDate({ date, today: TODAY, observations: OBS, presets: [], trend: null, history: H });
      const e = estimateAny({ ...inp, source: 'combinada', date });
      expect(e.ok).toBe(r.ok);
      if (e.ok && r.ok) {
        expect(e.level).toEqual(r.level);
        expect(e.label).toBe(r.sentence ?? e.label);
        expect(e.kind).toBe('combined');
        expect(estimateTag(e)).toBe(riverSourceTag(r));
        expect(e.river).toEqual(r);
      }
    }
  });
  it('las demás fuentes siguen igual (pueden diferir)', async () => {
    const { estimateAny } = await import('@/lib/scenarios/combined');
    expect(estimateAny({ ...inp, source: 'ultimo', date: TODAY })).toMatchObject({ ok: true, kind: 'observed' });
  });
});
