# Roadmap

Fuente de verdad: [docs/PLAN.md](docs/PLAN.md). Estado al 2026-12-20. Leyenda: ✅ done · 🟡 in progress · ⬜ planned.

## 0.1 — Observatorio de nivel de río y punto (🟡 in progress)

| Slice | Qué | Estado |
|---|---|---|
| S0 | Repo, licencia, plan, ADRs, contratos | ✅ done |
| S1a | Pipeline DMH Asunción (acumulativo), recorte DEM, catálogo y Action de ingesta | ✅ done |
| S1b | Web estática: mapa, ubicación, ficha del punto, estación con gráfico y CSV, fuentes, evento 1983, Action de Pages | ✅ done (en Pages) |
| R | Investigación de fuentes históricas (anuarios DMH, SIAP, ANNP, inventario de estaciones) | ✅ done |
| S1c | Documentación del repo (README es/en, CONTRIBUTING, SECURITY, CoC, CITATION, DATA_LICENSES, THIRD_PARTY_NOTICES) | 🟡 in progress |
| S2 | API FastAPI + PostGIS + Alembic + Compose que carga `data/published` y sirve `/api/v1` | ⬜ planned |
| S3 | Serie histórica Asunción 2021–2025 y replay 1983 con datos | ✅ done (2021–2025; 2023 con corrección documentada). Replay 1983 con serie diaria: ⬜ planned, sin fuente descargable |
| S4 | Más estaciones DMH convencionales | ✅ done (31 convencionales; automáticas fuera de 0.1) |

**Criterios de salida de 0.1** (spec §16.2 adaptada):

- ✅ La web pública carga un mapa.
- ✅ Se consulta un punto por coordenadas, URL de Google Maps, Plus Code o clic.
- ✅ La ficha muestra elevación DSM con dataset, resolución y advertencias.
- ✅ Se ve la serie de Asunción con fecha y fuente, y se descarga en CSV.
- ✅ Existe el catálogo de fuentes con su estado.
- ✅ Existe la página 1983 con lo verificado y sus límites.
- ⬜ Tests en verde en CI para todo el repo (verificar en el último run antes de cerrar 0.1).
- ⬜ `docker compose up` (S2) levanta API + DB con los mismos datos.

## 0.5 — Contexto hidrológico y primeros baselines (⬜ planned)

- Lluvia: CHIRPS.
- Pronóstico meteorológico de referencia: Open-Meteo.
- Hidrografía: OSM + distancia a cauces ✅ (S6; MADES/SIAGUAPY evaluado, `planned` por licencia sin aclarar).
- Baselines con validación walk-forward (sin publicar pronóstico todavía).

## 1.0 — Pronóstico validado y escenarios (⬜ planned)

- Pronóstico publicado solo si supera baselines y validación walk-forward.
- Escenarios.
- Detección de agua con SAR.

Hasta que 1.0 esté cerrado, todo pronóstico figura como **no disponible: se publicará solo validado**.

## 2.x — Self-hosting y módulos adicionales (⬜ planned)

- Sin criterios de aceptación definidos en el plan todavía; se detallará cuando se cierre 1.0.
- Módulos previstos bajo la marca Pronostica Ysyry PY: lluvia, sequía y calor.

> Estimación informativa, no constituye una alerta oficial ni sustituye indicaciones de las autoridades.
