'use client';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TOUR_EVENT, TOUR_STEPS, markTourSeen, shouldAutoStart, type TourId, type TourStep } from '@/lib/ux/tour';

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

const storage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};
const reduceMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
const findTarget = (t: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-tour="${t}"]`);

/**
 * Guía paso a paso (S26). Se muestra una sola vez por navegador (localStorage, versionada) y se puede volver a ver con
 * `<TourReplayButton />` o `?guia=1`. Sin librerías: resalta el elemento con su `getBoundingClientRect`, mueve el foco a la
 * tarjeta, se cierra con Esc y en pantallas angostas la tarjeta queda abajo, como una hoja.
 * Los pasos cuyo elemento no existe (por ejemplo, sin datos) se saltan.
 */
export function GuidedTour({ id }: { id: TourId }) {
  const [steps, setSteps] = useState<TourStep[] | null>(null);
  const [i, setI] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [cardPos, setCardPos] = useState<{ top: number; left: number } | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  const start = useCallback(() => {
    const present = TOUR_STEPS[id].filter((s) => findTarget(s.target));
    if (present.length === 0) return;
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setI(0);
    setSteps(present);
  }, [id]);

  const close = useCallback(() => {
    markTourSeen(storage(), id);
    setSteps(null);
    setBox(null);
    returnFocus.current?.focus?.({ preventScroll: true });
  }, [id]);

  // Arranque automático (una vez) y «Ver de nuevo».
  useEffect(() => {
    // Se decide ahora (los efectos de los hijos corren antes que el que reescribe la URL del padre y le saca `?guia=`).
    const auto = shouldAutoStart(storage(), id, window.location.search);
    const t = window.setTimeout(() => {
      if (auto) start();
    }, 600);
    const onReplay = (e: Event) => {
      const d = (e as CustomEvent<string>).detail;
      if (!d || d === id) start();
    };
    window.addEventListener(TOUR_EVENT, onReplay);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener(TOUR_EVENT, onReplay);
    };
  }, [id, start]);

  const step = steps ? steps[i] : null;

  // Lleva el elemento a la vista y lo mide; vuelve a medir si cambia el tamaño o se desplaza la página.
  useLayoutEffect(() => {
    if (!step) return;
    const el = findTarget(step.target);
    if (!el) return;
    const r0 = el.getBoundingClientRect();
    const vh = window.innerHeight;
    if (r0.top < 70 || r0.top > vh * 0.55) window.scrollTo({ top: window.scrollY + r0.top - 80, behavior: reduceMotion() ? 'auto' : 'smooth' });
    let raf = 0;
    const measure = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        const top = Math.max(r.top, 4);
        const bottom = Math.min(r.bottom, window.innerHeight - 4);
        setBox({ top: top - 6, left: r.left - 6, width: r.width + 12, height: Math.max(0, bottom - top) + 12 });
      });
    };
    measure();
    window.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    const t = window.setTimeout(measure, 450); // por si el desplazamiento suave todavía corre
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t);
      window.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
    };
  }, [step]);

  // Posición de la tarjeta (en pantallas angostas el CSS la deja abajo).
  useLayoutEffect(() => {
    if (!box || !card.current) return;
    const h = card.current.offsetHeight;
    const w = card.current.offsetWidth;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.min(Math.max(box.left, 12), Math.max(12, vw - w - 12));
    let top = box.top + box.height + 12;
    if (top + h > vh - 8) top = box.top - h - 12;
    if (top < 8) top = Math.max(8, vh - h - 12);
    setCardPos({ top, left });
  }, [box, i]);

  // Esc cierra la guía aunque el foco ya no esté en la tarjeta.
  useEffect(() => {
    if (!steps) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [steps, close]);

  // Foco en la tarjeta al cambiar de paso.
  useEffect(() => {
    if (step) card.current?.focus({ preventScroll: true });
  }, [step]);

  if (!steps || !step) return null;
  const last = i === steps.length - 1;
  return (
    <>
      {box && <div className="tour-spot" style={{ top: box.top, left: box.left, width: box.width, height: box.height }} aria-hidden="true" data-testid="guia-resalte" />}
      <div
        ref={card}
        className="tour-card"
        role="dialog"
        aria-label={`Guía: ${step.title}`}
        tabIndex={-1}
        data-testid="guia"
        style={cardPos ? { top: cardPos.top, left: cardPos.left } : { top: 8, left: 12, opacity: 0 }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            close();
          } else if (e.key === 'ArrowRight' && !last) setI(i + 1);
          else if (e.key === 'ArrowLeft' && i > 0) setI(i - 1);
        }}
      >
        <h2 className="tour-title">{step.title}</h2>
        <p>{step.body}</p>
        <div className="tour-actions">
          <span className="tour-count" aria-live="polite">Paso {i + 1} de {steps.length}</span>
          <span style={{ display: 'inline-flex', gap: '.5rem', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary" onClick={close}>Saltar</button>
            {i > 0 && <button type="button" className="btn btn-secondary" onClick={() => setI(i - 1)}>Anterior</button>}
            <button type="button" className="btn" onClick={last ? close : () => setI(i + 1)}>{last ? 'Listo' : 'Siguiente'}</button>
          </span>
        </div>
      </div>
    </>
  );
}

/** «¿Cómo se usa? Ver la guía»: vuelve a lanzar la guía de la pantalla. */
export function TourReplayButton({ id, label = '¿Cómo se usa? Ver la guía' }: { id: TourId; label?: string }) {
  return (
    <button type="button" className="btn btn-secondary tour-replay" onClick={() => window.dispatchEvent(new CustomEvent(TOUR_EVENT, { detail: id }))} data-testid="ver-guia">
      {label}
    </button>
  );
}
