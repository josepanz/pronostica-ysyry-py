/**
 * Espera a que la pantalla refleje un cambio de estado: `isReady()` verdadero (o `maxMs` agotado) y luego dos cuadros de
 * animación más un respiro, para que los efectos de React ya hayan puesto los parámetros del agua y el mapa haya repintado.
 */
export function waitForFrame(isReady: () => boolean, maxMs = 4000, settleMs = 70): Promise<void> {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const poll = () => {
      if (isReady() || performance.now() - t0 > maxMs) {
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, settleMs)));
      } else requestAnimationFrame(poll);
    };
    poll();
  });
}
