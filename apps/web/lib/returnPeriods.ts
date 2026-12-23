import type { ReturnPeriods } from './contracts';

export interface LevelPoint {
  /** Período de retorno en años. */
  t: number;
  /** Nivel de escala en metros. */
  level: number;
}

export type Placement =
  | { kind: 'below'; t: number }
  | { kind: 'between'; tLow: number; tHigh: number; levelLow: number; levelHigh: number }
  | { kind: 'above'; t: number };

/** Dónde cae un nivel respecto de una tabla de períodos de retorno (ordenada por nivel creciente). */
export function placeLevel(points: readonly LevelPoint[], level: number): Placement | null {
  const pts = [...points].sort((a, b) => a.level - b.level);
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (!first || !last || !Number.isFinite(level)) return null;
  if (level < first.level) return { kind: 'below', t: first.t };
  if (level >= last.level) return { kind: 'above', t: last.t };
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (a && b && level >= a.level && level < b.level) return { kind: 'between', tLow: a.t, tHigh: b.t, levelLow: a.level, levelHigh: b.level };
  }
  return null;
}

/** Probabilidad anual en % de un período de retorno (1 en T). */
export function annualPercent(t: number): number {
  return 100 / t;
}

export function formatPercent(p: number): string {
  const digits = p >= 10 ? 0 : p >= 1 ? 0 : 1;
  return `${p.toFixed(digits).replace('.', ',')} %`;
}

/** «1 en 100 años (1 % de probabilidad cada año)». */
export function frequencyPhrase(t: number): string {
  return `1 en ${t} años (${formatPercent(annualPercent(t))} de probabilidad cada año)`;
}

/** Frase en lenguaje simple para una ubicación del nivel. */
export function placementText(p: Placement | null): string {
  if (!p) return 'Sin datos para ubicar el nivel.';
  if (p.kind === 'below') return `Es un nivel más bajo que el que se alcanza 1 de cada ${p.t} años: es un nivel habitual (se alcanza o supera más de la mitad de los años).`;
  if (p.kind === 'above') return `Supera el nivel de 1 en ${p.t} años: es más alto que el mayor de la tabla (probabilidad menor a ${formatPercent(annualPercent(p.t))} por año).`;
  return `Está entre el nivel de 1 en ${p.tLow} años y el de 1 en ${p.tHigh} años: cada año hay entre ${formatPercent(annualPercent(p.tHigh))} y ${formatPercent(annualPercent(p.tLow))} de probabilidad de llegar a un nivel así o mayor.`;
}

export type StatusKey = 'habitual' | 'frecuente' | 'rara' | 'extraordinaria';

export interface Status {
  key: StatusKey;
  label: string;
}

/** Etiqueta simple a partir del período de retorno mínimo ya superado (regla fija y documentada). */
export function statusFrom(p: Placement | null): Status | null {
  if (!p) return null;
  const tLow = p.kind === 'below' ? 0 : p.kind === 'above' ? p.t : p.tLow;
  if (tLow < 2) return { key: 'habitual', label: 'Nivel habitual' };
  if (tLow < 10) return { key: 'frecuente', label: 'Crecida frecuente' };
  if (tLow < 50) return { key: 'rara', label: 'Crecida grande (poco frecuente)' };
  return { key: 'extraordinaria', label: 'Crecida extraordinaria' };
}

export function bidPoints(rp: ReturnPeriods): LevelPoint[] {
  return rp.bid.levels.map((l) => ({ t: l.return_period_years, level: l.level_m }));
}

export function headlineFit(rp: ReturnPeriods) {
  return rp.own.find((a) => a.id === rp.headline_id) ?? null;
}

export function ownPoints(rp: ReturnPeriods): LevelPoint[] {
  const h = headlineFit(rp);
  return h ? h.levels.map((l) => ({ t: l.return_period_years, level: l.level_m })) : [];
}

/** Posición (0–100 %) de un nivel en un eje [min, max]. */
export function axisPercent(level: number, min: number, max: number): number {
  if (max <= min) return 0;
  return Math.min(100, Math.max(0, ((level - min) / (max - min)) * 100));
}

export function axisDomain(levels: readonly number[], pad = 0.15): { min: number; max: number } {
  const lo = Math.min(...levels);
  const hi = Math.max(...levels);
  return { min: Math.floor((lo - pad) * 4) / 4, max: Math.ceil((hi + pad) * 4) / 4 };
}
