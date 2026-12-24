import type { FreshnessStatus } from '@/lib/contracts';
import { FRESHNESS_LABEL } from '@/lib/labels';

/** Frescura con forma + texto (no solo color). */
export function Freshness({ status }: { status: FreshnessStatus }) {
  return (
    <span className={`chip chip-${status}`}>
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
        {status === 'fresh' && (
          <>
            <circle cx="7" cy="7" r="6" fill="currentColor" />
            <path d="M4 7.2l2 2L10 5" stroke="var(--color-surface)" strokeWidth="1.8" fill="none" />
          </>
        )}
        {status === 'stale' && (
          <>
            <path d="M7 1.2L13 12.5H1z" fill="currentColor" />
            <path d="M7 5.5v3.2M7 10.2v.1" stroke="var(--color-surface)" strokeWidth="1.6" />
          </>
        )}
        {status === 'failing' && (
          <>
            <rect x="1" y="1" width="12" height="12" rx="2" fill="currentColor" />
            <path d="M4.5 4.5l5 5M9.5 4.5l-5 5" stroke="var(--color-surface)" strokeWidth="1.6" />
          </>
        )}
        {status === 'never' && (
          <circle cx="7" cy="7" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2.5 2" />
        )}
      </svg>
      {FRESHNESS_LABEL[status]}
    </span>
  );
}
