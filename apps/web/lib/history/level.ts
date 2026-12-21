/**
 * Nivel del río en Asunción para fechas PASADAS (S22). Un solo lugar que usan texto, color y mapa
 * (vista ciudadana y /escenarios), igual que `riverForDate` lo hace para el futuro.
 *
 * Orden de fuentes, de más a menos confiable (nunca se inventa un dato):
 *  1. `medido`: lectura de la DMH (series publicadas, anuarios 2021+ y nivel-río). Sin banda.
 *  2. `reconstruido` (`p`): nivel de Puerto Pilcomayo (INA, Argentina) + offset de época, con su σ como banda (±σ).
 *  3. `interpolado` (`i`): hueco ≤ 5 días del proxy, interpolado linealmente, con su σ.
 *  4. `prensa` (`r`): cita verificada de prensa (hoy la serie publicada no trae ninguna; se contempla por contrato).
 *  5. Sin dato: no se dibuja agua.
 * Un valor de la DMH siempre tiene prioridad sobre uno reconstruido del mismo día.
 */
import type { ReconstructedSeries } from '../contracts';
import type { LevelEstimate } from '../scenarios/model';
import { addDays, type Obs } from '../scenarios/trend';

export type HistQuality = 'd' | 'p' | 'i' | 'r';
export type PastSource = 'medido' | 'reconstruido' | 'interpolado' | 'prensa';

export interface HistoryPoint {
  value: number;
  quality: HistQuality;
  /** Incertidumbre (1σ, m) del valor reconstruido; null en los medidos. */
  sigma: number | null;
}

export interface LevelHistory {
  /** Primera fecha con un nivel usable (la más antigua que se puede elegir). */
  start: string;
  /** Última fecha con nivel. */
  end: string;
  get(date: string): HistoryPoint | null;
  /** Fecha y nivel del máximo del año en la serie (la DMH tiene prioridad sobre el proxy). */
  peakOfYear(year: number): { date: string; value: number; quality: HistQuality } | null;
}

/** Une la serie reconstruida con las lecturas de la DMH (que pisan al proxy el mismo día). */
export function buildHistory(recon: ReconstructedSeries | null, obs: readonly Obs[]): LevelHistory | null {
  const map = new Map<string, HistoryPoint>();
  for (const [date, value, quality, sigma] of recon?.observations ?? []) map.set(date, { value, quality, sigma: quality === 'd' ? null : sigma });
  for (const o of obs) map.set(o.date, { value: o.value, quality: 'd', sigma: null });
  if (map.size === 0) return null;
  let start = '9999-12-31';
  let end = '0000-01-01';
  for (const d of map.keys()) {
    if (d < start) start = d;
    if (d > end) end = d;
  }
  return {
    start,
    end,
    get: (date) => map.get(date) ?? null,
    peakOfYear(year) {
      let best: { date: string; value: number; quality: HistQuality } | null = null;
      const prefix = `${year}-`;
      for (const [d, p] of map) if (d.startsWith(prefix) && (best === null || p.value > best.value)) best = { date: d, value: p.value, quality: p.quality };
      return best;
    },
  };
}

export type PastLevel =
  | { ok: true; source: PastSource; level: LevelEstimate; sigma: number | null; sourceText: string; cautions: string[]; assumption: string | null }
  | { ok: false; reason: string };

const m2 = (n: number) => n.toFixed(2).replace('.', ',');

export const NO_DATA_PAST = 'No tenemos un nivel del río para ese día (ni medido por la DMH ni reconstruido): por eso no se dibuja agua en el mapa.';

const RECON_NOTE =
  'Antes de 2021 (y entre enero y el 5 de diciembre de 2026) la DMH no publica la serie diaria de Asunción: el nivel se reconstruye a partir de Puerto Pilcomayo (INA, Argentina) con un ajuste verificado contra la DMH 2021–2026 y los extremos anuales de la ANNP. No es una lectura de la DMH.';

/** Nivel del río en una fecha pasada, con la fuente y la banda que corresponden. */
export function pastLevel(date: string, history: LevelHistory | null, observations: readonly Obs[] = []): PastLevel {
  let p: HistoryPoint | null = history?.get(date) ?? null;
  if (!p || p.quality !== 'd') {
    const o = observations.find((x) => x.date === date);
    if (o) p = { value: o.value, quality: 'd', sigma: null };
  }
  if (!p) return { ok: false, reason: NO_DATA_PAST };
  if (p.quality === 'd') return { ok: true, source: 'medido', level: { central: p.value, low: p.value, high: p.value }, sigma: null, sourceText: 'medido por la DMH', cautions: [], assumption: null };
  const sigma = p.sigma ?? 0;
  const level: LevelEstimate = { central: p.value, low: p.value - sigma, high: p.value + sigma };
  const cautions: string[] = [];
  if (date < '1980-01-01') cautions.push('Antes de 1980 no hay verificación independiente de la reconstrucción: la incertidumbre real puede ser mayor.');
  const band = `±${m2(sigma)} m`;
  if (p.quality === 'r') return { ok: true, source: 'prensa', level, sigma, sourceText: 'citado por la prensa (cita verificada)', cautions, assumption: null };
  const base = 'reconstruido a partir de Puerto Pilcomayo (INA)';
  return {
    ok: true,
    source: p.quality === 'i' ? 'interpolado' : 'reconstruido',
    level,
    sigma,
    sourceText: p.quality === 'i' ? `${base}, interpolado en un hueco de pocos días, ${band}` : `${base}, ${band}`,
    cautions,
    assumption: RECON_NOTE,
  };
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** «29 de mayo de 1983» */
export function fullDate(date: string): string {
  const [y, m, d] = date.split('-');
  return `${Number(d)} de ${MONTHS[Number(m) - 1] ?? ''} de ${y}`;
}

/** «El 29 de mayo de 1983, el río en Asunción estaba en 8,83 m (reconstruido …).» Con banda: «entre X y Y m». */
export function pastSentence(date: string, l: Extract<PastLevel, { ok: true }>): string {
  const banded = l.sigma !== null && l.sigma > 0;
  const lvl = banded ? `en torno a ${m2(l.level.central)} m (entre ${m2(l.level.low)} y ${m2(l.level.high)} m)` : `en ${m2(l.level.central)} m`;
  return `El ${fullDate(date)}, el río en Asunción estaba ${lvl} (${l.sourceText}).`;
}

/** Fecha de hace `n` días (para los atajos del pasado). */
export const daysBefore = (today: string, n: number): string => addDays(today, -n);
