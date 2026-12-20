import type { EvidenceKind, FreshnessStatus, LocationPrecision, PeakVerification, RunStatus, SourceStatus } from './contracts';

export const FRESHNESS_LABEL: Record<FreshnessStatus, string> = {
  fresh: 'Actualizada',
  stale: 'Desactualizada',
  failing: 'Con fallas de ingesta',
  never: 'Sin lecturas todavía',
};

export const SOURCE_STATUS_LABEL: Record<SourceStatus, string> = {
  active: 'Activa',
  degraded: 'Degradada',
  manual: 'Manual',
  experimental: 'Experimental',
  planned: 'Planificada',
};

export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  success: 'Correcta',
  partial: 'Parcial',
  failed: 'Fallida',
};

export const PRECISION_LABEL: Record<LocationPrecision, string> = {
  surveyed: 'relevada',
  source: 'según la fuente',
  approximate: 'aproximada',
};

/** Texto literal del estado de verificación del pico (no se reformula). */
export const VERIFICATION_LABEL: Record<PeakVerification, string> = {
  verified: 'verificado',
  documented_pending_verification: 'documentado, pendiente de verificación',
};

export const EVIDENCE_KIND_LABEL: Record<EvidenceKind, string> = {
  official_table: 'Tabla oficial',
  official_report: 'Informe oficial',
  press: 'Prensa',
  academic: 'Académico',
  other: 'Otro',
};

export function formatDateTime(iso: string | null): string {
  if (!iso) return 'sin registro';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('es-PY', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'America/Asuncion',
  }).format(d);
}
