# Public database (Supabase + PostGIS) — operation

**Idioma / Language:** [Español](database.md) · [English](database.en.md)

Decision: [ADR-015](../architecture/decisions.en.md). Summary: `data/published/v1` is the source of truth;
the database is a **queryable mirror** that is rebuilt from it. The read API is PostgREST
(automatic in Supabase). Without the database, the static website keeps working.

```
GitHub Actions (cron) ─ ingest ─► data/published/v1 ─► (commit) ─► GitHub Pages
                                        │
                                        └─ db sync ─► Postgres+PostGIS (Supabase o Compose) ─► PostgREST (/rest/v1)
```

## Schema

`db/migrations/0001_init.sql`: `data_source`, `hydro_station` (`location geometry(Point,4326)`, nullable),
`hydro_observation` (PK `station_id, observed_on`), `observation_revision`, `ingestion_run`
(PK `id, dataset`: in `runs.json` the yearbook runs of the same instant share `id`),
`historical_event`, `annual_extreme`, `data_correction`, `dem_dataset` (metadata only, no raster) and the view
`station_latest`. RLS active on all of them; `anon` and `authenticated` only have `SELECT`. The key tables and columns
carry a `COMMENT` in Spanish (PostgREST publishes them in the OpenAPI).

`db/migrations/0002_rain_hydro_models.sql` (S8) adds:

| Table / function | Content |
|---|---|
| `rain_area` | `id`, `bbox geometry(Polygon,4326)` of each area with areal rainfall. |
| `rain_observation` | PK `(area_id, observed_on, dataset_version)`; `value_mm`, `cells_used`. The final and the **preliminary** series (`rain/*.prelim.json`) coexist: `dataset_version` says which is which. |
| `hydro_layer` | Manifest of each OSM layer (`osm-pilot`, `osm-py-rivers`): exact query, licence, attribution, `bbox`, `files` (sha256). |
| `water_feature` | PK `(layer_id, id)`; `kind`, `name`, `geom geometry(Geometry,4326)`. GiST indexes on `geom` and on `geom::geography`. ~12,4 thousand features. |
| `model_evaluation` | PK `(station_id, generated_at)`; `payload jsonb` = complete retrospective evaluation (it is NOT an operational forecast). |
| `model_metric` | Metrics in flat rows (PK `station_id, generated_at, period, model, horizon, subset`): `mae`, `rmse`, `bias`, `mase`, `n`, `coverage_p10_p90`. |
| `nearest_water(lat, lon, max_km default 20)` | `STABLE`, `SECURITY INVOKER`; the 3 nearest water features with `distance_m` (geography). `/rpc/nearest_water`; `EXECUTE` only for `anon`/`authenticated`. |

Same security pattern as 0001 (RLS, `REVOKE ALL` + `GRANT SELECT` + policy). `db sync` loads these tables
in the same transaction and validates each file against its contract; for the hydrographic layers it also verifies
the `sha256` and the `feature_count` of the manifest. It is a distance to simplified OSM geometries: for reference only,
it is not a flood risk study.

Migrations: plain SQL applied by the loader itself (`schema_migrations` with checksum; an already applied migration
cannot be edited: the next one is created). Alembic was avoided: there are no ORM models to autogenerate and a
single runner serves Supabase and Compose alike.

## Loader

```bash
DATABASE_URL=postgresql://... python -m pronostica_pipelines db sync
```

It applies pending migrations, validates the whole of `data/published/v1` against `contracts/` and does an idempotent
upsert in **one** transaction. It never deletes: if a station/observation exists in the database but not in the published
data, it reports it (`⚠ ... ausentes del published` (absent from the published data)). It prints rows inserted (`+`), updated (`~`) and unchanged (`=`).
Without `DATABASE_URL` it fails with a clear message.

## Creating the Supabase project (dashboard steps)

1. <https://supabase.com/dashboard> → **New project** (Free plan). Choose a nearby region (e.g. São Paulo) and save the database password.
2. **Database → Extensions** → enable **postgis** (schema `extensions`). The migration also runs `CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions`.
3. **Connect** (top button) → *Session pooler* tab → copy the string (port **5432**, user `postgres.<ref>`, host `*.pooler.supabase.com`) and replace the password. **Use the Session pooler and not the direct connection**: the direct one is IPv6 and the GitHub Actions runners only have IPv4.
4. GitHub → repo → **Settings → Secrets and variables → Actions → New repository secret**: `SUPABASE_DB_URL` = that string.
5. **Actions → ingest → Run workflow** (dispatch). The *Sincronizar base (Supabase)* (sync database) step runs only if the secret exists; if not, it emits a warning and does not fail.
6. **Project Settings → API**: note down the *Project URL* and the **anon** key.

> The first load can also be done from your machine with the same string: `DATABASE_URL=... python -m pronostica_pipelines db sync`.
> Not yet verified on a real Supabase project: the migration was tested on Postgres 16 + PostGIS 3.5 (Compose); the Supabase differences (`extensions` schema, pre-existing `anon`/`authenticated` roles, default privileges) are handled in the SQL but need to be confirmed on the first load.

## Querying the public API

Base: `https://<ref>.supabase.co/rest/v1/` with headers `apikey: <anon key>` and `Authorization: Bearer <anon key>`.
The **anon key is public by design** (it can go in the frontend): security lives in RLS. The **`service_role` key
and the connection string NEVER go into the repo or the frontend** (the service role bypasses RLS).

```bash
API=https://<ref>.supabase.co/rest/v1; K=<anon key>
curl "$API/hydro_station?select=id,name,lat,lon&limit=3" -H "apikey: $K" -H "Authorization: Bearer $K"
curl "$API/station_latest" -H "apikey: $K" -H "Authorization: Bearer $K"
curl "$API/hydro_observation?station_id=eq.dmh-2000086218&order=observed_on.desc&limit=30" -H "apikey: $K" -H "Authorization: Bearer $K"
curl "$API/hydro_observation?station_id=eq.dmh-2000086218&observed_on=gte.2023-01-01&observed_on=lte.2023-12-31" -H "apikey: $K" -H "Authorization: Bearer $K" -H "Accept: text/csv"
```

Rainfall, hydrography and models (S8), with the publishable key of the public instance:

```bash
API=https://ibhbmoyoxkiepzmtvqwz.supabase.co/rest/v1; K=sb_publishable_U_wIAEqJVoLvxueI-GVX0g_MaILOGe5
# lluvia areal diaria (mm); dataset_version distingue final y PRELIMINAR
curl "$API/rain_observation?area_id=eq.gran-asuncion-limpio&order=observed_on.desc&limit=10" -H "apikey: $K"
# capas hidrográficas y elementos de agua
curl "$API/hydro_layer?select=layer_id,feature_count,license" -H "apikey: $K"
curl "$API/water_feature?layer_id=eq.osm-py-rivers&select=id,kind,name&limit=5" -H "apikey: $K"
# 3 elementos de agua más cercanos a un punto (Asunción), con distancia en metros
curl "$API/rpc/nearest_water?lat=-25.17&lon=-57.49" -H "apikey: $K"
curl "$API/rpc/nearest_water?lat=-25.17&lon=-57.49&max_km=5" -H "apikey: $K"
# evaluación retrospectiva (métricas planas) de una estación
curl "$API/model_metric?station_id=eq.dmh-2000086218&period=eq.test&subset=eq.all&horizon=eq.1&select=model,mae,rmse,mase" -H "apikey: $K"
```

The `rpc` functions are invoked with GET (they are `STABLE`) or POST; writing to the tables (POST/PATCH/DELETE) returns 401.

`location` is returned as GeoJSON; `lat`/`lon` are derived columns. A query for a date with no data
(e.g. 1983 at Asunción: there is no daily series) returns `[]`, not an error. Writing (POST/PATCH/DELETE) returns 401.

## Self-hosting with Docker Compose

```bash
cp .env.example .env          # cambie POSTGRES_PASSWORD si expone el servicio
docker compose up -d db api   # PostGIS 16-3.5 + PostgREST v12.2.12 en 127.0.0.1:3000
docker compose --profile sync run --rm --build loader   # migraciones + carga de data/published/v1
curl "http://localhost:3000/station_latest?limit=3"
docker compose down           # conserva el volumen `pgdata` (down -v lo borra)
```

Without `make` (Windows): the same commands; with `make`: `up`, `down`, `logs`, `sync`, `test`, `lint`.

**Compose ↔ Supabase difference**: in Supabase the `anon`/`authenticated` roles already exist and the API login
is internal. In Compose they are created by `infra/docker/db-init/01-roles.sh` (only when the volume is initialised): `anon` and
`authenticated` without login, `authenticator` (PostgREST login) and the `extensions` schema where PostGIS is installed
(so that PostgREST, which only exposes `public`, does not publish `ST_*` functions as `/rpc/*`). The name `anon` is used
in Compose too (not `web_anon`) so that **a single migration** and the same policies serve both.
The migration creates the roles only if they are missing (`DO ... IF NOT EXISTS`), so it is harmless in Supabase.

## Backups

Supabase Free does not offer guaranteed downloadable backups on this plan (check its current documentation).
Since the source of truth is `data/published/v1` in git, the database is rebuilt with `db sync`. Even so:

```bash
pg_dump "$DATABASE_URL" --no-owner --format=custom -f pronostica-$(date +%F).dump
docker compose exec -T db pg_dump -U postgres -Fc pronostica > pronostica.dump   # Compose
```

## Supabase free plan and pause for inactivity

Verified at <https://supabase.com/docs/guides/platform/billing-on-supabase> (2026-12-20): 2 free projects,
500 MB of database per project, 5 GB of egress; paused projects do not count towards the limit of 2.
**Not verified**: the exact inactivity period that triggers the pause and the restore procedure — that
page and `platform/upgrading` do not state them. It is known from the documentation itself that free projects *can
be paused*; check the current period in your dashboard. The daily `db sync` generates real activity on the database and
should prevent the inactivity pause, but that is **not verified**; do not rely on it without checking.
Current size: ~25 thousand observations (far below 500 MB).

## Pending

- CI does not start Postgres yet: the `@pytest.mark.integration` tests are skipped without `DATABASE_URL`
  (local: `DATABASE_URL=... pytest -m integration`). Add a `postgis/postgis` service to the test job.
- Confirm the first load on a real Supabase project.
- Frontend: today the website reads the static JSON; consuming PostgREST is optional and future work.

## Public instance of Pronostica Ysyry PY

- Project URL: `https://ibhbmoyoxkiepzmtvqwz.supabase.co`
- Publishable key (public by design; read-only through RLS): `sb_publishable_U_wIAEqJVoLvxueI-GVX0g_MaILOGe5`

```bash
curl "https://ibhbmoyoxkiepzmtvqwz.supabase.co/rest/v1/station_latest?select=*" \
  -H "apikey: sb_publishable_U_wIAEqJVoLvxueI-GVX0g_MaILOGe5"
```

## Pause for inactivity on the Free plan (verified 2026-12-20)

**Official rule** (source: <https://supabase.com/kb/faqs/platform/free-project-pausing>, "Do Supabase projects pause when they're inactive?", page last updated: 2026-10-27; consulted on 2026-12-20):

- "If a Free project gets too little database activity over a week, Supabase pauses it."
- "Opening the project in the dashboard or sending real requests from your app both count as activity."
- "A few requests a day is usually enough to keep a project running, though that isn't a guarantee."
- They send an email "about a week before a pause, and another once it happens"; a paused project keeps its data and configuration.
- The pricing page (<https://supabase.com/pricing>, consulted on 2026-12-20) summarises it: "Free projects are paused after 1 week of inactivity." Paid plans are not paused.

**Does the daily `db sync` keep it active?** It is likely, but the documentation does not guarantee it:

- `.github/workflows/ingest.yml` runs every day (cron `0 11 * * *`) and, if the `SUPABASE_DB_URL` secret exists,
  runs `db sync`: it opens a connection through the Session pooler and does upserts in a transaction. That is daily
  database activity, far more than "a few requests a day".
- What the documentation does **not** say is whether direct/pooler Postgres connections count the same as API
  requests or opening the dashboard (it only lists these two). And it states that "it isn't a guarantee".
- Cases in which there would **not** be activity: the secret is not set (the step is skipped with a warning), or an
  earlier failure of the workflow prevents reaching the step. If the workflow fails for a week in a row, the project may be paused.
- If the project does get paused: it is restored from the dashboard (data is kept) and `db sync` rebuilds it from
  `data/published/v1`; the static website does not depend on the database.
- Recommendation (not implemented): confirm in the dashboard that the project is still "Active" after a week with the
  daily `db sync`, and, if a second independent signal is wanted, add to the workflow a read through the REST API
  (`GET /rest/v1/station_latest?limit=1`, which does fit "sending real requests from your app").
