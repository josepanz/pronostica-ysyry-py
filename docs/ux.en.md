# User experience: progressive disclosure rules (S26)

**Idioma / Language:** [Español](ux.md) · [English](ux.en.md)

Audience: Paraguayans without technical training, almost always on a mobile phone. Too much information overwhelms and people
are not encouraged to try. **No information is removed: it is grouped better.**

Interface texts are in Spanish; they are quoted here as they appear, with a translation in parentheses.

## What is visible (primary) and what is collapsed (secondary)

| Always visible | Behind "Ver más" (See more) (`Disclosure`) |
|---|---|
| The answer (river sentence, traffic light for the place) | How the level is computed and the historical reference |
| The key number and the date shown | Rainfall thresholds, model limits, assumptions |
| The permanent short notice: "EXPERIMENTAL · NO OFICIAL · SOLO DE REFERENCIA · PUEDE FALLAR" (experimental · unofficial · for reference only · it may fail) + "seguí a la DMH, la SEN…" (follow the DMH, the SEN…) | The long notice ("no sabe de diques, desagües ni rellenos" (it knows nothing about dykes, drains or landfill)) |
| Mandatory attributions in **one line** (`CreditsLine`): OSM/OpenFreeMap (ODbL), Copernicus, Open-Meteo (CC BY 4.0), DMH | The long attribution text and that of each source |
| A single main action per block (primary `btn` button) | Map options, layers, shortcuts to the past, tables, JSON, preparation lists |

Rules:

1. A single component: `components/Disclosure.tsx` (native `<details>`: keyboard, screen readers, opens without JS).
   Family of titles: "Cómo se calcula…" (How it is computed…), "Fuentes y límites…" (Sources and limits…), "Ver más…" (See more…), "Capas y opciones del mapa" (Map layers and options).
2. Attributions required by a licence are **never** collapsed; they are shortened (`CreditsLine`) and the detail goes in "Fuentes" (Sources).
3. A warning that changes the person's decision (e.g. "Reconstruido, no medido" (reconstructed, not measured), "Perspectiva, muy incierta" (outlook, very uncertain), "no es la
   altura de tu piso" (it is not the height of your floor)) is always visible; the long explanation is collapsed.
4. Every collapsible block starts closed. With `memoryKey` it remembers open/closed during the tab session (sessionStorage).
5. Tests: `sessionStorage['pronostica:abrir-todo']='1'` opens all blocks (only `scripts/visual-check.mjs` uses it to
   walk through the flows); the collapse check runs without that hook.

## Step-by-step guide

- `components/GuidedTour.tsx` + `lib/ux/tour.ts`. Shown **once** per browser: `localStorage['pronostica:tour']`
  = `{"v":1,"seen":{"ciudadano":true,"escenarios":true}}`. Raising `TOUR_VERSION` shows it once again.
- `/me-llega-el-agua` (6 steps): place → dates → answer → map (blue / yellow hatching) → ▶ day by day → share.
  - Step 3: "Escenario" (Scenario) selector (accessible radio, visible from today onwards): most likely / reasonable pessimistic (1 in 10) / at last week's pace (only ≤ 14 days, it says so). It changes the whole simulation and is saved in the link (`caso=`).
  `/escenarios` (4): what to simulate → range → map → share/download.
- "See again": button "¿Cómo se usa? Ver la guía" (How is it used? See the guide) on each screen, or `?guia=1`. `?guia=0` turns it off (links, tests).
- No dependencies: highlight with `getBoundingClientRect`, card with focus, Esc closes, ← → change step, on narrow screens the
  card sits at the bottom; respects `prefers-reduced-motion`. Steps whose element does not exist are skipped (`data-tour="…"`).

## Day by day: step and speed

- ▶ moves **one day at a time** for any range of up to one year (366 days); there is no weekly step. Beyond that it moves one
  month at a time (three months past about ten years) and the text under the button says so. When it ends, the last day stays on screen.
- **Velocidad día por día** (day-by-day speed, next to ▶): Lenta (slow, 2.5 s), Normal (1.5 s, default) or Rápida (fast, 0.8 s).
  It is remembered in `localStorage['pronostica:velocidad']` (`lib/ux/speed.ts`) and also applies to the video and the GIF.
  ▶ only changes the date: it adds no animations (compatible with `prefers-reduced-motion`).

## Share and download

`components/ShareSimulation.tsx` (shared by both screens) and `lib/share/*`:

- **Compartir** (Share) (Web Share; if the browser lacks it, the main button is "Compartir por WhatsApp" (Share via WhatsApp)), **Copiar link** (Copy link).
  The link reproduces place + range + date shown + case. Notice: the link includes the chosen location.
- **Descargar imagen** (Download image) (PNG), **Descargar video** (Download video) (MP4 or WebM depending on the browser; MediaRecorder) and **Descargar GIF** (Download GIF).
  Frames = ALL the dates that ▶ walks through, with no sampling (`planFrames` runs `reducePlayback`; it does not duplicate the logic).
  Each frame: map pixels (copied on the `render` event) + header (range, date, level, source, progress bar) +
  markers with the answer for each place + legend (read from the one on screen) + notice "Experimental, no oficial…" (Experimental, unofficial…) +
  base map attribution.
- Each frame lasts as long as the chosen speed, and the last one 4 s. Before recording, the number of days, the duration and the
  approximate size are shown. If it lasts over 2 minutes (or the GIF would exceed 15 MB) it asks for confirmation and offers to
  shorten the range, keeping the «hasta» (to) date; it is not mandatory.
- **Video**: recorded in real time (it takes as long as it lasts), with progress "Grabando día X de N" (recording day X of N), a
  "Cancelar" (Cancel) button, and the screen kept on if the browser allows it. Bitrate = min(1.5 Mbit/s; 14 MB × 8 / duration),
  floor 100 kbit/s, to stay under WhatsApp's ~16 MB (`videoBitrate`).
- **GIF**: from the second frame on, only the pixels that change are stored. Width/colours by frame count (`gifSettings`):
  up to 31 → 640 px/128; up to 92 → 540/96; up to 185 → 420/64; more → 360/64. If it cannot get under 15 MB it warns and suggests video.
- With support for Web Share with files (phones), after generating the video "Compartir el video" (Share the video) appears (goes straight to WhatsApp);
  if not, "Descargar" (Download). Progress is shown and it can be cancelled.
- Limits: without MediaRecorder (old Safari) video is not offered, but image and GIF are. In `/escenarios` with a hypothetical elevation there is only an image
  (there are no dates to walk through).

## Colours: light, dark or system

- Selector in the header (`components/ThemePicker.tsx` + `lib/ux/theme.ts`): **Sistema** (System) (default), **Claro** (Light), **Oscuro** (Dark).
  On narrow screens (and between 860 and 1100 px, where there is no room to spare in the menu) only the icon is shown. It is saved in `localStorage['pronostica:tema']` and applied with `data-theme` on
  `<html>`; a minimal script in `<head>` sets it before the first paint.
- In `app/globals.css`, colours always come from variables. The two dark blocks (`[data-theme='oscuro']` and the system
  one) must be identical (there is a test). Do not set fixed light backgrounds with inherited text colour.
- The following deliberately stay light in both themes: the charts, the base map, the legend swatches that copy map
  colours, and the image/video that is downloaded. The home page and the header are always dark.

## Reference places, zones and defences (S28)

- "Lugares de referencia" (Reference places) lives in "Capas y opciones del mapa" (Map layers and options) (on; visible from zoom 13, names from 14.5). Icons
  drawn in the browser: white letter on colour with white border and dark ring (legible in light and dark). The popup gives
  name, type and "¿Me llega el agua aquí?" (Will the water reach me here?).
- The search shows a "Lugares de referencia" (Reference places) group while typing (from 3 letters), with "cerca de Barrio, Ciudad" (near Neighbourhood, City).
  Another group (neighbourhoods and cities) can coexist: each group has its title.
- Outside any area with a map it says "sin mapa de agua" (no water map) and in which cities there is one. The list comes from the published
  files. In the zones and in the corridor the notice is always visible; the details of the test are collapsed (S31).
- Defences: "Detrás de la costanera o defensa: protegido mientras el río en X no supere ~N m (estimado…)" (Behind the riverfront road or flood defence: protected as long as the river at X does not exceed ~N m (estimated…)). If the latest reading
  already exceeds N, "no cuentes con esa protección" (do not count on that protection) is added.
- Orange streets have their own checkbox (on by default); red and violet do not change.

## Corridor and legend (S31)

- The 90 m stretches are downloaded only when the map is moved or zoomed out (zoom ≥ 8); they are not fetched while centred and zoomed in
  on Greater Asunción.
- The street lines (red, orange, violet) appear in the legend —and in the exported image— only if the view touches the area with streets;
  if it also shows other places, it states «(solo en Gran Asunción y Limpio)» *("only in Greater Asunción and Limpio")*.
