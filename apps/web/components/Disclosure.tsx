'use client';
import { useEffect, useRef, type ReactNode } from 'react';

/**
 * Bloque plegable único de la web (S26): «Cómo se calcula», «Fuentes y límites», «Ver más». Es un `<details>` nativo, así que
 * funciona con teclado (Enter/Espacio), lo anuncian los lectores de pantalla y no necesita JavaScript para abrirse.
 * Con `memoryKey` recuerda si quedó abierto mientras dure la sesión de la pestaña (sessionStorage).
 * Regla: lo que es la respuesta, el número clave, la fecha y el aviso de una línea va a la vista; metodología, umbrales,
 * fuentes largas y tablas técnicas van acá (ver docs/ux.md). Las atribuciones obligatorias NO se esconden: van en una línea visible.
 */
export function Disclosure({
  title,
  children,
  memoryKey,
  defaultOpen = false,
  className = '',
  testId,
  tour,
}: {
  title: string;
  children: ReactNode;
  memoryKey?: string;
  defaultOpen?: boolean;
  className?: string;
  testId?: string;
  tour?: string;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    try {
      // Gancho de pruebas: `pronostica:abrir-todo=1` en sessionStorage abre todos los bloques (la verificación visual lo usa para
      // recorrer los flujos sin tener que abrir cada «Ver más»; los usuarios nunca lo tienen).
      if (window.sessionStorage.getItem('pronostica:abrir-todo') === '1') {
        ref.current.open = true;
        return;
      }
      if (!memoryKey) return;
      const v = window.sessionStorage.getItem(`pronostica:abierto:${memoryKey}`);
      if (v === '1') ref.current.open = true;
      else if (v === '0') ref.current.open = false;
    } catch {
      /* sin sessionStorage: queda como estaba */
    }
  }, [memoryKey]);
  return (
    <details
      ref={ref}
      className={`disclosure ${className}`.trim()}
      open={defaultOpen || undefined}
      data-testid={testId}
      data-tour={tour}
      onToggle={(e) => {
        if (!memoryKey) return;
        try {
          window.sessionStorage.setItem(`pronostica:abierto:${memoryKey}`, (e.currentTarget as HTMLDetailsElement).open ? '1' : '0');
        } catch {
          /* ignorar */
        }
      }}
    >
      <summary>{title}</summary>
      <div className="disclosure-body">{children}</div>
    </details>
  );
}

/** Línea corta y siempre visible con las atribuciones obligatorias; el texto largo va en `Disclosure`. */
export function CreditsLine({ children }: { children: ReactNode }) {
  return <p className="credits-line">{children}</p>;
}
