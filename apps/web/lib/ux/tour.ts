/**
 * Guía paso a paso (S26): persistencia por navegador y definición de pasos. Sin dependencias; todo lo que toca el DOM
 * vive en `components/GuidedTour.tsx`.
 *
 * Se guarda en localStorage `pronostica:tour` = `{"v":1,"seen":{"ciudadano":true}}`. Subir `TOUR_VERSION` (por ejemplo al
 * cambiar los pasos de forma importante) hace que la guía vuelva a mostrarse una vez.
 */
export const TOUR_KEY = 'pronostica:tour';
export const TOUR_VERSION = 1;

export type TourId = 'ciudadano' | 'escenarios';

export interface TourStep {
  /** Valor del atributo `data-tour` del elemento que se señala. */
  target: string;
  title: string;
  body: string;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

interface TourState {
  v: number;
  seen: Record<string, boolean>;
}

function read(storage: StorageLike | null): TourState {
  const empty: TourState = { v: TOUR_VERSION, seen: {} };
  if (!storage) return empty;
  try {
    const raw = storage.getItem(TOUR_KEY);
    if (!raw) return empty;
    const p: unknown = JSON.parse(raw);
    if (typeof p !== 'object' || p === null) return empty;
    const o = p as { v?: unknown; seen?: unknown };
    // Una versión anterior cuenta como «no vista»: la guía cambió y vale la pena mostrarla una vez más.
    if (o.v !== TOUR_VERSION || typeof o.seen !== 'object' || o.seen === null) return empty;
    const seen: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(o.seen)) if (v === true) seen[k] = true;
    return { v: TOUR_VERSION, seen };
  } catch {
    return empty;
  }
}

export function hasSeenTour(storage: StorageLike | null, id: TourId): boolean {
  return read(storage).seen[id] === true;
}

/** Devuelve false si el navegador no deja guardar (modo privado): la guía se mostrará de nuevo, no pasa nada grave. */
export function markTourSeen(storage: StorageLike | null, id: TourId): boolean {
  if (!storage) return false;
  const s = read(storage);
  s.seen[id] = true;
  try {
    storage.setItem(TOUR_KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}

/**
 * ¿Arranca sola? Sí si no se vio todavía, salvo `?guia=0` (para enlaces compartidos o pruebas). `?guia=1` la fuerza aunque ya se haya visto.
 */
export function shouldAutoStart(storage: StorageLike | null, id: TourId, search: string): boolean {
  const g = new URLSearchParams(search).get('guia');
  if (g === '0') return false;
  if (g === '1') return true;
  return !hasSeenTour(storage, id);
}

export const TOUR_EVENT = 'pronostica:guia';

export const TOUR_STEPS: Record<TourId, readonly TourStep[]> = {
  ciudadano: [
    { target: 'lugar', title: '1. Elegí tu lugar', body: 'Escribí una dirección o un barrio, pegá un enlace de Google Maps, usá tu ubicación o tocá el mapa. Podés guardar hasta 5 lugares.' },
    { target: 'fechas', title: '2. Elegí las fechas', body: 'Poné «desde» y «hasta», o usá un atajo como «En 1 semana». También hay fechas del pasado, como la crecida de 1983.' },
    { target: 'respuesta', title: '3. Mirá la respuesta', body: 'Te decimos en palabras simples si el agua del río llegaría a tu lugar en esa fecha, y qué tan seguros estamos.' },
    { target: 'mapa', title: '4. Mirá el mapa', body: 'Azul: el agua del río con el nivel más probable. Rayado amarillo: hasta dónde podría llegar en el peor caso razonable. Sin color: no llegaría.' },
    { target: 'reproducir', title: '5. Ver día por día', body: 'Con ▶ el mapa recorre las fechas elegidas y se ve cómo avanza o baja el agua. «Pausa» deja el cuadro que estás mirando.' },
    { target: 'compartir', title: '6. Compartí o descargá', body: 'Mandalo por WhatsApp, descargá la imagen o un video corto de la simulación con las fechas y los avisos incluidos.' },
  ],
  escenarios: [
    { target: 'esc-modo', title: '1. Qué querés simular', body: 'Partí del nivel del río en la escala de Asunción (con fecha) o de una cota hipotética del agua.' },
    { target: 'esc-fechas', title: '2. Elegí el rango', body: 'Con «desde» y «hasta» y ▶ ves cómo cambia el agua día por día en el mapa.' },
    { target: 'esc-mapa', title: '3. Mirá el mapa', body: 'Azul: agua del río con el nivel más probable. Tocá un punto para ver a qué cota queda conectado al río.' },
    { target: 'esc-compartir', title: '4. Compartí o descargá', body: 'Enlace, imagen, video corto o JSON con los datos. Todo lleva el aviso de que es experimental y no oficial.' },
  ],
};
