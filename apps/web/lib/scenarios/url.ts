import type { LevelSource } from './estimate';

export type ScenarioMode = 'cota' | 'escala';

export interface ScenarioState {
  mode: ScenarioMode;
  /** Cota hipotética (m s.n.m.), modo cota. */
  h: number | null;
  source: LevelSource;
  /** Fecha objetivo YYYY-MM-DD. */
  date: string | null;
  windowDays: 3 | 7;
  manualLevel: number | null;
  presetId: string | null;
  /** Fuente `perspectiva`: nivel probable (mediana) o pesimista razonable (p90). */
  outlookMode: 'probable' | 'pesimista';
}

export const DEFAULT_STATE: ScenarioState = { mode: 'escala', h: null, source: 'ultimo', date: null, windowDays: 7, manualLevel: null, presetId: null, outlookMode: 'probable' };

const SOURCES: readonly LevelSource[] = ['ultimo', 'dmh', 'tendencia', 'manual', 'preset', 'perspectiva'];

function num(v: string | null, min: number, max: number): number | null {
  if (v === null || v.trim() === '') return null;
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

/** Parsea `?fuente=…&fecha=…&h=…&nivel=…&ventana=…&preset=…`. Valores inválidos se descartan. */
export function parseScenarioQuery(search: string): ScenarioState {
  const q = new URLSearchParams(search);
  const fuente = q.get('fuente');
  const date = q.get('fecha');
  const base = { ...DEFAULT_STATE };
  base.date = date && /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) ? date : null;
  base.windowDays = q.get('ventana') === '3' ? 3 : 7;
  base.manualLevel = num(q.get('nivel'), -2, 15);
  base.presetId = q.get('preset');
  base.outlookMode = q.get('caso') === 'pesimista' ? 'pesimista' : 'probable';
  const h = num(q.get('h'), 0, 500);
  if (fuente === 'cota' || (fuente === null && h !== null)) {
    base.mode = 'cota';
    base.h = h;
  } else if (fuente && (SOURCES as readonly string[]).includes(fuente)) {
    base.source = fuente as LevelSource;
  }
  return base;
}

export function serializeScenarioQuery(s: ScenarioState): string {
  const q = new URLSearchParams();
  if (s.mode === 'cota') {
    q.set('fuente', 'cota');
    if (s.h !== null) q.set('h', String(Math.round(s.h * 100) / 100));
  } else {
    q.set('fuente', s.source);
    if (s.date) q.set('fecha', s.date);
    if (s.source === 'tendencia') q.set('ventana', String(s.windowDays));
    if (s.source === 'manual' && s.manualLevel !== null) q.set('nivel', String(s.manualLevel));
    if (s.source === 'preset' && s.presetId) q.set('preset', s.presetId);
    if (s.source === 'perspectiva' && s.outlookMode === 'pesimista') q.set('caso', 'pesimista');
  }
  return q.toString();
}
