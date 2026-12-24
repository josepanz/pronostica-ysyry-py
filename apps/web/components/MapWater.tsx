'use client';
import type * as maplibregl from 'maplibre-gl';
import { useCallback, useMemo, useState } from 'react';
import { longDate, meters } from '@/lib/citizen/simple';
import { useScenarioData, type ScenarioData } from '@/lib/scenarios/useScenarioData';
import { noWaterParams } from '@/lib/scenarios/waterParams';
import { todayInAsuncion } from '@/lib/scenarios/trend';
import { buildAreas, coveredText, zonesShown, type MapArea } from '@/lib/zones/areas';
import { useMapView } from '@/lib/zones/useMapView';
import { useParana } from '@/lib/zones/useParana';
import { areaWaterParams, paranaContext } from '@/lib/zones/water';
import { ZoneWaterLayers } from './ZoneWaterLayers';

/** Agua del río con el último dato sobre el mapa general (/mapa): piloto, zonas y corredor, cargados al verlos (S31). */
export function MapWater({ map, ready }: { map: maplibregl.Map | null; ready: boolean }) {
  const st = useScenarioData();
  return st.status === 'ready' ? <Water map={map} ready={ready} data={st.data} /> : null;
}

function Water({ map, ready, data }: { map: maplibregl.Map | null; ready: boolean; data: ScenarioData }) {
  const { manifest, obs } = data;
  const [on, setOn] = useState(true);
  const today = useMemo(() => todayInAsuncion(new Date()), []);
  const areas = useMemo(() => buildAreas(manifest, data.zones, data.profile !== null, data.corridor), [manifest, data.zones, data.profile, data.corridor]);
  const view = useMapView(map);
  const needsParana = useMemo(() => zonesShown(areas, view).some((a) => a.river === 'parana' || a.id === 'py-pilar'), [areas, view]);
  const series = useParana(data.corridor, needsParana);
  const last = obs[obs.length - 1] ?? null;
  const paramsFor = useCallback(
    (a: MapArea) => {
      if (!on || !last) return noWaterParams();
      const level = { central: last.value, low: last.value, high: last.value, date: last.date };
      const parana = paranaContext(data.corridor, series, today, today);
      return areaWaterParams(a, level, null, parana, null, { showWorst: true, showToday: false, depth: false });
    },
    [on, last, data.corridor, series, today],
  );
  return (
    <div data-testid="agua-mapa">
      <label className="worst-toggle">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} /> Mostrar el agua del río con el último dato
      </label>
      {on && (
        <>
          <div className="legend" aria-label="Leyenda del agua del río">
            <span><i className="sw sw-safe" /> Azul: agua del río con el último dato</span>
            <span><i className="sw sw-poss" /> Rayado ámbar: podría llegar (peor caso razonable)</span>
          </div>
          <p className="help">
            Experimental, no oficial y solo de referencia: puede fallar.{last ? ` Río en Asunción: ${meters(last.value)} m (${longDate(last.date)}).` : ''} En el Paraná se usa su última lectura. Acercá el mapa a un río para ver el agua; hay mapa en {coveredText(areas)}.
          </p>
          <ZoneWaterLayers map={map} ready={ready} areas={areas} paramsFor={paramsFor} includePilot />
        </>
      )}
    </div>
  );
}
