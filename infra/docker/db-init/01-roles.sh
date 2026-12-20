#!/bin/sh
# Solo Compose / Postgres plano (se ejecuta una vez, al inicializar el volumen).
# En Supabase estos roles ya existen y este script NO se usa.
# Crea `anon`/`authenticated` (sin login) y `authenticator` (login de PostgREST, sin privilegios propios).
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<SQL
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticator') THEN
    CREATE ROLE authenticator LOGIN NOINHERIT NOCREATEDB NOCREATEROLE PASSWORD '${POSTGRES_PASSWORD}';
  END IF;
END
\$\$;
GRANT anon, authenticated TO authenticator;

-- PostGIS va en el esquema 'extensions' (como en Supabase), no en 'public': así PostgREST,
-- que solo expone 'public', no publica cientos de funciones ST_* como /rpc/*.
CREATE SCHEMA IF NOT EXISTS extensions;
GRANT USAGE ON SCHEMA extensions TO anon, authenticated;
ALTER DATABASE "${POSTGRES_DB}" SET search_path TO "\$user", public, extensions;
SQL
