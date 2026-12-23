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
  /** Rango «desde / hasta» elegido (la fecha mostrada es `date`). null = solo `date`. */
  from: string | null;
  to: string | null;
  /** Rayado ámbar del peor caso razonable (encendido por defecto) y línea «hoy» (encendida por defecto). */
  showWorst: boolean;
  showToday: boolean;
  /** S24: azul por clases de profundidad (apagado por defecto) y calles anegadas (encendido por defecto). */
  depth: boolean;
  showRoads: boolean;
}

export const DEFAULT_STATE: ScenarioState = { mode: 'escala', h: null, source: 'combinada', date: null, windowDays: 7, manualLevel: null, presetId: null, outlookMode: 'probable', from: null, to: null, showWorst: true, showToday: true, depth: false, showRoads: true };

const SOURCES: readonly LevelSource[] = ['ultimo', 'dmh', 'tendencia', 'manual', 'preset', 'perspectiva', 'historico', 'combinada'];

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
  const iso = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);
  base.from = iso(q.get('desde'));
  base.to = iso(q.get('hasta'));
  if (base.from && base.to && base.to < base.from) base.to = base.from;
  base.showWorst = q.get('peor') !== '0';
  base.showToday = q.get('hoy') !== '0';
  base.depth = q.get('profundidad') === '1';
  base.showRoads = q.get('calles') !== '0';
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
    if (s.from && s.to) {
      q.set('desde', s.from);
      q.set('hasta', s.to);
    }
    if (!s.showWorst) q.set('peor', '0');
    if (!s.showToday) q.set('hoy', '0');
    if (s.depth) q.set('profundidad', '1');
    if (!s.showRoads) q.set('calles', '0');
    if (s.source === 'tendencia') q.set('ventana', String(s.windowDays));
    if (s.source === 'manual' && s.manualLevel !== null) q.set('nivel', String(s.manualLevel));
    if (s.source === 'preset' && s.presetId) q.set('preset', s.presetId);
    if (s.source === 'perspectiva' && s.outlookMode === 'pesimista') q.set('caso', 'pesimista');
  }
  return q.toString();
}
