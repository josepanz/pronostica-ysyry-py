# Roadmap

**Idioma / Language:** [Español](ROADMAP.md) · [English](ROADMAP.en.md)

Fuente de verdad: [docs/PLAN.md](docs/PLAN.md). Estado al 2026-12-20. Leyenda: ✅ hecho · 🟡 en curso · ⬜ planificado.

## 0.1 — Observatorio de nivel de río y punto (✅)

S0, S1a, S1b, R, S1c, S2 (Supabase + PostgREST + Compose, ADR-015), S3 (2021–2025), S4 (31 estaciones
convencionales), CI en cada push. Pendiente de cierre formal: probar `docker compose up` de punta a punta.

## 0.5 — Contexto hidrológico y baselines (✅)

- Lluvia CHIRPS v3 (S5/S8) y Open-Meteo en el navegador.
- Hidrografía OSM y distancia a cauces (S6).
- Baselines walk-forward con test 2025 intacto (S7).

## 1.0 — Pronóstico, escenarios y satélite (🟡)

- ✅ Pronóstico operativo experimental con salvaguardas (S10); hoy solo Fuerte Olimpo.
- ✅ Escenarios de screening topográfico animados (S11) y vista ciudadana "¿Me llega el agua?" (S13).
- ✅ Aviso diario por Telegram.
- 🟡 S14 Fuentes complementarias (implementado, pendiente de validar): GloFAS (caudal 1997–hoy y pronóstico a ~200 días, 10 puntos), niveles
  aguas arriba (ANA Brasil, INA Argentina; INA Puerto Pilcomayo desde 1910 correlaciona 0,996 con Asunción), 61 registros periodísticos con cita.
- ✅ S15 Detección de agua con radar Sentinel-1 (observada, con validación parcial: no se confirmó la relación área–nivel).
- ✅ S16 Perspectiva estacional de Asunción (mínimo marzo 2027, publicada hasta ~200 días), con reentrenamiento diario.
- ✅ S20 Lluvia por lugar (Open-Meteo 16 días), anegamiento pluvial (hondonadas del DSM, separado del río), mapa con el agua del nivel más probable, rango desde/hasta con ▶, selector de ubicación único y lluvia de la cuenca alta evaluada en el backtest (ver `docs/methodology/seasonal-outlook.md`).
- ✅ S22 Retrospectiva: rango hacia atrás hasta 1910 (serie reconstruida), nivel pasado medido/reconstruido ±σ/sin dato, respuesta en pasado, ▶ pasado→futuro con fuente por cuadro y agua del satélite de ese día (±3 días) sobre el agua simulada (`/me-llega-el-agua` y `/escenarios`).
- ✅ S23 Lluvia observada: estaciones meteorológicas automáticas de la DMH (97, `emas/data.json`) y lluvia acumulada por día local (listado «Precipitación Acumulada»), ingesta horaria con historial, capa en `/mapa`, «Lluvia medida cerca» (≤ 25 km, estación al día), medido frente a pronosticado en `/pronostico` y línea en el aviso de Telegram (`docs/data-sources/dmh-emas.md`).
- ✅ S27 Perspectiva estacional evaluada en 9 estaciones del río Paraguay (publicada solo donde y hasta donde es confiable; proxy y rezago elegidos por los datos, backtest y calibración por estación), perfil del agua conducido por ellas, búsqueda nacional de lugares sin conexión (OSM, ODbL) y respuesta para lugares fuera del piloto (estación más cercana y lluvia).
- ✅ S28 Lugares de referencia (mapa y búsqueda), costaneras como barrera en el piloto (cota estimada con incertidumbre) y casilla propia para las calles naranjas. Villeta activada el 2026-12-24 con aviso «estimación más incierta» (pendiente validarla con observación local). Pendiente: mapa de agua en Concepción, Alberdi y Pilar (retirado: falsa alarma alta; falta observación local), calles y hondonadas fuera del piloto, cotas de defensas medidas (no publicadas).
- ✅ S17 Arreglos menores (contraste de botones, 404 de precarga, CHIRPS `rnl`/`sat`, pausa de Supabase).

Todo pronóstico o perspectiva se publica como **experimental, no oficial, solo de referencia**, con su
validación a la vista; el modelo se reentrena cada día con los datos nuevos.

- ✅ S29 Río Paraná y Pilcomayo/Chaco: escalas INA con niveles oficiales, respuesta por río fuera del piloto y estaciones agrupadas por río; perspectiva del Paraná evaluada y retenida (no fue confiable). Regla general: se publica hasta el último plazo con banda 10–90 % que acertó ≥ 70 %; los tramos intermedios que no llegan se avisan como «menos confiables».
- ✅ S30 «Qué dice la prensa»: recolector automático de titulares (solo RSS/sitemaps de noticias, sin claves) sobre la crecida y los anegamientos, con filtro, sin duplicados, retención de 90 días y enlace a la nota original (`docs/data-sources/noticias.md`).
- ✅ S31 Concepción, Alberdi y Pilar activadas (aviso «muy incierta») y mapa de agua grueso (90 m) del corredor de los ríos Paraguay (Vallemí → confluencia) y Paraná (confluencia → Encarnación), con falsa alarma por tramo; leyenda de calles solo donde hay calles. Pendiente: validar con observación local y cero oficial de las escalas del Paraguay.
- ✅ S34 Pronóstico corto (1–14 d) con estaciones aguas arriba/abajo y GloFAS donde gana al anterior; estaciones automáticas entran a la evaluación al cumplir 1 año. Pendiente: evaluar contra la crecida 2026–2027 completa y repetir con el test 2026.
- ✅ S33 Corrección del sesgo satelital (el azul ya no resta agua) y estaciones automáticas de nivel de la DMH (experimental).

## Baja prioridad

- ~~S18 Cauces SIAGUAPY/MADES~~ ✅ hecho: cuencas, unidades hidrográficas y red hídrica del piloto como contexto (ver `docs/data-sources/siaguapy.md`).
- ~~S19 Replay diario de 1983~~ ✅ (reconstruido a partir de Puerto Pilcomayo, con banda ±σ y el máximo documentado aparte) y ▶ que conserva el último cuadro. Estaciones automáticas DMH: **sin datos** (sin código, coordenadas ni serie; ver `docs/data-sources/dmh-automaticas.md`).

## 2.x — Módulos adicionales (⬜)

Lluvia, sequía y calor bajo la marca Pronostica Ysyry PY; se detallará al cerrar 1.0.

> Estimación informativa, no constituye una alerta oficial ni sustituye indicaciones de las autoridades.
