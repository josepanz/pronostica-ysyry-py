/**
 * Tema de colores: «Sistema» (por defecto), «Claro» u «Oscuro».
 * Se guarda en localStorage `pronostica:tema` y se aplica con `data-theme` en <html>. Sin atributo manda el sistema
 * (`prefers-color-scheme`, ver globals.css).
 */
export const THEME_KEY = 'pronostica:tema';
export const THEMES = ['sistema', 'claro', 'oscuro'] as const;
export type Theme = (typeof THEMES)[number];

export const THEME_LABEL: Record<Theme, string> = { sistema: 'Sistema', claro: 'Claro', oscuro: 'Oscuro' };

export function parseTheme(value: unknown): Theme {
  return value === 'claro' || value === 'oscuro' ? value : 'sistema';
}

/** El almacenamiento puede no existir o estar bloqueado (modo privado): ahí manda el sistema. */
export function readTheme(storage: () => Pick<Storage, 'getItem'>): Theme {
  try {
    return parseTheme(storage().getItem(THEME_KEY));
  } catch {
    return 'sistema';
  }
}

export function saveTheme(storage: () => Pick<Storage, 'setItem' | 'removeItem'>, theme: Theme): void {
  try {
    if (theme === 'sistema') storage().removeItem(THEME_KEY);
    else storage().setItem(THEME_KEY, theme);
  } catch {
    /* sin almacenamiento: vale solo para esta página */
  }
}

export function applyTheme(root: Pick<Element, 'setAttribute' | 'removeAttribute'>, theme: Theme): void {
  if (theme === 'sistema') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme);
}

/** Va en línea en <head>: aplica la elección antes del primer dibujo (sin parpadeo). */
export const THEME_SCRIPT = `try{var t=localStorage.getItem('${THEME_KEY}');if(t==='claro'||t==='oscuro')document.documentElement.setAttribute('data-theme',t)}catch(e){}`;
