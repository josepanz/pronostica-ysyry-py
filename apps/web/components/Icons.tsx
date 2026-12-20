/** Íconos SVG propios (trazo, 24×24, heredan currentColor). Decorativos: aria-hidden. */
type P = { className?: string };
const base = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false } as const;

export const IconDrop = ({ className }: P) => (
  <svg {...base} className={className}><path d="M12 3.2c3.6 4.2 6 7.3 6 10.3a6 6 0 0 1-12 0c0-3 2.4-6.1 6-10.3z" /><path d="M9.2 14.4a2.9 2.9 0 0 0 2.4 2.3" /></svg>
);
export const IconMap = ({ className }: P) => (
  <svg {...base} className={className}><path d="M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6z" /><path d="M9 4v14M15 6v14" /></svg>
);
export const IconPin = ({ className }: P) => (
  <svg {...base} className={className}><path d="M12 21s6.5-5.7 6.5-11A6.5 6.5 0 0 0 5.5 10C5.5 15.3 12 21 12 21z" /><circle cx="12" cy="10" r="2.4" /></svg>
);
export const IconCloudRain = ({ className }: P) => (
  <svg {...base} className={className}><path d="M7 15.5a4.2 4.2 0 0 1-.6-8.3 5.6 5.6 0 0 1 10.8 1.2A3.6 3.6 0 0 1 17 15.5" /><path d="M8.5 18.5l-1 2M12.5 17.5l-1 3M16.5 18.5l-1 2" /></svg>
);
export const IconDatabase = ({ className }: P) => (
  <svg {...base} className={className}><ellipse cx="12" cy="6" rx="7" ry="2.7" /><path d="M5 6v6c0 1.5 3.1 2.7 7 2.7s7-1.2 7-2.7V6M5 12v6c0 1.5 3.1 2.7 7 2.7s7-1.2 7-2.7v-6" /></svg>
);
export const IconBook = ({ className }: P) => (
  <svg {...base} className={className}><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z" /><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20M9 8h7" /></svg>
);
export const IconWave = ({ className }: P) => (
  <svg {...base} className={className}><path d="M2.5 9c2.2 0 2.2-2 4.5-2s2.3 2 4.5 2 2.3-2 4.5-2 2.3 2 4.5 2" /><path d="M2.5 14c2.2 0 2.2-2 4.5-2s2.3 2 4.5 2 2.3-2 4.5-2 2.3 2 4.5 2" /><path d="M2.5 19c2.2 0 2.2-2 4.5-2s2.3 2 4.5 2 2.3-2 4.5-2 2.3 2 4.5 2" /></svg>
);
export const IconClock = ({ className }: P) => (
  <svg {...base} className={className}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>
);
export const IconInfo = ({ className }: P) => (
  <svg {...base} className={className} width="18" height="18"><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5M12 7.6v.1" /></svg>
);
export const IconArrowUp = ({ className }: P) => (
  <svg {...base} className={className} width="16" height="16" strokeWidth={2.6}><path d="M12 19V5M6 11l6-6 6 6" /></svg>
);
export const IconArrowDown = ({ className }: P) => (
  <svg {...base} className={className} width="16" height="16" strokeWidth={2.6}><path d="M12 5v14M6 13l6 6 6-6" /></svg>
);
export const IconArrowFlat = ({ className }: P) => (
  <svg {...base} className={className} width="16" height="16" strokeWidth={2.6}><path d="M5 12h14M13 6l6 6-6 6" /></svg>
);
/** Marca: gota sobre ondas. */
export const BrandMark = ({ className }: P) => (
  <svg className={className} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
    <defs><linearGradient id="bm" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#7ae3ee" /><stop offset="1" stopColor="#2cc6d2" /></linearGradient></defs>
    <rect width="40" height="40" rx="12" fill="rgba(255,255,255,.14)" />
    <path d="M20 6c4.8 5.6 8 9.7 8 13.7a8 8 0 0 1-16 0C12 15.7 15.2 11.6 20 6z" fill="url(#bm)" />
    <path d="M9 30c2.6 0 2.6-2 5.500-2S17 30 20 30s2.8-2 5.500-2 2.9 2 5.500 2" fill="none" stroke="#ffb27a" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);
