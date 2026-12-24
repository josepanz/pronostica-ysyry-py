# Decisiones de arquitectura (ADR resumidos)

**Idioma / Language:** [Español](decisions.md) · [English](decisions.en.md)

Las ADR-001..008 de la especificación original siguen vigentes salvo lo que se reemplaza acá.

- **ADR-001 (reemplazada)** — GitHub es el repositorio primario y público; GitLab puede ser espejo.
- **ADR-009 — Static-first.** Producción gratuita: GitHub Actions ejecuta pipelines (cron) y publica
  artefactos JSON/CSV/COG versionados en `data/published/v1`; Next.js se exporta estático a GitHub
  Pages. La API FastAPI + PostGIS (ADR-002/003) es el camino self-hosted y consume los mismos
  artefactos. Motivo: costo cero, sin servidor que mantener, disponible desde el día 1.
- **ADR-010 — Contrato único de datos** en `contracts/` (JSON Schema). Web, pipelines y API se
  validan contra él. Cambios incompatibles ⇒ `v2`.
- **ADR-011 — Serie DMH acumulativa.** DMH expone 15 días; el pipeline hace *upsert* idempotente por
  fecha, conserva revisiones y nunca borra. Huecos se publican como `gaps`, no se interpolan.
- **ADR-012 — DEM en el navegador.** Recorte Copernicus GLO-30 (COG) por bbox configurable,
  publicado como archivo estático y muestreado con geotiff.js. Sin servidor de tiles en 0.1.
- **ADR-013 — Nombre Pronostica Ysyry PY** (2026-12-20, elegido por el dueño): "Pronostica" da una marca genérica para sumar módulos (agua, lluvia, sequía, calor) e identifica la iniciativa como independiente; "Ysyry" (guaraní: corriente de agua, río) le da identidad. La DMH tiene un "Proyecto Ysyry" oficial (meteorologia.gov.py/ysyry): por eso el nombre nunca se usa solo como "Ysyry", se mantiene el aviso permanente de iniciativa ciudadana no oficial y no se publica ningún pronóstico sin validación y salvaguardas. Historia: LFI → Ysyry → Pronostica PY → Pronostica Ysyry PY.
- **ADR-014 — Librerías**: gráficos Apache ECharts; mapa MapLibre GL JS + OpenFreeMap (configurable);
  Plus Codes con `open-location-code`; Python: httpx, selectolax o BeautifulSoup, rasterio, pydantic.
- **ADR-015 — Base pública en Supabase (plan gratis) + PostGIS, API de lectura = PostgREST** (2026-12-20).
  Reemplaza el camino "FastAPI + Alembic" del slice S2. El sitio estático sigue siendo el producto
  principal; la base es un **espejo consultable** de `data/published/v1`, que sigue siendo la fuente
  de verdad (la base se puede reconstruir desde ahí en cualquier momento). La API pública de lectura es
  la API REST automática de Supabase (PostgREST) sobre tablas con RLS de solo lectura para `anon` y
  `authenticated`; sin políticas de escritura. FastAPI queda **diferida** hasta que haga falta lógica
  que PostgREST no cubra. Self-hosting: `compose.yaml` con PostGIS + PostgREST y el mismo esquema.
  - **Migraciones**: SQL plano versionado (`db/migrations/NNNN_*.sql`) aplicado por el propio loader
    (`python -m pronostica_pipelines db sync`) con tabla `schema_migrations` (checksum). Sin Alembic:
    no hay modelos ORM que autogenerar (las tablas se derivan de los contratos JSON Schema) y un solo
    runner sirve igual para Supabase y para Compose.
  - **Carga**: una transacción por corrida, upsert idempotente, validación previa contra `contracts/`,
    nunca borra (lo ausente del published se reporta).
  - **Roles**: Compose usa los mismos nombres que Supabase (`anon`, `authenticated`) para que una sola
    migración y las mismas policies sirvan a ambos; `authenticator` es el login de PostgREST. PostGIS
    se instala en el esquema `extensions` para no exponer funciones `ST_*` como `/rpc/*`.
  - **Secretos**: la `anon key` es pública por diseño (la seguridad es RLS); la `service_role` y la
    cadena de conexión nunca van al repo ni al frontend.
- **ADR-016 — Lluvia: CHIRPS por ventana HTTP range + Open-Meteo en el navegador** (2026-12-20; migrado a
  v3.0 en S8). CHIRPS diario p05: los archivos globales pesan ~12 MB por día en v3 (≈ 26 GB para 2021–hoy),
  así que se leen por HTTP range solo las franjas del bbox y se publica la media areal; comando manual
  `ingest chirps` e incremental. v3 `final/rnl` es la serie principal; `prelim/sat` va aparte
  (`rain/{area}.prelim.json`). v2.0 se retira tras dic-2026 y se reemplazó (comparación en
  `docs/methodology/rain.md`). El pronóstico Open-Meteo no pasa por pipeline
  (ADR-009): lo consulta el navegador con caché en memoria, para respetar su condición de uso no comercial
  sin redistribuir datos. 

