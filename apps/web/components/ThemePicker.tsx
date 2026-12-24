'use client';
import { useSyncExternalStore } from 'react';
import { applyTheme, parseTheme, readTheme, saveTheme, THEME_KEY, THEME_LABEL, THEMES, type Theme } from '@/lib/ux/theme';

let current: Theme | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Cambio hecho en otra pestaña.
  const onStorage = (e: StorageEvent) => {
    if (e.key !== null && e.key !== THEME_KEY) return;
    current = parseTheme(e.newValue);
    applyTheme(document.documentElement, current);
    emit();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

const snapshot = (): Theme => (current ??= readTheme(() => window.localStorage));
const serverSnapshot = (): Theme => 'sistema';

function choose(theme: Theme) {
  current = theme;
  applyTheme(document.documentElement, theme);
  saveTheme(() => window.localStorage, theme);
  emit();
}

/** Selector de tema del encabezado. En pantallas angostas queda solo el ícono; al tocarlo se abre la misma lista. */
export function ThemePicker() {
  const theme = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  return (
    <label className="theme-picker" title="Colores claros u oscuros">
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" />
      </svg>
      <span className="sr-only">Tema de colores</span>
      <select value={theme} onChange={(e) => choose(parseTheme(e.target.value))} data-testid="tema">
        {THEMES.map((t) => (
          <option key={t} value={t}>
            {THEME_LABEL[t]}
          </option>
        ))}
      </select>
    </label>
  );
}
