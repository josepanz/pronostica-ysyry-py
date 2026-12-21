'use client';
import { useEffect, useMemo, useState } from 'react';
import type { DemManifest, HydroManifest, Station } from '@/lib/contracts';
import { findDemFile, sampleDem, type DemSample, type RasterReader } from '@/lib/geo/dem';
import { HYDRO_KIND_LABEL, nearestWater, type NearestWater } from '@/lib/geo/hydro';
import { loadHydroCollection } from '@/lib/geo/hydroData';
import { bboxContains } from '@/lib/geo/dem';
import { openDemReader } from '@/lib/geo/demReader';
import { formatDistance } from '@/lib/geo/haversine';
import type { LatLon } from '@/lib/location/parse';
import { formatDate, formatMeters } from '@/lib/series';
import { RainOutlook } from './RainOutlook';
import { clientData } from '@/lib/data/client';
import { pondingAt, type PondingResult } from '@/lib/citizen/pluvial';
import { PointScenario } from './PointScenario';
import { ProjectionControls, useEstimate } from './ProjectionControls';
import { todayInAsuncion } from '@/lib/scenarios/trend';
import { DEFAULT_STATE, type ScenarioState } from '@/lib/scenarios/url';
import { useScenarioData, type ScenarioData } from '@/lib/scenarios/useScenarioData';
import { nearestLocated } from '@/lib/stations';

type DemState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'nomanifest' }
  | { status: 'error'; message: string }
  | { status: 'done'; sample: DemSample };

type HydroState =
  | { status: 'idle' | 'loading' | 'unavailable' }
  | { status: 'error'; message: string }
  | { status: 'done'; scope: 'pilot' | 'country'; nearest: NearestWater | null; attribution: string };

const readers = new Map<string, Promise<RasterReader>>();

interface HydroLayers {
  pilot: HydroManifest | null;
  country: HydroManifest | null;
}

export function PointPanel({
  point,
  stations,
  manifest,
  hydro,
}: {
  point: LatLon | null;
  stations: Station[];
  manifest: DemManifest | null;
  hydro: HydroLayers;
}) {
  const [dem, setDem] = useState<DemState>({ status: 'idle' });
  const [water, setWater] = useState<HydroState>({ status: 'idle' });

  useEffect(() => {
    if (!point) return;
    const inPilot = hydro.pilot !== null && bboxContains(hydro.pilot.bbox, point.lat, point.lon);
    const layer = inPilot ? hydro.pilot : hydro.country;
    let alive = true;
    void (async () => {
      if (!layer) return alive && setWater({ status: 'unavailable' });
      setWater({ status: 'loading' });
      const fc = await loadHydroCollection(layer);
      if (!alive) return;
      setWater({
        status: 'done',
        scope: inPilot ? 'pilot' : 'country',
        nearest: nearestWater(point.lat, point.lon, fc.features),
        attribution: layer.attribution,
      });
    })().catch((e: unknown) => alive && setWater({ status: 'error', message: e instanceof Error ? e.message : 'error desconocido' }));
    return () => {
      alive = false;
    };
  }, [point, hydro]);


  useEffect(() => {
    if (!point) return;
    let alive = true;
    void (async () => {
      if (!manifest) return alive && setDem({ status: 'nomanifest' });
      const file = findDemFile(manifest.files, point.lat, point.lon);
      if (!file) return alive && setDem({ status: 'done', sample: { status: 'outside' } });
      setDem({ status: 'loading' });
      let p = readers.get(file.path);
      if (!p) {
        p = openDemReader(file, manifest.nodata);
        readers.set(file.path, p);
        p.catch(() => readers.delete(file.path));
      }
      const sample = await sampleDem(await p, point.lat, point.lon);
      if (alive) setDem({ status: 'done', sample });
    })().catch((e: unknown) => alive && setDem({ status: 'error', message: e instanceof Error ? e.message : 'error desconocido' }));
    return () => {
      alive = false;
    };
  }, [point, manifest]);

  const near = useMemo(() => (point ? nearestLocated(stations, point.lat, point.lon) : null), [point, stations]);

  if (!point) {
    return <div className="empty point-panel">Elegí un punto en el mapa o escribí una ubicación para ver su ficha.</div>;
  }

  return (
    <section className="card point-panel" aria-labelledby="ficha-title">
      <h2 id="ficha-title" style={{ marginTop: 0 }}>Ficha del punto</h2>
      <dl className="facts">
        <dt>Coordenadas</dt>
        <dd>{point.lat.toFixed(5)}, {point.lon.toFixed(5)} (WGS84 / EPSG:4326)</dd>
      </dl>
      <h3>Indicadores preliminares de exposición topográfica</h3>
      <p className="muted">
        Tres indicadores independientes, sin índice combinado ni semáforo: ninguno estima por sí solo si el punto se inunda.
      </p>
      <dl className="facts">
        <dt>Elevación DSM</dt>
        <dd>
          {dem.status === 'loading' && 'Calculando…'}
          {dem.status === 'nomanifest' && 'Sin DEM publicado todavía.'}
          {dem.status === 'error' && `No se pudo leer el DEM: ${dem.message}`}
          {dem.status === 'done' && dem.sample.status === 'outside' && 'Fuera del área con DEM publicado'}
          {dem.status === 'done' && dem.sample.status === 'nodata' && 'Sin dato en esa celda del DEM'}
          {dem.status === 'done' && dem.sample.status === 'ok' && `${dem.sample.elevationM} m (estimación)`}
        </dd>
        <dt>Pendiente aprox.</dt>
        <dd>
          {dem.status === 'done' && dem.sample.status === 'ok'
            ? dem.sample.slopeDeg !== null
              ? `${dem.sample.slopeDeg}° (ventana 3×3, Horn)`
              : dem.sample.slopeNote
            : '—'}
        </dd>
        <dt>Distancia al curso de agua más cercano</dt>
        <dd>
          {water.status === 'loading' && 'Calculando…'}
          {water.status === 'unavailable' && 'Capa hidrográfica no publicada todavía.'}
          {water.status === 'error' && `No se pudo leer la capa hidrográfica: ${water.message}`}
          {water.status === 'done' && !water.nearest && 'Sin cursos de agua en la capa.'}
          {water.status === 'done' && water.nearest && (
            <>
              {formatDistance(water.nearest.meters)} — {HYDRO_KIND_LABEL[water.nearest.kind]}
              {water.nearest.name ? ` «${water.nearest.name}»` : ' (sin nombre en OSM)'}
            </>
          )}
        </dd>
      </dl>
      <p className="msg msg-warn">
        Es la elevación de la superficie del modelo (DSM, ~30 m por celda). <strong>No es la altura de la vivienda ni la cota
        del piso.</strong>
      </p>
      {water.status === 'done' && water.scope === 'country' && (
        <p className="msg msg-warn">
          Fuera del área piloto solo hay ríos nacionales con menor detalle: arroyos, canales y drenajes no se consideran, así que
          la distancia real a un curso de agua puede ser mucho menor.
        </p>
      )}
      <p className="msg msg-warn">
        La cercanía no implica que el punto se inunde (ni la lejanía que no); OSM puede omitir cauces y canales.
        {water.status === 'done' && <> Datos: {water.attribution}, licencia ODbL.</>}
      </p>
      {manifest && (
        <>
          <dl className="facts">
            <dt>Dataset</dt><dd>{manifest.dataset} ({manifest.product_type})</dd>
            <dt>Resolución</dt><dd>{manifest.resolution_arcsec}″ (~{manifest.approx_resolution_m} m)</dd>
            <dt>Datum vertical</dt><dd>{manifest.vertical_datum}</dd>
            <dt>Atribución</dt><dd>{manifest.attribution}</dd>
          </dl>
          {manifest.warnings.length > 0 && (
            <>
              <h3>Advertencias del dataset</h3>
              <ul className="warn-list">{manifest.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </>
          )}
        </>
      )}
      <PointRain point={point} />
      <ScenarioSection point={point} />
      <h3>Estación más cercana</h3>
      {near ? (
        <p>
          <strong>{near.station.name}</strong> a {formatDistance(near.meters)} en línea recta
          {near.station.location?.precision === 'approximate' ? ' (ubicación de la estación aproximada)' : ''}.
          {near.station.latest && ` Última lectura: ${formatMeters(near.station.latest.value)} (${formatDate(near.station.latest.date)}).`}{' '}
          <span className="muted">Cercanía no implica relación hidráulica con este punto. Las estaciones sin ubicación publicada por la fuente no se consideran.</span>
        </p>
      ) : (
        <p>Sin estaciones con ubicación publicada.</p>
      )}
    </section>
  );
}

/** Escenario de conexión al río (screening) para el punto, con proyección estimativa del nivel en Asunción. */
function ScenarioSection({ point }: { point: LatLon }) {
  const st = useScenarioData();
  return (
    <>
      <h3>Escenario de conexión al río (screening, no oficial)</h3>
      {st.status === 'loading' && <p role="status">Cargando escenarios…</p>}
      {st.status === 'missing' && <p className="muted">Escenarios todavía no publicados.</p>}
      {st.status === 'error' && <p role="alert">No se pudieron cargar los escenarios: {st.message}</p>}
      {st.status === 'ready' && <ScenarioBody point={point} data={st.data} />}
    </>
  );
}

function ScenarioBody({ point, data }: { point: LatLon; data: ScenarioData }) {
  const today = useMemo(() => todayInAsuncion(new Date()), []);
  const [state, setState] = useState<ScenarioState>({ ...DEFAULT_STATE, source: 'ultimo' });
  const estimate = useEstimate(state, data, today);
  return (
    <>
      <ProjectionControls idPrefix="ficha" state={state} onChange={(p) => setState((s) => ({ ...s, ...p }))} data={data} today={today} estimate={estimate} />
      <PointScenario point={point} manifest={data.manifest} estimate={estimate} />
      <p className="help">
        <a href={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/escenarios/`}>Ver el mapa animado de escenarios</a>.
      </p>
    </>
  );
}

const PONDING_LABEL: Record<1 | 2, string> = { 1: 'hondonada somera', 2: 'hondonada profunda' };

function describePonding(p: PondingResult | null): string {
  if (!p) return 'Consultando…';
  if (p.status === 'outside') return 'Fuera del área piloto (Gran Asunción y Limpio): sin cálculo de hondonadas.';
  if (p.status === 'nodata') return 'Sin dato en esa celda.';
  if (p.status === 'error') return `No se pudo leer la capa de hondonadas: ${p.message}`;
  const { here, near } = p.ponding;
  if (here > 0) return `El punto está dentro de una ${PONDING_LABEL[here as 1 | 2]} del relieve.`;
  if (near > 0) return `El punto no está en una hondonada, pero hay una ${PONDING_LABEL[near as 1 | 2]} a menos de 60 m.`;
  return 'El punto no está en una hondonada del relieve ni cerca de una.';
}

/** Lluvia a 16 días del punto + estado de anegamiento por lluvia (hondonadas del DSM, solo área piloto). */
function PointRain({ point }: { point: LatLon }) {
  const key = `${point.lat},${point.lon}`;
  const [res, setRes] = useState<{ key: string; r: PondingResult } | null>(null);
  useEffect(() => {
    let alive = true;
    void clientData
      .pluvialManifest()
      .then(async (m) => {
        const r: PondingResult = m.status === 'ok' ? await pondingAt(m.data, point.lat, point.lon) : { status: 'error', message: m.status === 'missing' ? 'capa no publicada todavía.' : m.message };
        if (alive) setRes({ key, r });
      })
      .catch((e: unknown) => alive && setRes({ key, r: { status: 'error', message: e instanceof Error ? e.message : 'error desconocido' } }));
    return () => {
      alive = false;
    };
  }, [point, key]);
  const ponding = res && res.key === key ? res.r : null;
  return (
    <>
      <RainOutlook lat={point.lat} lon={point.lon} days={16} heading="Lluvia" testId="lluvia-punto" ponding={ponding} />
      <h3>Anegamiento por lluvia (hondonadas del relieve)</h3>
      <p data-testid="hondonada-punto">{describePonding(ponding)}</p>
      <p className="muted">
        Indicador de terreno bajo calculado solo con el relieve (DSM de 30 m, que incluye edificios y árboles): no es un mapa de agua real, no está validado con eventos reales y no considera los desagües, porque la red pluvial oficial no es pública. Se puede ver en el mapa con la casilla «Zonas donde se junta el agua de lluvia».
      </p>
    </>
  );
}
