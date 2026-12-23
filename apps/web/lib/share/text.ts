import type { DateRange } from '../citizen/range';

/** Aviso corto que acompaña a todo lo que se comparte (mensaje, imagen y video). */
export const SHARE_DISCLAIMER = 'Experimental, no oficial, solo de referencia, puede fallar.';
export const SHARE_BRAND = 'Pronostica Ysyry PY';
export const SHARE_OFFICIAL_HINT = 'Seguí a la DMH, la SEN y tu municipalidad.';

export interface ShareMessageInput {
  /** Emoji del semáforo del lugar (🟢🟡🔴⚪). */
  emoji: string;
  /** «Mi casa: » (con los dos puntos) o cadena vacía. */
  who: string;
  /** Frase de respuesta, sin punto final: «Es probable que el agua llegue». */
  head: string;
  /** «para el 5 de marzo» / «el 12 de marzo de 1983». */
  when: string;
  /** Escenario si no es el más probable («caso pesimista razonable»). */
  scenario?: string | null;
  url: string;
}

/** Texto en español simple para WhatsApp / Web Share: respuesta, aviso y el enlace que reproduce la simulación. */
export function buildShareMessage(i: ShareMessageInput): string {
  return `${i.emoji} ${i.who}${i.head} (${i.when})${i.scenario ? `, ${i.scenario}` : ''}.\nEstimación EXPERIMENTAL, no oficial, puede fallar. ${SHARE_OFFICIAL_HINT}\nMirá la simulación: ${i.url}`;
}

export const whatsappUrl = (text: string): string => `https://wa.me/?text=${encodeURIComponent(text)}`;

/** Enlace que reproduce lugar + rango + fecha mostrada + caso (el mismo formato que la barra de direcciones). */
export function buildShareLink(origin: string, pathname: string, query: string): string {
  return `${origin}${pathname}${query ? `?${query}` : ''}`;
}

/** Nombre de archivo sin acentos ni espacios: `simulacion-2026-03-01_2026-03-08.png`. */
export function exportFileName(range: DateRange, ext: string): string {
  const span = range.from === range.to ? range.from : `${range.from}_${range.to}`;
  return `simulacion-${span}.${ext}`;
}
