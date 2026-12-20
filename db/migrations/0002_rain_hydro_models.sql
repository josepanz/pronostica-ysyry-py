-- Pronostica Ysyry PY — 0002: lluvia areal, capas hidrográficas, evaluación de modelos y búsqueda de agua cercana.
-- Espejo consultable de data/published/v1/{rain,hydro,evaluation}. Misma migración para Supabase y Compose.
-- Seguridad: igual que 0001 (RLS, REVOKE ALL + GRANT SELECT + policy de lectura para anon/authenticated).

-- ---------------------------------------------------------------- lluvia
CREATE TABLE rain_area (
  id    text PRIMARY KEY CHECK (id ~ '^[a-z0-9-]+$'),
  bbox  geometry(Polygon, 4326) NOT NULL
);

-- dataset_version en la clave: la serie final y la preliminar (y cualquier versión futura) conviven sin pisarse.
CREATE TABLE rain_observation (
  area_id          text NOT NULL REFERENCES rain_area(id),
  observed_on      date NOT NULL,
  value_mm         numeric NOT NULL CHECK (value_mm >= 0),
  cells_used       integer NOT NULL CHECK (cells_used >= 1),
  dataset_version  text NOT NULL,
  PRIMARY KEY (area_id, observed_on, dataset_version)
);
CREATE INDEX rain_observation_area_date_idx ON rain_observation (area_id, observed_on DESC);

-- ---------------------------------------------------------------- hidrografía
CREATE TABLE hydro_layer (
  layer_id          text PRIMARY KEY CHECK (layer_id ~ '^[a-z0-9][a-z0-9-]*$'),
  source_id         text NOT NULL REFERENCES data_source(id),
  extracted_at      timestamptz NOT NULL,
  query             text NOT NULL,
  license           text NOT NULL,
  attribution       text NOT NULL,
  feature_count     integer NOT NULL CHECK (feature_count >= 0),
  bbox              geometry(Polygon, 4326) NOT NULL,
  simplification_m  numeric NOT NULL CHECK (simplification_m >= 0),
  files             jsonb NOT NULL,
  limitations       jsonb NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE water_feature (
  layer_id  text NOT NULL REFERENCES hydro_layer(layer_id),
  id        text NOT NULL,   -- id OSM, p. ej. way/1002250243
  kind      text NOT NULL,   -- river, stream, canal, drain, ditch, water
  name      text,
  geom      geometry(Geometry, 4326) NOT NULL,
  PRIMARY KEY (layer_id, id)
);
CREATE INDEX water_feature_geom_gix ON water_feature USING gist (geom);
-- Para ST_DWithin / ST_Distance en metros (geography) sin recalcular el cast por fila.
CREATE INDEX water_feature_geog_gix ON water_feature USING gist ((geom::geography));

-- ---------------------------------------------------------------- evaluación de modelos
-- Evaluación retrospectiva (NO es un pronóstico operativo). payload = documento completo validado contra
-- contracts/evaluation.schema.json; model_metric repite sus métricas en filas planas para consultarlas.
CREATE TABLE model_evaluation (
  station_id    text NOT NULL REFERENCES hydro_station(id),
  generated_at  timestamptz NOT NULL,
  payload       jsonb NOT NULL,
  PRIMARY KEY (station_id, generated_at)
);

CREATE TABLE model_metric (
  station_id        text NOT NULL,
  generated_at      timestamptz NOT NULL,
  period            text NOT NULL CHECK (period IN ('backtest','test')),
  model             text NOT NULL,
  horizon           integer NOT NULL CHECK (horizon >= 1),
  subset            text NOT NULL CHECK (subset IN ('all','crecida','normal')),
  mae               double precision NOT NULL,
  rmse              double precision NOT NULL,
  bias              double precision NOT NULL,
  mase              double precision,
  n                 integer NOT NULL CHECK (n >= 1),
  coverage_p10_p90  double precision CHECK (coverage_p10_p90 BETWEEN 0 AND 1),
  PRIMARY KEY (station_id, generated_at, period, model, horizon, subset),
  FOREIGN KEY (station_id, generated_at) REFERENCES model_evaluation (station_id, generated_at)
);

-- ---------------------------------------------------------------- seguridad: RLS de solo lectura
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['rain_area','rain_observation','hydro_layer','water_feature',
                           'model_evaluation','model_metric']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %I FROM anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON %I TO anon, authenticated', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT TO anon, authenticated USING (true)',
                   t || '_read', t);
  END LOOP;
END
$$;

-- ---------------------------------------------------------------- agua más cercana (RPC)
-- Los 3 elementos de agua más cercanos a un punto, con distancia geodésica en metros (geography).
-- SECURITY INVOKER: corre con los permisos (y la RLS) de quien llama. PostgREST: /rpc/nearest_water.
-- search_path incluye `extensions` (Supabase instala PostGIS ahí).
CREATE FUNCTION nearest_water(lat double precision, lon double precision, max_km double precision DEFAULT 20)
RETURNS TABLE (layer_id text, feature_id text, kind text, name text, distance_m double precision)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = public, extensions
AS $$
  SELECT w.layer_id, w.id, w.kind, w.name,
         ST_Distance(w.geom::geography, p.g) AS distance_m
  FROM (SELECT ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography AS g) p
  JOIN water_feature w ON ST_DWithin(w.geom::geography, p.g, max_km * 1000)
  ORDER BY distance_m, w.layer_id, w.id
  LIMIT 3
$$;

REVOKE ALL ON FUNCTION nearest_water(double precision, double precision, double precision)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION nearest_water(double precision, double precision, double precision)
  TO anon, authenticated;

-- ---------------------------------------------------------------- comentarios (PostgREST → OpenAPI)
COMMENT ON TABLE rain_area IS 'Áreas con lluvia areal publicada: bbox WGS84 (celdas cuyo centro cae dentro).';
COMMENT ON TABLE rain_observation IS 'Lluvia diaria areal (mm, media de celdas CHIRPS ~5 km, día UTC de la fuente). dataset_version distingue final de preliminar; no es lluvia puntual.';
COMMENT ON COLUMN rain_observation.dataset_version IS 'Producto y versión exactos; los valores PRELIMINARES lo dicen en este campo y se reemplazan por el final.';
COMMENT ON COLUMN rain_observation.cells_used IS 'Celdas con dato usadas en la media del día.';
COMMENT ON TABLE hydro_layer IS 'Manifest de cada capa hidrográfica publicada (consulta exacta, licencia, atribución, bbox, limitaciones).';
COMMENT ON TABLE water_feature IS 'Elementos de agua (ríos, arroyos, canales, cuerpos de agua) de OpenStreetMap/ODbL; geometría simplificada.';
COMMENT ON COLUMN water_feature.kind IS 'river, stream, canal, drain, ditch o water (cuerpo de agua).';
COMMENT ON COLUMN water_feature.geom IS 'Geometría WGS84 (EPSG:4326), devuelta como GeoJSON.';
COMMENT ON FUNCTION nearest_water(double precision, double precision, double precision) IS 'Los 3 elementos de agua más cercanos a (lat, lon) dentro de max_km (por defecto 20), con distancia geodésica en metros. Distancia a una geometría simplificada de OSM: referencial, no es un estudio de riesgo de inundación.';
COMMENT ON TABLE model_evaluation IS 'Evaluación retrospectiva de baselines de nivel del río por estación (NO es un pronóstico operativo); payload = documento completo.';
COMMENT ON TABLE model_metric IS 'Métricas de la evaluación en filas planas: MAE, RMSE, sesgo (pronóstico − observado), MASE, cobertura del intervalo P10–P90.';

NOTIFY pgrst, 'reload schema';
