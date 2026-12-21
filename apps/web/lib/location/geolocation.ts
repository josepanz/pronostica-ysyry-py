/** Mensajes claros para los errores de «Usar mi ubicación» (códigos de GeolocationPositionError: 1 permiso, 2 sin señal, 3 tiempo). */
export function geolocationErrorMessage(code: number, secure: boolean): string {
  if (!secure) return 'Tu navegador solo permite usar la ubicación en páginas seguras (https). Escribí la dirección o tocá el mapa.';
  if (code === 1) return 'No diste permiso para usar tu ubicación. Podés permitirla en el candado de la barra del navegador, o escribir la dirección o tocar el mapa.';
  if (code === 2) return 'Tu dispositivo no pudo determinar dónde estás (¿sin señal o con la ubicación apagada?). Probá de nuevo o tocá el mapa.';
  if (code === 3) return 'Tardó demasiado en encontrar tu ubicación. Probá de nuevo, o escribí la dirección o tocá el mapa.';
  return 'No pudimos obtener tu ubicación. Escribí la dirección o tocá el mapa.';
}

export const GEOLOCATION_UNSUPPORTED = 'Tu navegador no permite usar la ubicación. Escribí la dirección o tocá el mapa.';
