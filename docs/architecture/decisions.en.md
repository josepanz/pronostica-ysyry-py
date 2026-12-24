# Architecture decisions (summarised ADRs)

**Idioma / Language:** [Español](decisions.md) · [English](decisions.en.md)

ADR-001..008 of the original specification remain in force except for what is replaced here.

- **ADR-001 (replaced)** — GitHub is the primary, public repository; GitLab may be a mirror.
- **ADR-009 — Static-first.** Free production: GitHub Actions runs pipelines (cron) and publishes
  versioned JSON/CSV/COG artefacts in `data/published/v1`; Next.js is exported statically to GitHub
  Pages. The FastAPI + PostGIS API (ADR-002/003) is the self-hosted path and consumes the same
  artefacts. Reason: zero cost, no server to maintain, available from day 1.
- **ADR-010 — Single data contract** in `contracts/` (JSON Schema). Web, pipelines and API are
  validated against it. Incompatible changes ⇒ `v2`.
- **ADR-011 — Cumulative DMH series.** DMH exposes 15 days; the pipeline does an idempotent *upsert* by
  date, keeps revisions and never deletes. Gaps are published as `gaps`, they are not interpolated.
- **ADR-012 — DEM in the browser.** Copernicus GLO-30 clip (COG) per configurable bbox,
  published as a static file and sampled with geotiff.js. No tile server in 0.1.
- **ADR-013 — Name Pronostica Ysyry PY** (2026-12-20, chosen by the owner): "Pronostica" gives a generic brand for adding modules (water, rain, drought, heat) and identifies the initiative as independent; "Ysyry" (Guarani: current of water, river) gives it identity. The DMH has an official "Proyecto Ysyry" (meteorologia.gov.py/ysyry): for that reason the name is never used as just "Ysyry", the permanent notice of an unofficial citizen initiative is kept, and no forecast is published without validation and safeguards. History: LFI → Ysyry → Pronostica PY → Pronostica Ysyry PY.
- **ADR-014 — Libraries**: Apache ECharts charts; MapLibre GL JS + OpenFreeMap map (configurable);
  Plus Codes with `open-location-code`; Python: httpx, selectolax or BeautifulSoup, rasterio, pydantic.
- **ADR-015 — Public database on Supabase (free plan) + PostGIS, read API = PostgREST** (2026-12-20).
  Replaces the "FastAPI + Alembic" path of slice S2. The static site remains the main
  product; the database is a **queryable mirror** of `data/published/v1`, which remains the source
  of truth (the database can be rebuilt from it at any time). The public read API is
  Supabase's automatic REST API (PostgREST) over tables with read-only RLS for `anon` and
  `authenticated`; no write policies. FastAPI is **deferred** until logic is needed
  that PostgREST does not cover. Self-hosting: `compose.yaml` with PostGIS + PostgREST and the same schema.
  - **Migrations**: versioned plain SQL (`db/migrations/NNNN_*.sql`) applied by the loader itself
    (`python -m pronostica_pipelines db sync`) with a `schema_migrations` table (checksum). No Alembic:
    there are no ORM models to autogenerate (the tables are derived from the JSON Schema contracts) and a single
    runner serves Supabase and Compose alike.
  - **Load**: one transaction per run, idempotent upsert, prior validation against `contracts/`,
    never deletes (whatever is absent from the published data is reported).
  - **Roles**: Compose uses the same names as Supabase (`anon`, `authenticated`) so that a single
    migration and the same policies serve both; `authenticator` is the PostgREST login. PostGIS
    is installed in the `extensions` schema so as not to expose `ST_*` functions as `/rpc/*`.
  - **Secrets**: the `anon key` is public by design (security is RLS); the `service_role` and the
    connection string never go into the repo or the frontend.
- **ADR-016 — Rainfall: CHIRPS by HTTP range window + Open-Meteo in the browser** (2026-12-20; migrated to
  v3.0 in S8). Daily CHIRPS p05: the global files weigh ~12 MB per day in v3 (≈ 26 GB for 2021–today),
  so only the strips of the bbox are read by HTTP range and the areal mean is published; manual, incremental command
  `ingest chirps`. v3 `final/rnl` is the main series; `prelim/sat` goes separately
  (`rain/{area}.prelim.json`). v2.0 is withdrawn after Dec-2026 and was replaced (comparison in
  `docs/methodology/rain.md`). The Open-Meteo forecast does not go through a pipeline
  (ADR-009): the browser queries it with an in-memory cache, to respect its non-commercial use condition
  without redistributing data.
