'use client';
/**
 * Velocidad de ▶ «ver día por día» y del video/GIF: cuánto se queda cada fecha en pantalla. Se recuerda en este navegador
 * (`localStorage['pronostica:velocidad']`) y la comparten los controles de ▶ y los de descarga.
 */
import { useSyncExternalStore } from 'react';

export const SPEEDS = [
  { id: 'lenta', ms: 2500, label: 'Lenta (2,5 s por día)' },
  { id: 'normal', ms: 1500, label: 'Normal (1,5 s por día)' },
  { id: 'rapida', ms: 800, label: 'Rápida (0,8 s por día)' },
] as const;
export type SpeedId = (typeof SPEEDS)[number]['id'];
export const DEFAULT_SPEED: SpeedId = 'normal';
export const SPEED_KEY = 'pronostica:velocidad';

export const parseSpeed = (v: string | null | undefined): SpeedId => SPEEDS.find((s) => s.id === v)?.id ?? DEFAULT_SPEED;
export const speedMs = (id: SpeedId): number => SPEEDS.find((s) => s.id === id)?.ms ?? 1500;

/** Valor de esta pestaña: sigue funcionando aunque el navegador no deje usar localStorage. */
let chosen: SpeedId | null = null;
const listeners = new Set<() => void>();
function read(): SpeedId {
  if (chosen) return chosen;
  try {
    return parseSpeed(window.localStorage.getItem(SPEED_KEY));
  } catch {
    return DEFAULT_SPEED;
  }
}
function subscribe(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}
export function setSpeed(id: SpeedId) {
  chosen = id;
  try {
    window.localStorage.setItem(SPEED_KEY, id);
  } catch {
    /* sin almacenamiento: vale solo para esta visita */
  }
  listeners.forEach((f) => f());
}

export function useSpeed(): { id: SpeedId; ms: number } {
  const id = useSyncExternalStore(subscribe, read, () => DEFAULT_SPEED);
  return { id, ms: speedMs(id) };
}
