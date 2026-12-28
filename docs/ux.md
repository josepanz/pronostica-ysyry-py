# Experiencia de usuario: reglas de divulgación progresiva (S26)

**Idioma / Language:** [Español](ux.md) · [English](ux.en.md)

Público: paraguayos y paraguayas sin formación técnica, casi siempre desde el celular. Demasiada información abruma y la gente no
se anima a probar. **No se quita información: se agrupa mejor.**

## Qué va a la vista (primario) y qué se pliega (secundario)

| Siempre a la vista | Detrás de «Ver más» (`Disclosure`) |
|---|---|
| La respuesta (frase del río, semáforo del lugar) | Cómo se calcula el nivel y la referencia histórica |
| El número clave y la fecha mostrada | Umbrales de lluvia, límites del modelo, supuestos |
| El aviso permanente, corto: «EXPERIMENTAL · NO OFICIAL · SOLO DE REFERENCIA · PUEDE FALLAR» + «seguí a la DMH, la SEN…» | El aviso largo («no sabe de diques, desagües ni rellenos») |
| Atribuciones obligatorias en **una línea** (`CreditsLine`): OSM/OpenFreeMap (ODbL), Copernicus, Open-Meteo (CC BY 4.0), DMH | El texto largo de atribución y de cada fuente |
| Una sola acción principal por bloque (botón `btn` primario) | Opciones del mapa, capas, atajos del pasado, tablas, JSON, listas de preparación |

Reglas:

1. Un único componente: `components/Disclosure.tsx` (`<details>` nativo: teclado, lectores de pantalla, sin JS para abrirse).
   Títulos de la familia: «Cómo se calcula…», «Fuentes y límites…», «Ver más…», «Capas y opciones del mapa».
2. Las atribuciones que exige una licencia **nunca** se pliegan; se acortan (`CreditsLine`) y el detalle va en «Fuentes».
3. Una advertencia que cambia la decisión de la persona (p. ej. «Reconstruido, no medido», «Perspectiva, muy incierta», «no es la
   altura de tu piso») se ve siempre; la explicación larga se pliega.
4. Todo bloque plegado arranca cerrado. Con `memoryKey` recuerda abierto/cerrado durante la sesión de la pestaña (sessionStorage).
5. Pruebas: `sessionStorage['pronostica:abrir-todo']='1'` abre todos los bloques (solo lo usa `scripts/visual-check.mjs` para
   recorrer los flujos); la verificación de colapso corre sin ese gancho.

## Guía paso a paso

- `components/GuidedTour.tsx` + `lib/ux/tour.ts`. Se muestra **una vez** por navegador: `localStorage['pronostica:tour']`
  = `{"v":1,"seen":{"ciudadano":true,"escenarios":true}}`. Subir `TOUR_VERSION` la vuelve a mostrar una vez.
- `/me-llega-el-agua` (6 pasos): lugar → fechas → respuesta → mapa (azul / rayado amarillo) → ▶ día por día → compartir.
  - Paso 3: selector «Escenario» (radio accesible, visible desde hoy en adelante): lo más probable / pesimista razonable (1 de cada 10) / al ritmo de la última semana (solo ≤ 14 días, lo aclara). Cambia toda la simulación y se guarda en el enlace (`caso=`).
  `/escenarios` (4): qué simular → rango → mapa → compartir/descargar.
- «Ver de nuevo»: botón «¿Cómo se usa? Ver la guía» en cada pantalla, o `?guia=1`. `?guia=0` la apaga (enlaces, pruebas).
- Sin dependencias: resalte con `getBoundingClientRect`, tarjeta con foco, Esc cierra, ← → cambian de paso, en pantallas angostas la
  tarjeta queda abajo; respeta `prefers-reduced-motion`. Los pasos cuyo elemento no existe se saltan (`data-tour="…"`).

## Ver día por día: paso y velocidad

- ▶ avanza **de a un día** en cualquier rango de hasta un año (366 días); no hay paso semanal. Más allá avanza de a un mes
  (de a tres si pasa de unos diez años) y el texto bajo el botón lo dice. Al terminar, el último día queda en pantalla.
- **Velocidad día por día** (junto a ▶): Lenta (2,5 s), Normal (1,5 s, por defecto) o Rápida (0,8 s). Se recuerda en
  `localStorage['pronostica:velocidad']` (`lib/ux/speed.ts`) y vale también para el video y el GIF. ▶ solo cambia la fecha:
  no agrega animaciones (compatible con `prefers-reduced-motion`).

## Compartir y descargar

`components/ShareSimulation.tsx` (compartido por ambas pantallas) y `lib/share/*`:

- **Compartir** (Web Share; si el navegador no lo tiene, el botón principal es «Compartir por WhatsApp»), **Copiar link**.
  El enlace reproduce lugar + rango + fecha mostrada + caso. Aviso: el enlace incluye la ubicación elegida.
- **Descargar imagen** (PNG), **Descargar video** (MP4 o WebM según el navegador; MediaRecorder) y **Descargar GIF**.
  Cuadros = TODAS las fechas que recorre ▶, sin muestreo (`planFrames` ejecuta `reducePlayback`; no duplica la lógica).
  Cada cuadro: píxeles del mapa (se copian en el evento `render`) + cabecera (rango, fecha, nivel, fuente, barra de avance) +
  marcadores con la respuesta de cada lugar + leyenda (se lee de la que está en pantalla) + aviso «Experimental, no oficial…» +
  atribución del mapa base.
- Cada cuadro dura lo mismo que la velocidad elegida y el último 4 s. Antes de grabar se muestran los días, la duración y el
  tamaño aproximado. Si dura más de 2 minutos (o el GIF pasaría de 15 MB) se pide confirmar y se ofrece acortar el rango,
  conservando el «hasta»; no es obligatorio.
- **Video**: se graba en tiempo real (tarda lo que dura), con progreso «Grabando día X de N», botón «Cancelar» y pantalla
  encendida si el navegador lo permite. Bitrate = mín(1,5 Mbit/s; 14 MB × 8 / duración), con piso de 100 kbit/s, para quedar
  bajo los ~16 MB de WhatsApp (`videoBitrate`).
- **GIF**: desde el segundo cuadro solo se guardan los píxeles que cambian. Ancho/colores según los cuadros (`gifSettings`):
  hasta 31 → 640 px/128; hasta 92 → 540/96; hasta 185 → 420/64; más → 360/64. Si no baja de 15 MB se avisa y se sugiere video.
- Con soporte de Web Share con archivos (celulares), tras generar el video aparece «Compartir el video» (va directo a WhatsApp);
  si no, «Descargar». Se muestra progreso y se puede cancelar.
- Límites: sin MediaRecorder (Safari antiguo) no se ofrece video, pero sí imagen y GIF. En `/escenarios` con cota hipotética solo hay imagen
  (no hay fechas que recorrer).

## Colores: claro, oscuro o del sistema

- Selector en el encabezado (`components/ThemePicker.tsx` + `lib/ux/theme.ts`): **Sistema** (por defecto), **Claro**, **Oscuro**.
  En pantallas angostas (y entre 860 y 1100 px, donde el menú no sobra) se ve solo el ícono. Se guarda en `localStorage['pronostica:tema']` y se aplica con `data-theme` en
  `<html>`; un script mínimo en `<head>` lo pone antes del primer dibujo.
- En `app/globals.css`, los colores salen siempre de variables. Los dos bloques oscuros (`[data-theme='oscuro']` y el del
  sistema) tienen que ser iguales (hay una prueba). No poner fondos claros fijos con letra heredada.
- Quedan claros a propósito en los dos temas: los gráficos, el mapa base, las muestras de la leyenda que copian colores del
  mapa y la imagen/video que se descarga. La portada y el encabezado son siempre oscuros.

## Lugares de referencia, zonas y defensas (S28)

- «Lugares de referencia» vive en «Capas y opciones del mapa» (encendida; se ven desde el zoom 13, nombres desde 14,5). Íconos
  dibujados en el navegador: letra blanca sobre color con borde blanco y aro oscuro (legibles en claro y oscuro). El popup da
  nombre, tipo y «¿Me llega el agua aquí?».
- La búsqueda muestra un grupo «Lugares de referencia» mientras se escribe (desde 3 letras), con «cerca de Barrio, Ciudad».
  Otro grupo (barrios y ciudades) puede convivir: cada grupo tiene su título.
- Fuera de toda área con mapa se dice «sin mapa de agua» y en qué ciudades sí hay. La lista sale de los archivos
  publicados. En las zonas y en el corredor la aclaración va siempre a la vista; el detalle de la prueba se pliega (S31).
- Defensas: «Detrás de la costanera o defensa: protegido mientras el río en X no supere ~N m (estimado…)». Si la última lectura
  ya supera N, se agrega «no cuentes con esa protección».
- Las calles naranjas tienen casilla propia (encendida por defecto); rojo y violeta no cambian.

## Corredor y leyenda (S31)

- Los tramos de 90 m se descargan recién al mover o alejar el mapa (zoom ≥ 8); centrado y acercado en Gran Asunción no se bajan.
- Las líneas de calles (roja, naranja, violeta) están en la leyenda —y en la imagen exportada— solo si la vista toca el área con
  calles; si además se ve fuera, se aclara «(solo en Gran Asunción y Limpio)».
