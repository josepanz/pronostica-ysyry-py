import { appliedOffset } from '../scenarios/model';
/**
 * Nivel del río Paraná para el mapa del corredor (S31). No hay pronóstico confiable (S29): las fechas futuras suponen que se
 * mantiene la última lectura, con la banda de cambios que se vieron a esa cantidad de días. Las alturas salen de escalas con cero
 * oficial aguas abajo de Yacyretá; el embalse (Encarnación) usa la escala de Posadas sobre la cota del embalse.
 */
import type { FloodCorridor } from '../contracts';
import { addDays, diffDays } from '../scenarios/trend';
import type { LevelEstimate, WaterBand } from '../scenarios/model';
import { dayMonth, meters, type CitizenScenario, type RiverForDate } from '../citizen/simple';

export const PARANA_HORIZON = 14;

/** Lecturas diarias por estación (`ina-…`). */
export type ParanaSeries = Record<string, ReadonlyMap<string, number>>;

export function paranaStationIds(c: FloodCorridor): string[] {
  return [...c.parana.stations.map((s) => s.id), c.parana.reservoir.station_id];
}

export type ParanaKind = 'medido' | 'sostenido' | 'pesimista' | 'ritmo';

export type ParanaRiver =
  | { ok: true; kind: ParanaKind; /** Fecha de la última lectura usada. */ asOf: string; levels: Record<string, LevelEstimate>; daysAhead: number }
  | { ok: false; reason: string };

export type ParanaOk = Extract<ParanaRiver, { ok: true }>;

function readingOn(s: ReadonlyMap<string, number>, date: string, back = 5): { date: string; value: number } | null {
  for (let k = 0; k <= back; k++) {
    const d = addDays(date, -k);
    const v = s.get(d);
    if (v !== undefined) return { date: d, value: v };
  }
  return null;
}

function lastReading(s: ReadonlyMap<string, number>): { date: string; value: number } | null {
  let best: string | null = null;
  for (const d of s.keys()) if (best === null || d > best) best = d;
  return best === null ? null : { date: best, value: s.get(best) as number };
}

export function paranaRiverFor(c: FloodCorridor, series: ParanaSeries, date: string, today: string, scenario: CitizenScenario = 'probable'): ParanaRiver {
  const daysAhead = diffDays(today, date);
  const levels: Record<string, LevelEstimate> = {};
  let asOf = '';
  let kind: ParanaKind = 'medido';
  for (const id of paranaStationIds(c)) {
    const s = series[id];
    const last = s ? lastReading(s) : null;
    if (!s || !last) return { ok: false, reason: 'No hay lecturas publicadas del río Paraná.' };
    if (date <= last.date) {
      const r = readingOn(s, date);
      if (!r) return { ok: false, reason: 'No tenemos el nivel del Paraná de ese día.' };
      levels[id] = { central: r.value, low: r.value, high: r.value };
      asOf = r.date > asOf ? r.date : asOf;
      continue;
    }
    const h = diffDays(last.date, date);
    if (h > PARANA_HORIZON) return { ok: false, reason: 'Para el río Paraná no tenemos cómo estimar más allá de 2 semanas.' };
    const q = c.parana.rise_quantiles[id]?.[String(h)] ?? [0, 0];
    const [p10, p90] = [Math.min(0, q[0]), Math.max(0, q[1])];
    asOf = last.date > asOf ? last.date : asOf;
    if (scenario === 'ritmo') {
      const before = readingOn(s, addDays(last.date, -7));
      const v = last.value + (before ? ((last.value - before.value) / 7) * h : 0);
      levels[id] = { central: v, low: v, high: v };
      kind = 'ritmo';
    } else if (scenario === 'pesimista') {
      const v = last.value + p90;
      levels[id] = { central: v, low: v, high: v };
      kind = 'pesimista';
    } else {
      levels[id] = { central: last.value, low: last.value + p10, high: last.value + p90 };
      if (kind === 'medido') kind = 'sostenido';
    }
  }
  return { ok: true, kind, asOf, levels, daysAhead };
}

/** Cota del agua (m s.n.m.) en una longitud: entre escalas lineal, constante en los extremos; el embalse es plano. */
export function paranaZ(c: FloodCorridor, river: ParanaOk, lon: number, key: 'central' | 'low' | 'high', reservoir: boolean): number {
  if (reservoir) return c.parana.reservoir.zero_msnm + (river.levels[c.parana.reservoir.station_id] as LevelEstimate)[key];
  const ks = c.parana.stations.map((s) => ({ lon: s.lon, z: s.zero_msnm + (river.levels[s.id] as LevelEstimate)[key] })).sort((a, b) => a.lon - b.lon);
  const first = ks[0] as { lon: number; z: number };
  const last = ks[ks.length - 1] as { lon: number; z: number };
  if (lon <= first.lon) return first.z;
  if (lon >= last.lon) return last.z;
  const i = ks.findIndex((k) => k.lon >= lon);
  const a = ks[i - 1] as { lon: number; z: number };
  const b = ks[i] as { lon: number; z: number };
  return a.z + ((b.z - a.z) * (lon - a.lon)) / (b.lon - a.lon);
}

/** Banda igual que la del Paraguay: el desvío negativo no se aplica (S33) y el peor caso suma la incertidumbre `u`. */
export function paranaBand(c: FloodCorridor, river: ParanaOk, lon: number, bias: number, u: number, reservoir: boolean): WaterBand {
  const off = appliedOffset(bias);
  return {
    central: paranaZ(c, river, lon, 'central', reservoir) + off,
    low: paranaZ(c, river, lon, 'low', reservoir) + off - u,
    high: paranaZ(c, river, lon, 'high', reservoir) + off + u,
  };
}

/** Escala de referencia para el texto en una longitud. */
export function paranaStationAt(c: FloodCorridor, lon: number, reservoir: boolean): { id: string; name: string } {
  if (reservoir) return { id: c.parana.reservoir.station_id, name: c.parana.reservoir.name };
  return c.parana.stations.reduce((a, b) => (Math.abs(b.lon - lon) < Math.abs(a.lon - lon) ? b : a));
}

/** El mismo formato que el río de Asunción, para reutilizar tarjetas, tira de días y exportación. */
export function paranaAsRiver(c: FloodCorridor, river: ParanaRiver, lon: number, reservoir: boolean): RiverForDate {
  if (!river.ok) return { ok: false, kind: 'insufficient', reason: river.reason };
  const st = paranaStationAt(c, lon, reservoir);
  const level = river.levels[st.id] as LevelEstimate;
  const read = `Lectura de ${st.name} del ${dayMonth(river.asOf)}`;
  const text = {
    medido: read,
    sostenido: `${read}, supuesta sin cambios (no hay pronóstico del Paraná)`,
    pesimista: `${read} más la suba que se superó solo 1 de cada 10 veces en ese plazo`,
    ritmo: `${read}, si sigue al ritmo de la última semana`,
  }[river.kind];
  return {
    ok: true,
    source: 'parana',
    level,
    sourceText: text,
    assumption: null,
    cautions: [],
    daysAhead: river.daysAhead,
    ...(river.kind === 'pesimista' ? { scenario: 'pesimista' as const } : river.kind === 'ritmo' ? { scenario: 'ritmo' as const } : {}),
    sentence: `Río Paraná en ${st.name}: ${meters(level.central)} m en su escala.`,
  };
}
