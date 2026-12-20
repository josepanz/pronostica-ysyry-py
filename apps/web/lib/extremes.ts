import type { AnnualExtremes } from './contracts';

export interface ExtremesModel {
  years: number[];
  max: number[];
  min: number[];
  /** Años parciales: año → fecha hasta la que hay datos. */
  partial: Record<number, string>;
}

/** Orden por año, sin interpolar ni rellenar años faltantes. */
export function buildExtremesModel(data: AnnualExtremes): ExtremesModel {
  const rows = [...data.years].sort((a, b) => a.year - b.year);
  const partial: Record<number, string> = {};
  for (const r of rows) if (r.partial_until) partial[r.year] = r.partial_until;
  return { years: rows.map((r) => r.year), max: rows.map((r) => r.max), min: rows.map((r) => r.min), partial };
}
