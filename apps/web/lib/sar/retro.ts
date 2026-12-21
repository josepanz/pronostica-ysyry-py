/**
 * Evidencia satelital en retrospectiva (S22): para una fecha pasada, ¿hay una pasada del radar con máscara publicada a ±3 días?
 * Nunca se inventa una máscara: sin máscara se informa la pasada más cercana y el área anegada de `flooded-area.json`.
 */
import type { SarFloodedArea, SarManifest, SarMaskEntry, SarPass } from '../contracts';
import { diffDays } from '../scenarios/trend';
import { sarDate } from './text';

/** Tolerancia (días) para considerar «de ese día» a una pasada con máscara. */
export const SAR_NEAR_DAYS = 3;

type Pass = SarPass;

export interface SarForDate {
  /** Pasada con máscara publicada a ≤ 3 días de la fecha (la más cercana; a igual distancia, la anterior). */
  mask: { entry: SarMaskEntry; offsetDays: number } | null;
  /** Pasada más cercana con área medida (no `low_coverage`), con o sin máscara. */
  nearest: { pass: Pass; offsetDays: number } | null;
  /** Primera fecha de la serie del radar. */
  firstPassDate: string | null;
}

/** Orden por cercanía; desempate: la anterior a la fecha. */
const byCloseness = (a: number, b: number) => Math.abs(a) - Math.abs(b) || a - b;

export function sarForDate(manifest: SarManifest, series: SarFloodedArea, date: string): SarForDate {
  const masks = manifest.masks
    .map((entry) => ({ entry, offsetDays: diffDays(date, entry.date) }))
    .filter((m) => Math.abs(m.offsetDays) <= SAR_NEAR_DAYS)
    .sort((a, b) => byCloseness(a.offsetDays, b.offsetDays));
  const passes = series.passes
    .filter((p) => p.status !== 'low_coverage' && p.flooded_km2 !== null)
    .map((pass) => ({ pass, offsetDays: diffDays(date, pass.date) }))
    .sort((a, b) => byCloseness(a.offsetDays, b.offsetDays));
  return { mask: masks[0] ?? null, nearest: passes[0] ?? null, firstPassDate: series.passes[0]?.date ?? null };
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const f1 = (n: number) => n.toFixed(1).replace('.', ',');

/** «ese mismo día», «1 día después», «2 días antes»… (la pasada respecto de la fecha mostrada). */
export function offsetText(offsetDays: number): string {
  if (offsetDays === 0) return 'ese mismo día';
  const n = Math.abs(offsetDays);
  return `${n} ${plural(n, 'día', 'días')} ${offsetDays > 0 ? 'después' : 'antes'}`;
}

/** Frase que cuenta qué evidencia satelital hay para la fecha (sin mirar el lugar). */
export function sarDateSummary(r: SarForDate, date: string): string {
  if (r.mask) {
    const when = r.mask.offsetDays === 0 ? `ese día (${sarDate(r.mask.entry.date)})` : `una pasada del ${sarDate(r.mask.entry.date)}, ${offsetText(r.mask.offsetDays)}`;
    return `Hay una imagen de agua observada por el satélite de ${when}.`;
  }
  if (r.firstPassDate && date < r.firstPassDate) return `El radar Sentinel-1 de este proyecto empieza el ${sarDate(r.firstPassDate)}: para esa fecha no hay imagen satelital.`;
  if (!r.nearest) return 'No hay pasadas del satélite utilizables cerca de esa fecha.';
  const { pass, offsetDays } = r.nearest;
  const km = pass.flooded_km2 !== null ? ` con unos ${f1(pass.flooded_km2)} km² de agua fuera del cauce permanente` : '';
  const partial = pass.status === 'partial' ? ` (cubrió solo el ${Math.round(pass.coverage * 100)} % del área)` : '';
  return `No hay una imagen de agua publicada para ese día. La pasada más cercana fue el ${sarDate(pass.date)} (${offsetText(offsetDays)})${km}${partial}; ${pass.mask ? 'su imagen está publicada pero queda a más de 3 días' : 'no se publica su imagen'}.`;
}

/** Cómo nombrar la pasada dentro de «En …, el radar vio…». */
export function sarWhen(m: { entry: SarMaskEntry; offsetDays: number }): string {
  return m.offsetDays === 0 ? `la pasada del satélite de ese día (${sarDate(m.entry.date)})` : `la pasada del satélite del ${sarDate(m.entry.date)} (${offsetText(m.offsetDays)})`;
}
