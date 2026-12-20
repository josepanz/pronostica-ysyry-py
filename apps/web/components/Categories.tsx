export const CATEGORIES = [
  { id: 'observacion', name: 'Observación', text: 'Medición publicada por una fuente oficial, tal como la entrega.', shape: 'circle' },
  { id: 'historico', name: 'Histórico', text: 'Dato documentado del pasado; puede estar pendiente de verificación.', shape: 'square' },
  { id: 'estimacion', name: 'Estimación', text: 'Valor derivado por cálculo (p. ej. elevación o pendiente del DEM). Tiene error.', shape: 'diamond' },
  { id: 'simulacion', name: 'Simulación', text: 'Resultado de un modelo. No existe todavía en Pronostica PY 0.1.', shape: 'triangle' },
  { id: 'desconocido', name: 'Desconocido', text: 'No sabemos o no hay dato. Nunca se rellena ni se interpola.', shape: 'dashed' },
] as const;

export function CategoryIcon({ shape }: { shape: (typeof CATEGORIES)[number]['shape'] }) {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true" focusable="false">
      {shape === 'circle' && <circle cx="11" cy="11" r="8" fill="#0a5a85" />}
      {shape === 'square' && <rect x="3" y="3" width="16" height="16" fill="#0a5a85" />}
      {shape === 'diamond' && <path d="M11 2l9 9-9 9-9-9z" fill="none" stroke="#7a2e8e" strokeWidth="2.5" strokeDasharray="4 2" />}
      {shape === 'triangle' && <path d="M11 3l9 16H2z" fill="none" stroke="#8a4b00" strokeWidth="2.5" />}
      {shape === 'dashed' && <circle cx="11" cy="11" r="8" fill="none" stroke="#45545f" strokeWidth="2.5" strokeDasharray="3 3" />}
    </svg>
  );
}
