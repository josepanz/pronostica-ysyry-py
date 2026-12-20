# Base de datos pública (Supabase + PostGIS) — operación

Decisión: [ADR-015](../architecture/decisions.md). Resumen: `data/published/v1` es la fuente de verdad;
la base es un **espejo consultable** que se reconstruye desde ahí. La API de lectura es PostgREST
(automática en Supabase). Sin la base, la web estática sigue funcionando.

```
GitHub Actions (cron) ─ ingest ─► data/published/v1 ─► (commit) ─► GitHub Pages
                                        │
                                        └─ db sync ─► Postgres+PostGIS (Supabase o Compose) ─► PostgREST (/rest/v1)
```

## Esquema

`db/migrations/0001_init.sql`: `data_source`, `hydro_station` (`location geometry(Point,4326)`, nullable),
`hydro_observation` (PK `station_id, observed_on`), `observation_revision`, `ingestion_run`
(PK `id, dataset`: en `runs.json` los runs de anuarios del mismo instante comparten `id`),
`historical_event`, `annual_extreme`, `data_correction`, `dem_dataset` (solo metadatos, sin raster) y la vista
`station_latest`. RLS activo en todas; `anon` y `authenticated` solo tienen `SELECT`. Las tablas y columnas
clave llevan `COMMENT` en español (PostgREST los publica en el OpenAPI).

Migraciones: SQL plano aplicado por el propio loader (`schema_migrations` con checksum; una migración ya
aplicada no puede editarse: se crea la siguiente). Se evitó Alembic: no hay modelos ORM que autogenerar y un
único runner sirve igual para Supabase y Compose.

## Loader

```bash
DATABASE_URL=postgresql://... python -m pronostica_pipelines db sync
```

Aplica migraciones pendientes, valida todo `data/published/v1` contra `contracts/` y hace upsert idempotente en
**una** transacción. Nunca borra: si una estación/observación existe en la base pero no en el published, la
reporta (`⚠ ... ausentes del published`). Imprime filas insertadas (`+`), actualizadas (`~`) y sin cambios (`=`).
Sin `DATABASE_URL` falla con un mensaje claro.

## Crear el proyecto Supabase (pasos de dashboard)

1. <https://supabase.com/dashboard> → **New project** (plan Free). Elegí región cercana (p. ej. São Paulo) y guardá la contraseña de la base.
2. **Database → Extensions** → habilitar **postgis** (esquema `extensions`). La migración también ejecuta `CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions`.
3. **Connect** (botón superior) → pestaña *Session pooler* → copiar la cadena (puerto **5432**, usuario `postgres.<ref>`, host `*.pooler.supabase.com`) y reemplazar la contraseña. **Usar el Session pooler y no la conexión directa**: la directa es IPv6 y los runners de GitHub Actions solo tienen IPv4.
4. GitHub → repo → **Settings → Secrets and variables → Actions → New repository secret**: `SUPABASE_DB_URL` = esa cadena.
5. **Actions → ingest → Run workflow** (dispatch). El paso *Sincronizar base (Supabase)* corre solo si el secreto existe; si no, emite un aviso y no falla.
6. **Project Settings → API**: anotar *Project URL* y la clave **anon**.

> La primera carga también se puede hacer desde tu máquina con la misma cadena: `DATABASE_URL=... python -m pronostica_pipelines db sync`.
> No verificado en un proyecto Supabase real todavía: la migración se probó en Postgres 16 + PostGIS 3.5 (Compose); las diferencias de Supabase (esquema `extensions`, roles `anon`/`authenticated` preexistentes, privilegios por defecto) están contempladas en el SQL pero hay que confirmar en la primera carga.

## Consultar la API pública

Base: `https://<ref>.supabase.co/rest/v1/` con cabeceras `apikey: <anon key>` y `Authorization: Bearer <anon key>`.
La **anon key es pública por diseño** (puede ir en el frontend): la seguridad está en RLS. La **`service_role` key
y la cadena de conexión NUNCA van al repo ni al frontend** (la service role se salta RLS).

```bash
API=https://<ref>.supabase.co/rest/v1; K=<anon key>
curl "$API/hydro_station?select=id,name,lat,lon&limit=3" -H "apikey: $K" -H "Authorization: Bearer $K"
curl "$API/station_latest" -H "apikey: $K" -H "Authorization: Bearer $K"
curl "$API/hydro_observation?station_id=eq.dmh-2000086218&order=observed_on.desc&limit=30" -H "apikey: $K" -H "Authorization: Bearer $K"
curl "$API/hydro_observation?station_id=eq.dmh-2000086218&observed_on=gte.2023-01-01&observed_on=lte.2023-12-31" -H "apikey: $K" -H "Authorization: Bearer $K" -H "Accept: text/csv"
```

`location` se devuelve como GeoJSON; `lat`/`lon` son columnas derivadas. Una consulta por una fecha sin dato
(p. ej. 1983 en Asunción: no hay serie diaria) devuelve `[]`, no un error. Escribir (POST/PATCH/DELETE) devuelve 401.

## Self-hosting con Docker Compose

```bash
cp .env.example .env          # cambie POSTGRES_PASSWORD si expone el servicio
docker compose up -d db api   # PostGIS 16-3.5 + PostgREST v12.2.12 en 127.0.0.1:3000
docker compose --profile sync run --rm --build loader   # migraciones + carga de data/published/v1
curl "http://localhost:3000/station_latest?limit=3"
docker compose down           # conserva el volumen `pgdata` (down -v lo borra)
```

Sin `make` (Windows): los mismos comandos; con `make`: `up`, `down`, `logs`, `sync`, `test`, `lint`.

**Diferencia Compose ↔ Supabase**: en Supabase los roles `anon`/`authenticated` ya existen y el login de la API
es interno. En Compose los crea `infra/docker/db-init/01-roles.sh` (solo al inicializar el volumen): `anon` y
`authenticated` sin login, `authenticator` (login de PostgREST) y el esquema `extensions` donde se instala PostGIS
(así PostgREST, que solo expone `public`, no publica funciones `ST_*` como `/rpc/*`). Se usa el nombre `anon`
también en Compose (no `web_anon`) para que **una sola migración** y las mismas policies sirvan a ambos.
La migración crea los roles solo si faltan (`DO ... IF NOT EXISTS`), por lo que es inocua en Supabase.

## Backups

Supabase Free no ofrece backups descargables garantizados en este plan (verificar en su documentación vigente).
Como la fuente de verdad es `data/published/v1` en git, la base se reconstruye con `db sync`. Aun así:

```bash
pg_dump "$DATABASE_URL" --no-owner --format=custom -f pronostica-$(date +%F).dump
docker compose exec -T db pg_dump -U postgres -Fc pronostica > pronostica.dump   # Compose
```

## Plan gratis de Supabase y pausa por inactividad

Verificado en <https://supabase.com/docs/guides/platform/billing-on-supabase> (2026-12-20): 2 proyectos gratis,
500 MB de base de datos por proyecto, 5 GB de egress; los proyectos pausados no cuentan para el límite de 2.
**No verificado**: el plazo exacto de inactividad que dispara la pausa y el procedimiento de restauración — esa
página y `platform/upgrading` no lo indican. Se sabe por la propia documentación que los proyectos gratis *pueden
pausarse*; revisá el plazo vigente en tu dashboard. El `db sync` diario genera actividad real sobre la base y
debería evitar la pausa por inactividad, pero eso **no está verificado**; no dependas de ello sin comprobarlo.
Tamaño actual: ~25 mil observaciones (muy por debajo de 500 MB).

## Pendiente

- CI no levanta Postgres todavía: los tests `@pytest.mark.integration` se saltean sin `DATABASE_URL`
  (local: `DATABASE_URL=... pytest -m integration`). Agregar un servicio `postgis/postgis` al job de tests.
- Confirmar la primera carga en un proyecto Supabase real.
- Frontend: hoy la web lee los JSON estáticos; consumir PostgREST es opcional y futuro.

## Instancia pública de Pronostica PY

- URL del proyecto: `https://ibhbmoyoxkiepzmtvqwz.supabase.co`
- Clave publicable (pública por diseño; solo lectura por RLS): `sb_publishable_U_wIAEqJVoLvxueI-GVX0g_MaILOGe5`

```bash
curl "https://ibhbmoyoxkiepzmtvqwz.supabase.co/rest/v1/station_latest?select=*" \
  -H "apikey: sb_publishable_U_wIAEqJVoLvxueI-GVX0g_MaILOGe5"
```
