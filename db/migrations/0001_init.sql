-- Pronostica Ysyry PY — esquema inicial de la base pública (espejo consultable de data/published/v1).
-- Misma migración para Supabase (plan gratis) y para Docker Compose (postgis/postgis).
-- La fuente de verdad sigue siendo data/published/v1: esta base se reconstruye desde ahí.

-- PostGIS: en Supabase se instala en el esquema `extensions` (si existe); en Postgres plano, en `public`.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'extensions') THEN
    CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;
  ELSE
    CREATE EXTENSION IF NOT EXISTS postgis;
  END IF;
END
$$;

-- Roles de la API. En Supabase `anon` y `authenticated` ya existen (no se toca nada);
-- en Compose/Postgres plano se crean aquí sin login (PostgREST entra como `authenticator`
-- y cambia a `anon`; ver infra/docker/db-init/01-roles.sh).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOINHERIT;
  END IF;
END
$$;

-- ---------------------------------------------------------------- data_source
CREATE TABLE data_source (
  id               text PRIMARY KEY CHECK (id ~ '^[a-z0-9-]+$'),
  organization     text NOT NULL,
  name             text NOT NULL,
  url              text NOT NULL,
  terms_url        text,
  license          text NOT NULL,
  attribution      text NOT NULL,
  variables        jsonb NOT NULL DEFAULT '[]'::jsonb,
  status           text NOT NULL CHECK (status IN ('active','degraded','manual','experimental','planned')),
  ingestion_method text,
  last_verified_at timestamptz,
  limitations      jsonb NOT NULL DEFAULT '[]'::jsonb
);

-- ---------------------------------------------------------------- hydro_station
CREATE TABLE hydro_station (
  id                    text PRIMARY KEY CHECK (id ~ '^[a-z0-9-]+$'),
  source_id             text NOT NULL REFERENCES data_source(id),
  source_station_code   text NOT NULL,
  name                  text NOT NULL,
  river                 text,
  location              geometry(Point, 4326),
  location_precision    text CHECK (location_precision IN ('surveyed','source','approximate')),
  location_note         text,
  lat                   double precision GENERATED ALWAYS AS (ST_Y(location)) STORED,
  lon                   double precision GENERATED ALWAYS AS (ST_X(location)) STORED,
  department            text,
  municipality          text,
  unit                  text NOT NULL DEFAULT 'm' CHECK (unit = 'm'),
  gauge_zero_elevation  numeric,
  vertical_datum        text,
  freshness_status      text NOT NULL CHECK (freshness_status IN ('fresh','stale','failing','never')),
  last_success_at       timestamptz,
  last_attempt_at       timestamptz,
  UNIQUE (source_id, source_station_code),
  CHECK ((location IS NULL) = (location_precision IS NULL))
);
CREATE INDEX hydro_station_location_gix ON hydro_station USING gist (location);

-- ---------------------------------------------------------------- hydro_observation
CREATE TABLE hydro_observation (
  station_id      text NOT NULL REFERENCES hydro_station(id),
  observed_on     date NOT NULL,
  value           numeric NOT NULL,
  unit            text NOT NULL DEFAULT 'm' CHECK (unit = 'm'),
  quality         text NOT NULL CHECK (quality IN ('raw','suspect','estimated')),
  source_dataset  text NOT NULL,
  raw_value       text NOT NULL,
  first_seen_at   timestamptz NOT NULL,
  PRIMARY KEY (station_id, observed_on)
);
-- Consulta típica: últimas lecturas de una estación (orden descendente por fecha).
CREATE INDEX hydro_observation_station_date_desc_idx ON hydro_observation (station_id, observed_on DESC);

-- ---------------------------------------------------------------- observation_revision
CREATE TABLE observation_revision (
  station_id      text NOT NULL,
  observed_on     date NOT NULL,
  previous_value  numeric NOT NULL,
  new_value       numeric NOT NULL,
  detected_at     timestamptz NOT NULL,
  PRIMARY KEY (station_id, observed_on, detected_at),
  FOREIGN KEY (station_id) REFERENCES hydro_station(id)
);

-- ---------------------------------------------------------------- ingestion_run
CREATE TABLE ingestion_run (
  id               text NOT NULL,
  source_id        text NOT NULL REFERENCES data_source(id),
  dataset          text NOT NULL,
  started_at       timestamptz NOT NULL,
  finished_at      timestamptz,
  status           text NOT NULL CHECK (status IN ('success','partial','failed')),
  records_read     integer NOT NULL,
  records_written  integer NOT NULL,
  records_rejected integer NOT NULL,
  source_sha256    text,
  error_message    text,
  code_version     text NOT NULL,
  -- (id, dataset): los runs de anuarios de un mismo instante comparten id en runs.json.
  PRIMARY KEY (id, dataset)
);
CREATE INDEX ingestion_run_started_idx ON ingestion_run (started_at DESC);

-- ---------------------------------------------------------------- historical_event
CREATE TABLE historical_event (
  code                  text PRIMARY KEY,
  name                  text NOT NULL,
  reference_station_id  text NOT NULL REFERENCES hydro_station(id),
  period_start          text,
  period_end            text,
  peak_value            numeric,
  peak_unit             text CHECK (peak_unit = 'm'),
  peak_date             text,
  peak_verification     text CHECK (peak_verification IN ('verified','documented_pending_verification')),
  peak_source_url       text,
  peak_note             text,
  series_available      boolean NOT NULL,
  evidence              jsonb NOT NULL DEFAULT '[]'::jsonb,
  limitations           jsonb NOT NULL DEFAULT '[]'::jsonb
);

-- ---------------------------------------------------------------- annual_extreme
CREATE TABLE annual_extreme (
  station_id          text NOT NULL REFERENCES hydro_station(id),
  year                integer NOT NULL,
  max_value           numeric NOT NULL,
  min_value           numeric NOT NULL,
  partial_until       date,
  source_id           text NOT NULL REFERENCES data_source(id),
  unit                text NOT NULL DEFAULT 'm' CHECK (unit = 'm'),
  source_url          text NOT NULL,
  source_image_url    text NOT NULL,
  evidence_sha256     text NOT NULL CHECK (evidence_sha256 ~ '^[0-9a-f]{64}$'),
  transcription       jsonb NOT NULL,
  notes               jsonb NOT NULL DEFAULT '[]'::jsonb,
  PRIMARY KEY (station_id, year)
);

-- ---------------------------------------------------------------- data_correction
CREATE TABLE data_correction (
  station_id       text NOT NULL REFERENCES hydro_station(id),
  observed_on      date NOT NULL,
  source_dataset   text NOT NULL,
  original_raw     text NOT NULL,
  corrected_value  numeric NOT NULL,
  quality          text NOT NULL CHECK (quality = 'estimated'),
  reason           text NOT NULL,
  evidence         jsonb NOT NULL,
  decided_by       text NOT NULL,
  decided_on       date NOT NULL,
  PRIMARY KEY (station_id, observed_on, source_dataset)
);

-- ---------------------------------------------------------------- dem_dataset
CREATE TABLE dem_dataset (
  dataset             text PRIMARY KEY,
  product_type        text NOT NULL,
  resolution_arcsec   numeric NOT NULL,
  approx_resolution_m numeric NOT NULL,
  horizontal_crs      text NOT NULL,
  vertical_datum      text NOT NULL,
  nodata              numeric,
  files               jsonb NOT NULL,
  license             text NOT NULL,
  attribution         text NOT NULL,
  source_url          text NOT NULL,
  generated_at        timestamptz NOT NULL,
  warnings            jsonb NOT NULL DEFAULT '[]'::jsonb
);

-- ---------------------------------------------------------------- vista station_latest
-- security_invoker: la vista respeta el RLS de las tablas base con el rol de quien consulta.
CREATE VIEW station_latest WITH (security_invoker = true) AS
SELECT s.id AS station_id,
       s.name,
       s.river,
       s.lat,
       s.lon,
       s.freshness_status,
       s.last_success_at,
       o.observed_on AS latest_date,
       o.value       AS latest_value,
       o.unit,
       o.quality     AS latest_quality
FROM hydro_station s
LEFT JOIN LATERAL (
  SELECT observed_on, value, unit, quality
  FROM hydro_observation
  WHERE station_id = s.id
  ORDER BY observed_on DESC
  LIMIT 1
) o ON true;

-- ---------------------------------------------------------------- seguridad: RLS de solo lectura
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['data_source','hydro_station','hydro_observation','observation_revision',
                           'ingestion_run','historical_event','annual_extreme','data_correction','dem_dataset']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    -- Supabase otorga ALL por defecto a anon/authenticated en `public`: se retira y se deja solo SELECT.
    EXECUTE format('REVOKE ALL ON %I FROM anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON %I TO anon, authenticated', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT TO anon, authenticated USING (true)',
                   t || '_read', t);
  END LOOP;
END
$$;

REVOKE ALL ON station_latest FROM anon, authenticated;
GRANT SELECT ON station_latest TO anon, authenticated;
GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- Tablas de PostGIS en `public` (Postgres plano): no exponerlas por la API. Si no somos dueños
-- (Supabase: las gestiona la extensión), se ignora.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['spatial_ref_sys','geometry_columns','geography_columns']
  LOOP
    BEGIN
      IF to_regclass('public.' || t) IS NOT NULL THEN
        EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
      END IF;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'sin privilegios para revocar sobre %', t;
    END;
  END LOOP;
END
$$;

-- ---------------------------------------------------------------- comentarios (PostgREST → OpenAPI)
COMMENT ON TABLE data_source IS 'Catálogo de fuentes de datos: organización, licencia, atribución, estado y limitaciones.';
COMMENT ON COLUMN data_source.license IS 'Licencia declarada por la fuente o "desconocida — pendiente de verificación".';
COMMENT ON TABLE hydro_station IS 'Estaciones hidrométricas (nivel de río). Pueden no tener ubicación publicada (location NULL).';
COMMENT ON COLUMN hydro_station.id IS 'Identificador estable: <source_id>-<código de estación de la fuente>.';
COMMENT ON COLUMN hydro_station.location IS 'Punto WGS84 (EPSG:4326). NULL si la fuente no publica coordenadas; nunca se inventa.';
COMMENT ON COLUMN hydro_station.location_precision IS 'Calidad de la coordenada: surveyed (relevada), source (declarada por la fuente) o approximate.';
COMMENT ON COLUMN hydro_station.lat IS 'Latitud derivada de location (solo lectura).';
COMMENT ON COLUMN hydro_station.lon IS 'Longitud derivada de location (solo lectura).';
COMMENT ON COLUMN hydro_station.gauge_zero_elevation IS 'Cota del cero de la escala, si se conoce; NULL si no está verificada.';
COMMENT ON COLUMN hydro_station.freshness_status IS 'Frescura de la ingesta: fresh, stale, failing o never.';
COMMENT ON TABLE hydro_observation IS 'Nivel diario del río (metros) por estación y fecha local (America/Asuncion). Nunca se borra ni interpola.';
COMMENT ON COLUMN hydro_observation.observed_on IS 'Fecha local del dato (día).';
COMMENT ON COLUMN hydro_observation.value IS 'Nivel en metros respecto del cero de escala de la estación.';
COMMENT ON COLUMN hydro_observation.quality IS 'raw = tal cual la fuente; suspect = fuera de regla de calidad; estimated = corregido con evidencia documentada.';
COMMENT ON COLUMN hydro_observation.raw_value IS 'Texto original de la fuente (p. ej. "8.26m").';
COMMENT ON COLUMN hydro_observation.first_seen_at IS 'Momento en que el pipeline vio el dato por primera vez.';
COMMENT ON TABLE observation_revision IS 'Historial de cambios cuando la fuente modificó un valor ya publicado.';
COMMENT ON TABLE ingestion_run IS 'Corridas de ingesta (auditoría): lecturas, escrituras, rechazos y hash de la fuente.';
COMMENT ON TABLE historical_event IS 'Eventos históricos documentados (p. ej. 1983) con evidencia y limitaciones explícitas.';
COMMENT ON COLUMN historical_event.peak_verification IS 'verified o documented_pending_verification (documentado, no verificado aún).';
COMMENT ON COLUMN historical_event.series_available IS 'Indica si existe serie diaria del evento en la base.';
COMMENT ON TABLE annual_extreme IS 'Máximos y mínimos anuales por estación, transcritos de anuarios con evidencia (hash).';
COMMENT ON COLUMN annual_extreme.partial_until IS 'Si el año está incompleto, hasta qué fecha llega el dato.';
COMMENT ON TABLE data_correction IS 'Correcciones manuales documentadas aplicadas a la serie (valor original, motivo, evidencia, decisión).';
COMMENT ON TABLE dem_dataset IS 'Metadatos del DEM publicado (Copernicus GLO-30, DSM). El raster no está en la base.';
COMMENT ON VIEW station_latest IS 'Última observación disponible por estación (incluye estaciones sin datos).';

NOTIFY pgrst, 'reload schema';
