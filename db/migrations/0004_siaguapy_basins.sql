-- S18: la capa SIAGUAPY/MADES agrega polígonos de cuencas y unidades hidrográficas a water_feature.
-- Un punto dentro de una cuenca tiene distancia 0 a su polígono: no son «agua» y no deben salir en nearest_water.
-- CREATE OR REPLACE conserva los GRANT/REVOKE de 0002 (misma firma).
CREATE OR REPLACE FUNCTION nearest_water(lat double precision, lon double precision, max_km double precision DEFAULT 20)
RETURNS TABLE (layer_id text, feature_id text, kind text, name text, distance_m double precision)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = public, extensions
AS $$
  SELECT w.layer_id, w.id, w.kind, w.name,
         ST_Distance(w.geom::geography, p.g) AS distance_m
  FROM (SELECT ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography AS g) p
  JOIN water_feature w ON ST_DWithin(w.geom::geography, p.g, max_km * 1000)
  WHERE w.kind NOT IN ('cuenca', 'unidad-hidrografica')
  ORDER BY distance_m, w.layer_id, w.id
  LIMIT 3
$$;

COMMENT ON COLUMN water_feature.kind IS 'river, stream, canal, drain, ditch o water (OSM); watercourse (red hídrica SIAGUAPY, sin categoría en la fuente); cuenca y unidad-hidrografica (polígonos MADES, no son agua: nearest_water los excluye).';
NOTIFY pgrst, 'reload schema';
