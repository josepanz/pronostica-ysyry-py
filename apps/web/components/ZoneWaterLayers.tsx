'use client';
import type * as maplibregl from 'maplibre-gl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { loadRasterField } from '@/lib/scenarios/rasterLoad';
import { noWaterParams } from '@/lib/scenarios/waterParams';
import { WaterLayer, type WaterParams } from '@/lib/scenarios/waterLayer';
import { zoneWarning, type MapArea } from '@/lib/zones/areas';
import { zonesInView } from '@/lib/zones/waterZones';

/**
 * Agua de las zonas del corredor (S28): una capa WebGL por zona, con la misma regla de colores que el área piloto.
 * Cada zona se descarga recién cuando aparece en la pantalla. `paramsFor` debe ser estable entre renders (useCallback).
 */
export function ZoneWaterLayers({
  map,
  ready,
  areas,
  paramsFor,
  includePilot = false,
}: {
  map: maplibregl.Map | null;
  ready: boolean;
  areas: readonly MapArea[];
  paramsFor: (area: MapArea) => Partial<WaterParams> | null;
  /** true en mapas que no dibujan el piloto por su cuenta (/mapa). */
  includePilot?: boolean;
}) {
  const zones = useMemo(() => areas.filter((a) => includePilot || a.kind !== 'pilot'), [areas, includePilot]);
  const pilot = areas[0]?.manifest.bbox;
  const layers = useRef(new Map<string, WaterLayer>());
  const [wanted, setWanted] = useState<string[]>([]);
  const [loaded, setLoaded] = useState<string[]>([]);
  const [failed, setFailed] = useState<string[]>([]);
  /** Zonas que están ahora en la pantalla: mientras se vean, el mapa lleva su aviso. */
  const [visible, setVisible] = useState('');

  useEffect(() => {
    if (!map || !ready) return;
    const update = () => {
      const b = map.getBounds();
      const ids = zonesInView(zones, { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth(), zoom: map.getZoom() }, pilot);
      setVisible(ids.join(' '));
      setWanted((prev) => (ids.every((i) => prev.includes(i)) ? prev : [...new Set([...prev, ...ids])]));
    };
    update();
    map.on('moveend', update);
    return () => {
      map.off('moveend', update);
    };
  }, [map, ready, zones, pilot]);

  useEffect(() => {
    if (!map || !ready) return;
    for (const id of wanted) {
      const area = zones.find((z) => z.id === id);
      if (!area || layers.current.has(id)) continue;
      const layer = new WaterLayer(null, `zone-water-${id}`);
      layers.current.set(id, layer);
      loadRasterField(area.manifest)
        .then((f) => {
          layer.setField(f);
          map.addLayer(layer, map.getLayer('scenario-water') ? 'scenario-water' : undefined);
          setLoaded((l) => [...l, id]);
        })
        .catch(() => {
          layers.current.delete(id);
          setFailed((l) => [...l, area.name]);
        });
    }
  }, [map, ready, wanted, zones]);

  useEffect(() => {
    for (const area of zones) layers.current.get(area.id)?.setParams(paramsFor(area) ?? noWaterParams());
  }, [zones, paramsFor, loaded]);

  const warning = zoneWarning(zones.filter((z) => visible.split(' ').includes(z.id)));

  return (
    <div data-testid="zonas-mapa" data-zones={loaded.join(' ')}>
      {warning && (
        <p className="msg msg-warn" role="note" data-testid="aviso-zona-mapa">
          {warning} Fuera de Gran Asunción y Limpio no marcamos calles ni hondonadas.
        </p>
      )}
      {failed.length > 0 && <p className="msg msg-warn" role="alert">No se pudo cargar el mapa de agua de {failed.join(', ')}: ahí no se dibuja agua.</p>}
    </div>
  );
}
