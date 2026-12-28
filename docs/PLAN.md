# Pronostica Ysyry PY — Plan de implementación

**Idioma / Language:** [Español](PLAN.md) · [English](PLAN.en.md)

> **Pronostica Ysyry PY**: marca genérica para sumar módulos (agua, lluvia, sequía, calor). Hoy: observatorio
> abierto de agua e inundaciones del Paraguay (iniciativa ciudadana independiente, no oficial).
> Nace de la especificación *Limpio Flood Intelligence v1.0.0* (2026-12-20), generalizada
> a todo el país: Limpio es el **área piloto**, no el alcance del producto.

Estado: **LFI 0.1 → Pronostica Ysyry PY 0.1 en curso.** Este archivo es la fuente de verdad del plan; cada slice
se marca al cerrarse y se valida contra el código, no contra el reporte del agente.

---

## 1. Hallazgos verificados (2026-12-20)

| Fuente | Verificado | Implicancia |
|---|---|---|
| DMH `nivel-rio/vermas_convencional.php?code=2000086218` (Asunción) | HTTP 200. Tabla HTML `#theDataTable` con **solo los últimos 15 días** (`<span>DD-MM-YYYY</span>` / `<span>8.26m</span>`). El formulario histórico `desde/hasta` está **comentado** en el HTML; consultas con esos parámetros devuelven la tabla vacía. Sin robots.txt (404). | Fuente real para **datos actuales**. El histórico se construye **acumulando** a diario (ventana de 15 días ⇒ tolera hasta 14 días de fallas sin huecos). **No sirve para 1983.** |
| DMH `nivel-rio/indexconvencional.php`, `indexautomatica.php` | Existen. | Índice de estaciones a inventariar (slice R). |
| DMH Anuarios Hidrológicos 2021–2025 (PDF con texto) | Serie diaria real solo 2021–2025; 1904–2020 no publicado. | S3 ingiere anuarios; pedir 1904–2020 formalmente a la DMH. Ver `data-sources/research-2026-12-20.md`. |
| ANNP `?p=22784` | Devuelve 44 bytes a clientes automáticos (bloqueo/desafío). | El máximo 9,01 m de 1983 queda **"documentado, pendiente de verificación"** hasta validarlo manualmente. |
| SIAP indicador 43 | HTTP 200; la sección "Descargar" se arma por JS. | Investigar mecanismo de descarga (slice R). |
| Copernicus DEM GLO-30 en AWS Open Data (`copernicus-dem-30m`, COG, sin auth) | HTTP 200 (`Copernicus_DSM_COG_10_S26_00_W058_00_DEM`). | DEM real disponible gratis desde el día 1. |

Lectura actual al 20-12-2026: Asunción **8,26 m** y en subida (DMH). El producto es relevante hoy.

## 2. Contradicciones con la especificación y decisiones (ver `architecture/decisions.md`)

1. **Nombre**: LFI → **Pronostica Ysyry PY**, alcance nacional (ver ADR-013).
2. **GitHub es primario** (la spec dice GitLab). GitLab puede ser espejo después.
3. **Publicación gratis desde el día 1 ⇒ arquitectura *static-first***: GitHub Actions (cron)
   ejecuta los pipelines Python y publica JSON/CSV versionados; la web Next.js se exporta estática a
   GitHub Pages y lee esos archivos. FastAPI + PostGIS + Docker Compose se mantienen para
   self-hosting y se construyen en el slice 2 **leyendo los mismos artefactos publicados** (un único
   contrato de datos, `contracts/`).
4. **1983 sin serie diaria por ahora**: el replay de 0.1 muestra lo verificado (pico anual
   documentado + huecos de evidencia) y la serie se agrega cuando el slice R encuentre una fuente
   descargable con licencia clara. No se inventa ni se interpola.
   (S19, 2026-12-21: la serie diaria reconstruida de Asunción cubre 1983, así que `/eventos/1983` muestra un replay diario
   **reconstruido** con banda ±σ y el máximo documentado aparte; sigue sin haber serie *medida*.)

## 3. Arquitectura 0.1

```
GitHub Actions (cron diario)            GitHub Pages
  pipelines/ (Python 3.12)               apps/web (Next.js export estático)
   ├─ adapters/dmh  ──► data/published/v1/*.json|csv ──► /data/v1/...  ◄── MapLibre + ECharts
   ├─ dem/ (Copernicus GLO-30 COG recorte)  dem/*.tif ──► geotiff.js (muestreo en el navegador)
   └─ catalog (sources + ingestion runs)
```

- Contrato de datos publicado: `contracts/*.schema.json` (JSON Schema 2020-12). Es el mismo que
  expondrá `/api/v1` en el slice 2. **Cualquier cambio de contrato pasa primero por acá.**
- Tiles base: OpenFreeMap (sin clave, atribución OSM) configurable por variable de entorno.
- Geocodificación por texto: Nominatim público desde el navegador, 1 req/s, sin autocompletar,
  caché local, opcional. Coordenadas, DMS, URL de Google Maps y Plus Code se resuelven **sin red**.

## 4. Slices (cada uno de extremo a extremo, con tests y docs)

| # | Slice | Ejecuta | Valida | Estado |
|---|---|---|---|---|
| S0 | Repo, licencia, plan, ADRs, contratos | Opus | — | ✅ |
| S1a | Pipeline DMH Asunción (acumulativo) + DEM recorte + catálogo + Action de ingesta | Sonnet | Opus | ✅ |
| S1b | Web estática: mapa, entrada de ubicación, ficha del punto (DEM), estación + gráfico + CSV, fuentes, evento 1983, Action de Pages | Sonnet | Opus | ✅ (en Pages) |
| R | Investigación de fuentes históricas (anuarios DMH, SIAP, ANNP, inventario de estaciones DMH) | Sonnet | Opus | ✅ |
| S1c | Docs de repo (README es/en, CONTRIBUTING, SECURITY, CoC, CITATION, DATA_LICENSES, THIRD_PARTY_NOTICES) | Haiku | Opus | ✅ |
| S2 | Base Supabase (PostGIS) + API REST PostgREST + Compose self-host; loader `db sync` de `data/published` (ADR-015; FastAPI diferida) | Sonnet | Opus | ✅ conectado a Supabase (ibhbmoyoxkiepzmtvqwz), sync diario |
| S3 | Serie histórica Asunción (desde la fuente que encuentre R) + replay 1983 con datos | Sonnet | Opus | ✅ 2021–2025 (2023 publicado con corrección documentada del 03-01-2023: `0,25` → −0,25 m, `quality: estimated`, decisión del dueño 2026-12-20; extremos 2023 = ANNP 5,35 / −0,25; ver `corrections/` y `docs/data-sources/anuarios.md`) |
| S4 | Más estaciones DMH (todas las convencionales/automáticas con acceso permitido) | Sonnet | Opus | ✅ **31 estaciones convencionales**: ingesta diaria 1 request/estación con 2 s de pausa y un run por estación (`dmh-convencional-<código>`); 16 con ubicación (coordenadas solo de los anuarios, `precision: source`) y 15 `location: null`; anuarios generalizados a las 16 estaciones con tabla (cada estación-año se publica solo si valida; las que no validan se omiten y se reportan); regla `suspect` documentada en `docs/data-sources/quality.md`; web: `/estaciones`, mapa con nota de estaciones sin ubicación. Automáticas (`indexautomatica.php`) siguen fuera: sin código, sin coordenadas, sin serie (ver R). |
| 0.5-a | Baselines de pronóstico de nivel: evaluación retrospectiva honesta (rolling-origin, test 2025 aparte), `evaluate baselines`, contrato `evaluation`, página `/pronostico`, `docs/methodology/` | Sonnet | Opus | ✅ solo evaluación; **sin pronóstico operativo** (hueco 2026-01..2026-12-05) |
| S5 | 0.5 lluvia: CHIRPS v3.0 areal diaria (migrado desde v2.0 en S8) (`ingest chirps`, manual) + Open-Meteo en el navegador + gráfico lluvia/nivel en Asunción (ver `docs/methodology/rain.md`, ADR-016) | Sonnet | Opus | ✅ (sensibilidad `rnl` vs `sat`: pendiente en S17) |
| S6 | 0.5 — Hidrografía OSM (piloto detallado + ríos de Paraguay), distancia al curso de agua más cercano en la ficha, SIAGUAPY evaluado | Sonnet | Opus | ✅ ver `docs/methodology/geospatial.md` (SIAGUAPY: shapefiles sin licencia/escala declaradas ⇒ `planned`, no se publica) |
| S10 | Pronóstico operativo EXPERIMENTAL de nivel con salvaguardas: modelos con rezagos ≤ L y en diferencias, intervalos conformal, `forecast run` diario (paso del cron), contrato `forecast`, bloque en `/pronostico` y en cada estación, historial verificado | Sonnet | Opus | ✅ ver `docs/methodology/forecasting.md`; hoy solo se publica Fuerte Olimpo (intervalo no calibrado); Asunción, Concepción, Rosario y Villeta quedan `withheld` (nivel actual fuera del rango de entrenamiento) |
| S11 | Escenarios hipotéticos de screening topográfico: `connect_level` (priority-flood) sobre el DSM, cero de escala de Asunción (54,04 m, CEMIT-UNA 2024) con incertidumbre, proyección estimativa del nivel (DMH / tendencia con banda por backtest / manual), `/escenarios` con capa WebGL2 animada y ficha del punto (ver `docs/methodology/flood-simulation.md`) | Sonnet | Opus | ✅ (verificado en Chrome headless con SwiftShader; sin GPU real) |
| S7 | Baselines walk-forward (persistencia, tendencia, media móvil, Ridge, AR, HGB), test 2025 intacto, MASE | Sonnet | Opus | ✅ |
| S8 | CHIRPS v3, espejo en Supabase, simulación animada | Sonnet | Opus | ✅ |
| S12 | Rediseño visual y responsive (tokens, modo oscuro, verificación visual con Playwright) | Sonnet | Opus | ✅ |
| S13 | Vista ciudadana `/me-llega-el-agua` (lugares guardados, fechas a 14 días, 🟢🟡🔴, mapa) + aviso diario por Telegram | Sonnet | Opus | ✅ |
| CI | Workflow `ci` en cada push/PR: ruff + pytest, eslint + tsc + vitest + build | Opus | — | ✅ |
| S14 | **Fuentes hidrológicas complementarias**: GloFAS v4 vía Open-Meteo Flood API (10 puntos del río Paraguay: reanálisis 1997–2025-05, archivo operativo desde 2023-06 y pronóstico de ensamble a ~200 días, `ingest glofas`, diario; CC BY 4.0, uso no comercial); niveles aguas arriba/vecinos con acceso público verificado: ANA Brasil (Ladário desde 1900, Porto Murtinho desde 1939) e INA Argentina (Puerto Pilcomayo desde 1910, Puerto Formosa desde 2006) (`ingest ana`/`ingest ina`, diario); 61 registros periodísticos curados con cita, URL y verificación (`ingest press`); evaluación caudal↔nivel (`evaluate glofas-fit`: **ajuste pobre**, ver `docs/data-sources/glofas.md`); espejo en base (migración 0003); gráfico en la ficha de estación | Sonnet | Opus | 🟡 implementado, pendiente de validar por Opus (ver hallazgos: Puerto Pilcomayo INA r = 0,996 con Asunción desde 1910; GloFAS↔nivel pobre) |
| S15 | **Detección de agua con radar satelital**: Sentinel-1 RTC (Planetary Computer, STAC anónimo) sobre el área piloto, máscara de agua por pasada (umbral VV con Otsu, validado), serie de área anegada desde 2015 y desde el inicio del evento, capa "agua observada" con fecha en el mapa, contraste con el screening del DSM | Sonnet | Opus | ✅ (2026-12-21: 504 pasadas 2015–2026, 276 completas; **validación parcial**: cauce en aguas bajas 74 % (mediana), F1 vs JRC 0,70; **relación área anegada vs nivel de Asunción NO confirmada** (Spearman −0,02, n=129); 2020 anómalo sin explicar; Otsu acotado a −14 dB en 79 % de las pasadas; ver `docs/methodology/sar-water.md`) |
| S16 | **Perspectiva estacional hasta marzo 2027 (y hasta ~200 días)**: serie reconstruida de Asunción (DMH + proxy Puerto Pilcomayo, 1910–hoy), 7 modelos con backtest rolling-origin desde 1945, bandas p10/p50/p90 calibradas (CQR), selección por horizonte contra persistencia y climatología, reentrenamiento diario (`forecast outlook` en `ingest.yml`), historial verificado contra lo observado, sección en `/pronostico`, fechas > 14 días en `/me-llega-el-agua` y fuente «Perspectiva» en `/escenarios` (mismo ayudante `lib/outlook/shared.ts`). Ver `docs/methodology/seasonal-outlook.md` | Sonnet | Opus | ✅ validado por Opus 2026-12-20 (empalme con la regla DMH a 14 días y proxy verificados; solo Asunción; a ≥ 130 días la ventaja sobre la línea base se pierde en 2018–2026 y las bandas cubren < 55 %) |
| S17 | Menores: contraste de botones (compartir ubicación y otros), 404 de precarga RSC, sensibilidad CHIRPS `rnl` vs `sat`, política de pausa de Supabase documentada | Sonnet | Opus | 🟡 |
| S20 | **Lluvia y anegamiento pluvial**: pronóstico de lluvia por zona (Open-Meteo, probabilidad y mm horarios a 16 días) y lluvia estacional; hondonadas y escurrimiento sobre el DSM (depresiones, acumulación de flujo); aviso de anegamiento por lluvia separado del riesgo fluvial; red pluvial solo con datos abiertos (OSM) y advertencia de que falta la oficial; lluvia de la cuenca alta (CHIRPS + pronóstico) como variable de la perspectiva S16 si mejora el backtest. Se integra en todo lo que usa el modelo: `/me-llega-el-agua`, `/escenarios`, `/pronostico`, fichas técnicas y aviso de Telegram. **Incluye un selector de ubicación único** (`LocationPicker`) en todas las pantallas que piden un lugar (`/mapa`, `/me-llega-el-agua`, `/escenarios`, fichas): coordenadas en cualquier formato, link de Google Maps/OSM/Apple, Plus Code, "usar mi ubicación", clic o arrastre del marcador en el mapa, lugares guardados y link para compartir, con el mismo parser y la misma URL en todas | Sonnet | Opus | ✅ (ver notas) |
| S22 | **Retrospectiva**: rango «desde» hacia atrás hasta la primera fecha con nivel (Asunción 1910-01-02: DMH + proxy Puerto Pilcomayo con σ), atajos del pasado, nivel y texto en pasado con un ayudante único, fuente «Histórico» en `/escenarios`, ▶ pasado→futuro (día / semana / mes / trimestre) con la fuente de cada cuadro, agua del satélite de ese día (±3 días, solo máscaras publicadas) | Sonnet | Opus | ✅ ver `docs/methodology/flood-simulation.md` §S22 |
| S18 | Cauces SIAGUAPY/MADES: se usan si aportan lo que falta (decisión del dueño 2026-12-20), con atribución y la licencia/condiciones que tengan documentadas | Sonnet | Opus | ✅ 2026-12-21: `ingest hydro-siaguapy`, capas `siaguapy-*`, panel en `/mapa` y cuenca/unidad/curso con nombre en la ficha; sin licencia explícita (ver docs/data-sources/siaguapy.md); Humedales excluido |
| S19 | **Replay diario de 1983 + error de ▶ + estaciones automáticas DMH**: (1) ▶ de `/me-llega-el-agua` y `/escenarios` con una máquina de estados pura (`lib/citizen/playback.ts`): al terminar o pausar, el mapa, la cabecera, la respuesta y los marcadores se quedan en el último cuadro («hasta») hasta que la persona cambie algo; `/escenarios` además corta el barrido «Animación» y lo lleva a t = 1 al cambiar fecha o rango; (2) `/eventos/1983`: gráfico diario ene–dic 1983 reconstruido (Puerto Pilcomayo, INA) con banda ±σ, máximo documentado 9,01 m (29-05-1983, DMH/ANNP) marcado aparte, diferencia −0,18 m explicada (offset de época) y botón «Ver la crecida de 1983 en el mapa» (`/escenarios`, 1 abr → 30 jul 1983) con la nota del relieve de hoy; (3) estaciones automáticas DMH: reverificadas, **siguen sin código, coordenadas ni serie** → `planned (sin datos)`, ver `docs/data-sources/dmh-automaticas.md` | Sonnet | Opus | 🟡 implementado 2026-12-21; pendiente de validar por Opus (la falla de «mapa limpio al terminar ▶» no se reprodujo en Chromium headless: ver notas) |
| S23 | **Lluvia observada (estaciones automáticas DMH)**: `ingest emas` (foto `emas/data.json` + lluvia acumulada por día local de `precipitacion-automatica/data.php`, con historial y revisiones), `emas.yml` cada hora, contratos `emas-stations`/`emas-latest`/`emas-daily`/`emas-recent`; capa «Lluvia observada (estaciones DMH)» en `/mapa`, «Lluvia medida cerca» (≤ 25 km, estación al día) en la ficha del punto y en `/me-llega-el-agua`, medido-vs-pronosticado en `/pronostico` y línea en el aviso de Telegram; semántica inferida y documentada en `docs/data-sources/dmh-emas.md` | Sonnet | Opus | ✅ 2026-12-21 |
| S24 | **Simulación de inundación más realista**: (1) terreno sin edificios ni árboles (FABDEM, CC BY-NC-SA 4.0) en vez del DSM; (2) calibración del desvío vertical con agua observada (Sentinel-1 y Sentinel-2 MNDWI; IoU / acierto / falsa alarma, antes y después, por terreno); (3) superficie del agua entre estaciones de la DMH (ceros estimados con incertidumbre, `water-profile.json`); (4) cauces OSM «quemados» en el terreno; (5) calles y rutas probablemente anegadas en el mapa y «calles cerca con agua» en cada lugar; (6) colores por profundidad con un solo ayudante; `flood build`, contratos `water-profile`, `flood-calibration`, `pilot-roads` | Sonnet | Opus | ✅ 2026-12-23 (ver `docs/methodology/flood-simulation.md` §S24) |
| S27 | **Perspectiva en todo el río Paraguay y búsqueda nacional**: (1) perspectiva estacional de Bahía Negra, Fuerte Olimpo, Vallemí, Concepción, Rosario, Villeta, Alberdi y Pilar (`outlook/stations.py`: proxy elegido por error fuera de muestra entre Pilcomayo, Formosa, Ladário, Porto Murtinho y Asunción, con rezago, regresión, σ y extensión hacia atrás; mismo zoo de modelos, backtest, selección y margen CQR; falla suave por estación; ≈ 70–105 s por estación); (2) selector de estación en `/pronostico`, perspectiva en cada ficha de estación, y el perfil del agua (S24) conducido por la perspectiva propia de cada estación en fechas de perspectiva (`stationLevelsOn`); (3) índice estático de lugares de Paraguay (OSM/Overpass, ODbL) con búsqueda sin acentos y tolerante a errores en `LocationPicker`, `places build`; (4) lugares fuera del piloto: estación DMH más cercana, nivel de hoy, perspectiva, lluvia y aviso de que el mapa del río no cubre la zona (Paraná/Chaco: sin datos de río) | Sonnet | Opus | ✅ 2026-12-23 (ver `docs/methodology/seasonal-outlook.md` §S27, `flood-simulation.md` §S27, `docs/data-sources/admin-boundaries.md`) |
| S26 | **Experiencia de usuario**: divulgación progresiva (un solo componente `Disclosure`: «Cómo se calcula», «Fuentes y límites», «Ver más»; atribuciones obligatorias en una línea visible), guía paso a paso de una sola vez por navegador (`/me-llega-el-agua` 6 pasos, `/escenarios` 4), y compartir/descargar la simulación: Web Share + WhatsApp + enlace que reproduce lugar/rango/fecha/caso, imagen PNG, video corto (MediaRecorder, MP4/WebM) y GIF (gifenc) con cabecera de fechas, leyenda, marcadores y aviso «experimental, no oficial». Reglas en `docs/ux.md` | Sonnet | Opus | ✅ 2026-12-23 |
| S25 | **Contexto ciudadano**: períodos de retorno del nivel de Asunción (tabla del BID IDB-TN-02494 Tabla 4 p. 74 + análisis propio GEV/Gumbel con IC por bootstrap, `ingest return-periods`, contrato `return-periods`), estado del río y barra «¿qué tan seguido llega el río a esta altura?» en la portada, panel «El río en otras ciudades» (nivel, cambio a 7 días y tendencia de las estaciones del río Paraguay, con el aviso de que las escalas no son comparables), familias evacuadas/afectadas con cita, fecha y enlace (`curated/affected.yml`, `ingest affected --verify`, contrato `affected`), teléfonos de emergencia verificados en fuente oficial y «Comparar años» (hasta 5, observado vs reconstruido, tabla de picos) en `/estaciones/[Asunción]` | Sonnet | Opus | ✅ 2026-12-23 |
| S29 | **Río Paraná y Pilcomayo/Chaco**: escalas INA del Paraná con niveles oficiales de alerta/evacuación, evaluación de perspectiva corta (≤ 45 días) en el Paraná (hoy retenida), regla general de horizonte (último plazo con cobertura ≥ 70 %) y aviso «menos confiable» en los tramos intermedios, respuesta fuera del piloto con el río que corresponde (nivel, tendencia, escala vecina, perspectiva) y estaciones agrupadas por río | Sonnet | Opus | ✅ 2026-12-24 |
| S30 | **Titulares de prensa**: `ingest news` (RSS y sitemaps de noticias de 6 medios, robots.txt respetado; solo título, medio, fecha, enlace y resumen del feed), workflow `noticias` 4×/día, contrato `news` y bloque «Qué dice la prensa» en la portada | Sonnet | Opus | ✅ |
| S28 | **Lugares, corredor y costaneras**: lugares de referencia de OSM en el mapa y en la búsqueda (`ingest poi`, semanal); costaneras y terraplenes como barrera con cota estimada (FABDEM); casilla propia para las calles naranjas; mapa de agua del corredor: solo Villeta activa (con aviso «estimación más incierta»); Concepción, Alberdi y Pilar retiradas (`curated/flood_zones.yml`) | Sonnet | Opus | ⏳ implementada, pendiente de revisión (ver `docs/methodology/flood-simulation.md` §S28) |
| S31 | **Nivel del agua en todo el corredor**: activar Concepción, Alberdi y Pilar con aviso; `flood corridor` (FABDEM 90 m, ríos Paraguay y Paraná, ceros oficiales en el Paraná, calibración Sentinel-2 por tramo), contrato `flood-corridor`, web perezosa por tramo y aclaraciones; leyenda de calles | Sonnet | Opus | ⏳ implementada, pendiente de revisión (`docs/methodology/flood-simulation.md` §S31) |
| S33 | **Corrección del sesgo satelital** (desvío aplicado = máx(medido, 0), observación de campo) y **estaciones automáticas DMH** de nivel (ingesta, /estaciones, fuera del mapa). | Sonnet | Opus | ⏳ implementada, pendiente de revisión |
| S34 | **Río arriba y abajo en el pronóstico corto** (1–14 d): vecinas DMH/ANA/INA/GloFAS con rezago físico, historia 1975+, adopción solo si gana en backtest y test; más estaciones; automáticas listas para entrar. | Sonnet | Opus | ⏳ implementada, pendiente de revisión |

**Salida de 0.1** (spec §16.2 adaptada): la web pública carga un mapa; se puede consultar un punto
por coordenadas/URL/Plus Code/clic; la ficha muestra elevación DSM con dataset, resolución y
advertencias; se ve la serie de Asunción con fecha y fuente y se descarga en CSV; existe el catálogo
de fuentes con su estado; existe la página 1983 con lo verificado y sus límites; tests en verde;
`docker compose up` (S2) levanta API + DB con los mismos datos.

Después de 0.1: 0.5 (CHIRPS, Open-Meteo, hidrografía MADES/OSM, distancia a cauces, baselines con
walk-forward) ✅, 1.0 (pronóstico validado, escenarios ✅, detección SAR → S15, perspectiva estacional → S16).

## 5. Reglas para todos los agentes

- No inventar datos, coordenadas, umbrales, métricas ni capacidades de fuentes. Si falta algo:
  `null` + nota en `limitations`.
- Datos sintéticos solo en `**/fixtures/**`, con `"synthetic": true` o comentario equivalente.
- Los puntos de prueba privados de Limpio de la especificación **no** se escriben en el repo.
- Scraping respetuoso: 1 request por fuente por corrida, User-Agent identificable
  (`PronosticaYsyryPY/0.1 (+https://github.com/josepanz/pronostica-ysyry-py)`), timeout, sin reintentos agresivos.
- Toda pantalla con estimaciones lleva: *"Estimación informativa, no constituye una alerta oficial
  ni sustituye indicaciones de las autoridades."*
- Los agentes **no commitean**: Opus valida y commitea.

### Notas de cierre S20 (2026-12-20)
- ✅ Mapa con el agua del nivel más probable (azul), rayado ámbar «podría llegar» visible por defecto y ocultable, línea «hoy»; sí/no por lugar; regla 🟢🟡🔴 nueva con tests.
- ✅ Rango desde/hasta + ▶ que respeta el rango y viaja en el enlace; `LocationPicker` único (`/mapa`, `/me-llega-el-agua`, `/escenarios`); lluvia por lugar (Open-Meteo, 16 días).
- ✅ Anegamiento por lluvia (hondonadas del DSM, solo piloto; sin validar con eventos; red pluvial oficial no pública, no modelada). Umbrales de lluvia fuerte generales y NO oficiales (`docs/methodology/pluvial.md`).
- ⚠️ Lluvia de la cuenca alta: evaluada (CHIRPS v3 mensual) y **no integrada**: mejora mixta, dentro del ruido (`docs/methodology/seasonal-outlook.md`).
- Aviso de Telegram: lluvia fuerte para Gran Asunción y una línea de perspectiva. - ✅ (cierre de pendientes) Lluvia en las pantallas técnicas: ficha del punto de `/mapa` (16 días + estado de hondonada), `/estaciones/[id]` con ubicación (7 días; sin ubicación: nota) y `/pronostico` (Gran Asunción, 16 días, con la aclaración de que la lluvia local y la de la cuenca alta no entran al pronóstico del nivel). Capa opcional «Zonas donde se junta el agua de lluvia» (apagada por defecto) en `/mapa`, `/me-llega-el-agua` y `/escenarios`, con los drenes de OSM en el mismo panel. Código compartido: `lib/rain/`, `lib/pluvial/`.
- Pendiente: pronóstico de lluvia estacional no incorporado (no hay uno gratuito y evaluable).
