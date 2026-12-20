export const CATEGORIES = [
  { id: 'observacion', name: 'Observación', text: 'Medición publicada por una fuente oficial, tal como la entrega.', shape: 'circle' },
  { id: 'historico', name: 'Histórico', text: 'Dato documentado del pasado; puede estar pendiente de verificación.', shape: 'square' },
  { id: 'estimacion', name: 'Estimación', text: 'Valor derivado por cálculo (p. ej. elevación o pendiente del DEM). Tiene error.', shape: 'diamond' },
  { id: 'simulacion', name: 'Simulación', text: 'Resultado de un modelo. No existe todavía en Pronostica Ysyry PY 0.1.', shape: 'triangle' },
  { id: 'desconocido', name: 'Desconocido', text: 'No sabemos o no hay dato. Nunca se rellena ni se interpola.', shape: 'dashed' },
] as const;

const COLOR: Record<(typeof CATEGORIES)[number]['shape'], string> = {
  circle: 'var(--cat-observacion)',
  square: 'var(--cat-historico)',
  diamond: 'var(--cat-estimacion)',
  triangle: 'var(--cat-simulacion)',
  dashed: 'var(--cat-desconocido)',
};

/** Forma o patrón propio por categoría: el color nunca es la única pista. */
export function CategoryIcon({ shape }: { shape: (typeof CATEGORIES)[number]['shape'] }) {
  return (
    <svg width="24" height="24" viewBox="0 0 22 22" aria-hidden="true" focusable="false" style={{ color: COLOR[shape] }}>
      {shape === 'circle' && <circle cx="11" cy="11" r="8" fill="currentColor" />}
      {shape === 'square' && <rect x="3" y="3" width="16" height="16" rx="2" fill="currentColor" />}
      {shape === 'diamond' && <path d="M11 2l9 9-9 9-9-9z" fill="none" stroke="currentColor" strokeWidth="2.5" strokeDasharray="4 2" />}
      {shape === 'triangle' && <path d="M11 3l9 16H2z" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />}
      {shape === 'dashed' && <circle cx="11" cy="11" r="8" fill="none" stroke="currentColor" strokeWidth="2.5" strokeDasharray="3 3" />}
    </svg>
  );
}
