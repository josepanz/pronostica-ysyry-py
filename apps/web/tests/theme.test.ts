import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyTheme, parseTheme, readTheme, saveTheme, THEME_KEY, THEME_SCRIPT } from '@/lib/ux/theme';

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

function fakeRoot() {
  const attrs = new Map<string, string>();
  return { attrs, setAttribute: (k: string, v: string) => void attrs.set(k, v), removeAttribute: (k: string) => void attrs.delete(k) };
}

const blocked = () => {
  throw new Error('bloqueado');
};

describe('tema de colores', () => {
  it('cualquier valor desconocido es «sistema»', () => {
    expect(parseTheme('claro')).toBe('claro');
    expect(parseTheme('oscuro')).toBe('oscuro');
    for (const v of [null, undefined, '', 'dark', 'sistema']) expect(parseTheme(v)).toBe('sistema');
  });

  it('guarda la elección; «sistema» borra la clave', () => {
    const s = fakeStorage();
    saveTheme(() => s, 'oscuro');
    expect(s.data.get(THEME_KEY)).toBe('oscuro');
    expect(readTheme(() => s)).toBe('oscuro');
    saveTheme(() => s, 'sistema');
    expect(s.data.has(THEME_KEY)).toBe(false);
  });

  it('con el almacenamiento bloqueado no rompe', () => {
    expect(readTheme(blocked)).toBe('sistema');
    expect(() => saveTheme(blocked, 'claro')).not.toThrow();
  });

  it('pone y saca data-theme', () => {
    const root = fakeRoot();
    applyTheme(root, 'claro');
    expect(root.attrs.get('data-theme')).toBe('claro');
    applyTheme(root, 'sistema');
    expect(root.attrs.has('data-theme')).toBe(false);
  });

  it.each([
    ['oscuro', 'oscuro'],
    ['claro', 'claro'],
    ['cualquiera', undefined],
    [undefined, undefined],
  ])('el script en línea con %s guardado deja data-theme=%s', (saved, expected) => {
    const root = fakeRoot();
    const storage = fakeStorage(saved ? { [THEME_KEY]: saved } : {});
    new Function('localStorage', 'document', THEME_SCRIPT)(storage, { documentElement: root });
    expect(root.attrs.get('data-theme')).toBe(expected);
  });

  it('en globals.css los dos bloques oscuros (elegido y del sistema) son iguales', () => {
    const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
    const decls = (selector: string) => {
      const start = css.indexOf(`${selector} {`);
      expect(start, selector).toBeGreaterThanOrEqual(0);
      return css
        .slice(css.indexOf('{', start) + 1, css.indexOf('}', start))
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
    };
    const chosen = decls(":root[data-theme='oscuro']");
    expect(chosen.length).toBeGreaterThan(30);
    expect(decls(":root:not([data-theme='claro'])")).toEqual(chosen);
  });
});
