'use client';
import { useEffect, useState } from 'react';
import type { ScenarioManifest } from '@/lib/contracts';
import type { Estimate } from '@/lib/scenarios/estimate';
import { CLASS_LABEL, SCENARIO_NOTICE, classifyConnect, connectMargin, waterBand, UNOFFICIAL_NOTICE } from '@/lib/scenarios/model';
import { answerForPlace, centralVerdict, worstVerdict, type PlaceTerrain } from '@/lib/citizen/simple';
import type { DemManifest } from '@/lib/contracts';
import { connectLevelAt, elevationAt } from '@/lib/scenarios/rasterLoad';
import { useRoads } from '@/lib/roads/useRoads';
import { mapWaterParams } from '@/lib/scenarios/waterParams';
import { todayInAsuncion } from '@/lib/scenarios/trend';
import { NearbyRoads } from './NearbyRoads';
import { PlaceZoneNote } from './PlaceZoneNote';
import { useScenarioData } from '@/lib/scenarios/useScenarioData';
import { areaAtPoint, buildAreas, coveredText, resolveArea, type MapArea } from '@/lib/zones/areas';
import { paranaAsRiver } from '@/lib/zones/parana';
import { useParana } from '@/lib/zones/useParana';
import { areaBand, paranaContext } from '@/lib/zones/water';
import type { WaterBand } from '@/lib/scenarios/model';
import { pondingPerVertex } from '@/lib/roads/pluvial';
import { usePondingRaster } from '@/lib/roads/useRainContext';
import { useMemo } from 'react';

type ConnResult = { status: 'loading' } | { status: 'outside' } | { status: 'nodata' } | { status: 'error'; message: string } | { status: 'ok'; level: number; elevation: number | null };

const f1 = (n: number) => n.toFixed(1).replace('.', ',');
const f2 = (n: number) => n.toFixed(2).replace('.', ',');
const fs1 = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(1).replace('.', ',')}`;

/** Resultado de conexión al río para un punto: modo escala (con banda) o cota hipotética (`hypothetical`). */
export function PointScenario({
  point,
  manifest: pilot,
  estimate,
  hypothetical,
  dem,
}: {
  point: { lat: number; lon: number };
  manifest: ScenarioManifest;
  estimate: Estimate | null;
  hypothetical?: number | null;
  dem?: DemManifest | null;
}) {
  // La zona que contiene el punto decide qué raster y qué desvío se usan (S28).
  const st = useScenarioData();
  const profile = st.status === 'ready' ? st.data.profile : null;
  const zones = st.status === 'ready' ? st.data.zones : null;
  const corridor = st.status === 'ready' ? st.data.corridor : null;
  const areas = useMemo(() => buildAreas(pilot, zones, profile !== null, corridor), [pilot, zones, profile, corridor]);
  const key = `${point.lat},${point.lon},${areas.length}`;
  const today = todayInAsuncion(new Date());
  const [res, setRes] = useState<{ key: string; conn: ConnResult; areaId: string | null } | null>(null);
  const conn: ConnResult = res && res.key === key ? res.conn : { status: 'loading' };
  const area: MapArea | null = res && res.key === key ? (areas.find((a) => a.id === res.areaId) ?? null) : areaAtPoint(areas, point.lat, point.lon);
  const manifest = area?.manifest ?? pilot;
  const paranaSeries = useParana(corridor, area !== null && (area.river === 'parana' || area.id === 'py-pilar'));
  useEffect(() => {
    let alive = true;
    const setConn = (c: ConnResult, areaId: string | null = null) => alive && setRes({ key, conn: c, areaId });
    resolveArea(areas, point.lat, point.lon, (a) => connectLevelAt(a.manifest, point.lat, point.lon))
      .then(async (r) => {
        if (!r) return setConn({ status: 'outside' });
        if (r.connect === null) return setConn({ status: 'nodata' }, r.area.id);
        const elev = await elevationAt(r.area.manifest, point.lat, point.lon).catch(() => null);
        setConn({ status: 'ok', level: r.connect, elevation: elev }, r.area.id);
      })
      .catch((e: unknown) => setConn({ status: 'error', message: e instanceof Error ? e.message : 'error' }));
    return () => {
      alive = false;
    };
  }, [point.lat, point.lon, areas, key, dem]);

  if (conn.status === 'loading') return <p role="status">Calculando conexión al río…</p>;
  if (conn.status === 'outside') return <p>Sin mapa de agua para este punto: solo calculamos {coveredText(areas)}.</p>;
  if (conn.status === 'nodata') return <p>Sin dato de relieve en esa celda.</p>;
  if (conn.status === 'error') return <p role="alert">No se pudo leer el escenario: {conn.message}</p>;
  const c = conn.level;
  const date = estimate?.ok ? (estimate.level.date ?? today) : today;
  const scen = estimate?.ok ? (estimate.river?.ok && estimate.river.scenario ? estimate.river.scenario : 'probable') : 'probable';
  const parana = paranaContext(corridor, paranaSeries, date, today, scen);
  return (
    <div className="point-scenario">
      {hypothetical !== undefined && hypothetical !== null && (
        <p>
          Cota hipotética de agua a la que este punto quedaría conectado al río según el relieve: <strong>{f1(c)} m s.n.m.</strong> (screening).{' '}
          {c <= hypothetical ? `Con la cota elegida (${f1(hypothetical)} m) quedaría conectado.` : `Con la cota elegida (${f1(hypothetical)} m) no queda conectado.`}
        </p>
      )}
      {(hypothetical === undefined || hypothetical === null) && estimate?.ok && area?.river !== 'parana' && (
        <ScaleResult roadsHere={area?.kind === 'pilot'} band={area ? areaBand(area, estimate.level, point.lat, point.lon, parana) : null} c={c} elevation={conn.elevation} manifest={manifest} estimate={estimate} lat={point.lat} lon={point.lon} />
      )}
      {(hypothetical === undefined || hypothetical === null) && area?.river === 'parana' && (
        <ParanaResult area={area} parana={parana} c={c} elevation={conn.elevation} lat={point.lat} lon={point.lon} past={date < today} />
      )}
      {(hypothetical === undefined || hypothetical === null) && area?.river !== 'parana' && estimate && !estimate.ok && <p>No se puede estimar el margen: {estimate.reason}</p>}
      <PlaceZoneNote area={area} profile={profile} lat={point.lat} lon={point.lon} />
      <p className="help">{SCENARIO_NOTICE}</p>
      <p className="unofficial">{UNOFFICIAL_NOTICE}</p>
    </div>
  );
}

/** Respuesta en el Paraná: con las escalas propias, no con la de Asunción. */
function ParanaResult({ area, parana, c, elevation, lat, lon, past }: { area: MapArea; parana: ReturnType<typeof paranaContext>; c: number; elevation: number | null; lat: number; lon: number; past: boolean }) {
  if (!parana) return <p role="status">Cargando las lecturas del río Paraná…</p>;
  const river = paranaAsRiver(parana.corridor, parana.river, lon, area.reservoir);
  if (!river.ok) return <p>{river.reason}</p>;
  const band = areaBand(area, river.level, lat, lon, parana) as WaterBand;
  const a = answerForPlace(area.manifest.gauge, river, { status: 'ok', connectLevel: c, elevation }, lat, { band });
  return (
    <>
      <p data-testid="veredicto-lugar">
        <strong>{centralVerdict(a, false, past)}.</strong> {worstVerdict(a, past)}
      </p>
      <p data-testid="rio-parana">{river.sentence} {river.sourceText}.</p>
      <p>
        El agua llegaría a ~<strong>{f1(band.central)} m s.n.m.</strong> (rango {f1(band.low)}–{f1(band.high)}); este punto queda conectado al río recién a <strong>{f1(c)} m s.n.m.</strong>
      </p>
    </>
  );
}

function ScaleResult({ roadsHere, band: areaWater, c, elevation, manifest, estimate, lat, lon }: { roadsHere: boolean; c: number; elevation: number | null; manifest: ScenarioManifest; estimate: Extract<Estimate, { ok: true }>; lat: number; lon: number; band: WaterBand | null }) {
  const band = areaWater ?? waterBand(manifest.gauge, estimate.level, lat);
  const roadsSt = useRoads();
  const pondRaster = usePondingRaster();
  const pond = useMemo(() => (roadsSt.status === 'ready' && pondRaster ? pondingPerVertex(roadsSt.roads.ways, pondRaster) : null), [roadsSt, pondRaster]);
  const today = todayInAsuncion(new Date());
  const lut = mapWaterParams(manifest.gauge, estimate.level, { showWorst: true, showToday: false, todayLevel: null, bbox: manifest.bbox });
  const m = connectMargin(c, band);
  const cls = classifyConnect(c, band);
  const { low, central, high } = estimate.level;
  const levelTxt = low === high ? `${f2(central)} m` : `${f2(central)} m (${f2(low)}–${f2(high)} m)`;
  // Fuente combinada: el MISMO veredicto que en ¿Me llega el agua? (mismo ayudante, misma banda).
  let verdict: { central: string; worst: string } | null = null;
  if (estimate.river) {
    const terrain: PlaceTerrain = { status: 'ok', connectLevel: c, elevation };
    const a = answerForPlace(manifest.gauge, estimate.river, terrain, lat, { band });
    const past = estimate.river.daysAhead < 0;
    verdict = { central: centralVerdict(a, estimate.river.source === 'perspectiva', past), worst: worstVerdict(a, past) };
  }
  return (
    <>
      {verdict && (
        <p data-testid="veredicto-lugar">
          <strong>{verdict.central}.</strong> {verdict.worst}
        </p>
      )}
      <p>
        Con el río a <strong>{levelTxt}</strong> en Asunción, el agua llegaría a ~<strong>{f1(band.central)} m s.n.m.</strong> (rango {f1(band.low)}–{f1(band.high)}).
        Este punto queda conectado al río por el relieve recién a <strong>{f1(c)} m s.n.m.</strong> → margen ≈ <strong>{fs1(m.central)} m</strong> (rango {fs1(m.min)} a {fs1(m.max)}).
      </p>
      {roadsHere && roadsSt.status === 'ready' && lut.lut && (
        <NearbyRoads roads={roadsSt.roads} params={{ lut: lut.lut, lutSouth: lut.lutSouth ?? 0, lutNorth: lut.lutNorth ?? 1 }} lat={lat} lon={lon} date={estimate.level.date ?? today} today={today} pond={pond} />
      )}
      <p className={`class class-${cls}`}>
        Clasificación: <strong>{CLASS_LABEL[cls]}</strong>
        {cls === 'connected' && ' — el relieve lo conecta con el río aun en el caso bajo de la banda.'}
        {cls === 'possible' && ' — el resultado depende de la incertidumbre del datum, del DEM y de la pendiente del río.'}
        {cls === 'none' && ' — el relieve no lo conecta con el río ni en el caso alto de la banda.'}
      </p>
      <p className="help">
        Un margen negativo grande no es «riesgo alto» y uno positivo grande no es «seguro»: el DSM no ve diques, desagües ni la altura real del piso.
        Ante dudas, consultá a la DMH, la SEN y tu municipalidad.
      </p>
    </>
  );
}

