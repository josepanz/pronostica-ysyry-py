-- Pronostica Ysyry PY — 0003 (S14): caudal modelado GloFAS, niveles aguas arriba (ANA/INA) y registros de prensa.
-- Espejo consultable de data/published/v1/{glofas,upstream,press}. Misma migración para Supabase y Compose.
-- Seguridad: igual que 0001/0002 (RLS, REVOKE ALL + GRANT SELECT + policy de lectura para anon/authenticated).

-- ---------------------------------------------------------------- caudal modelado (GloFAS v4 vía Open-Meteo)
CREATE TABLE glofas_point (
  id                  text PRIMARY KEY CHECK (id ~ '^[a-z0-9-]+$'),
  station_id          text REFERENCES hydro_station(id),   -- null si no hay estación DMH asociada
  name                text NOT NULL,
  river               text NOT NULL,
  grid_lat            double precision NOT NULL,           -- celda realmente usada (devuelta por la API)
  grid_lon            double precision NOT NULL,
  mean_discharge_m3s  double precision,
  selection_note      text,
  attribution         text NOT NULL
);

CREATE TABLE glofas_discharge (
  point_id     text NOT NULL REFERENCES glofas_point(id),
  observed_on  date NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('reanalysis','operational')),
  value_m3s    double precision NOT NULL CHECK (value_m3s >= 0),
  PRIMARY KEY (point_id, observed_on, kind)
);

-- Solo el último pronóstico publicado por punto/día (cada corrida diaria lo reemplaza; el archivo de pronósticos
-- no se conserva en la base). Cuantiles empíricos del ensamble de 50 miembros.
CREATE TABLE glofas_forecast (
  point_id    text NOT NULL REFERENCES glofas_point(id),
  valid_on    date NOT NULL,
  fetched_at  timestamptz NOT NULL,
  control     double precision, mean double precision,
  p10 double precision, p25 double precision, p50 double precision, p75 double precision, p90 double precision,
  min_value   double precision, max_value double precision,
  PRIMARY KEY (point_id, valid_on)
);

-- ---------------------------------------------------------------- niveles aguas arriba / vecinos (observados, cero local)
CREATE TABLE upstream_station (
  id           text PRIMARY KEY,
  source_id    text NOT NULL,
  name         text NOT NULL,
  river        text NOT NULL,
  country      text NOT NULL,
  lat          double precision,
  lon          double precision,
  datum_note   text NOT NULL,
  attribution  text NOT NULL
);

CREATE TABLE upstream_observation (
  station_id   text NOT NULL REFERENCES upstream_station(id),
  observed_on  date NOT NULL,
  level_m      numeric NOT NULL,
  quality      text NOT NULL,
  PRIMARY KEY (station_id, observed_on)
);
CREATE INDEX upstream_observation_date_idx ON upstream_observation (station_id, observed_on DESC);

-- ---------------------------------------------------------------- prensa (calidad menor que la DMH)
CREATE TABLE press_level (
  station_id      text NOT NULL REFERENCES hydro_station(id),
  reading_date    date NOT NULL,
  url             text NOT NULL,
  level_m         numeric NOT NULL,
  quote           text NOT NULL,
  published_date  date NOT NULL,
  outlet          text NOT NULL,
  date_inferred   boolean NOT NULL,
  notes           text,
  quote_verified  boolean,
  PRIMARY KEY (station_id, reading_date, url)
);

-- ---------------------------------------------------------------- seguridad: RLS de solo lectura
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['glofas_point','glofas_discharge','glofas_forecast','upstream_station',
                           'upstream_observation','press_level']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %I FROM anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON %I TO anon, authenticated', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT TO anon, authenticated USING (true)',
                   t || '_read', t);
  END LOOP;
END
$$;

COMMENT ON TABLE glofas_point IS 'Puntos de caudal modelado GloFAS v4 (Open-Meteo). grid_lat/grid_lon = celda usada; puede no coincidir con el cauce de la estación.';
COMMENT ON TABLE glofas_discharge IS 'Caudal diario MODELADO (m³/s), no observado. kind: reanalysis (consolidated_v4) u operational (forecast_v4 archivado).';
COMMENT ON TABLE glofas_forecast IS 'Último pronóstico de ensamble GloFAS por día (cuantiles empíricos, m³/s). Perspectiva experimental, MODELADA.';
COMMENT ON TABLE upstream_station IS 'Estaciones de nivel aguas arriba/vecinas (ANA Brasil, INA Argentina). Cero de escala local: no comparable con la DMH.';
COMMENT ON TABLE upstream_observation IS 'Nivel diario observado (m) de estaciones aguas arriba/vecinas; quality distingue consistido, bruto y telemetría.';
COMMENT ON TABLE press_level IS 'Niveles citados por medios de prensa (calidad press, menor que la DMH). quote_verified: la cita se encontró textual en la página.';
