'use client';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DemManifest, ScenarioManifest } from '@/lib/contracts';
import type { LatLon } from '@/lib/location/parse';
import { estimateTag } from '@/lib/scenarios/estimate';
import { areaAt, SCENARIO_NOTICE, UNOFFICIAL_NOTICE, waterBand } from '@/lib/scenarios/model';
import { appendLocation, parseLocationQuery } from '@/lib/location/url';
import { flatWaterParams, lutAt, mapWaterParams, noWaterParams } from '@/lib/scenarios/waterParams';
import { FloodedRoadsLayer } from './FloodedRoadsLayer';
import { useRoads } from '@/lib/roads/useRoads';
import { pluvialFeatures, pondingPerVertex } from '@/lib/roads/pluvial';
import { usePondingRaster, useRainTrigger } from '@/lib/roads/useRainContext';
import { ROADS_RAIN_COLOR } from './FloodedRoadsLayer';
import { DEPTH_LABEL } from '@/lib/scenarios/model';
import { loadRasterField } from '@/lib/scenarios/rasterLoad';
import { diffDays, todayInAsuncion } from '@/lib/scenarios/trend';
import { parseScenarioQuery, serializeScenarioQuery, type ScenarioState } from '@/lib/scenarios/url';
import { useScenarioData, type ScenarioData } from '@/lib/scenarios/useScenarioData';
import type { RasterField, TextureMode, WaterParams } from '@/lib/scenarios/waterLayer';
import { SimulationHeader } from './SimulationHeader';
import { levelSummary, scenarioShortLabel } from '@/lib/citizen/simple';
import { LocationPicker } from './LocationPicker';
import { PointScenario } from './PointScenario';
import { PoiLayerPanel } from './PoiLayerPanel';
import { ZoneWaterLayers } from './ZoneWaterLayers';
import { buildAreas, coveredText, shareWarning, zoneWarning, zonesShown, type MapArea } from '@/lib/zones/areas';
import { useParana } from '@/lib/zones/useParana';
import { useMapView } from '@/lib/zones/useMapView';
import { ROADS_ONLY_PILOT, roadsInView } from '@/lib/zones/waterZones';
import { areaWaterParams, paranaContext } from '@/lib/zones/water';
import { boundsOf } from '@/lib/zones/waterZones';
import { PondingLayerPanel } from './PondingLayerPanel';
import { Disclosure, CreditsLine } from './Disclosure';
import { GuidedTour, TourReplayButton } from './GuidedTour';
import { ShareSimulation } from './ShareSimulation';
import { estimateAny } from '@/lib/scenarios/combined';
import { buildShareMessage } from '@/lib/share/text';
import { waitForFrame } from '@/lib/share/wait';
import type { FrameInfo } from '@/lib/share/overlay';
import { fullDate } from '@/lib/history/level';
import { SarLayerPanel } from './SarLayerPanel';
import { SarSection } from './SarSection';
import { ProjectionControls, useEstimate } from './ProjectionControls';
import type { MapHandle } from './ScenarioMap';

const ScenarioMap = dynamic(() => import('./ScenarioMap'), { ssr: false, loading: () => <div className="map" role="status">Cargando mapa…</div> });
const AreaChart = dynamic(() => import('./AreaChart'), { ssr: false, loading: () => <p role="status">Cargando gráfico…</p> });
const ProjectionChart = dynamic(() => import('./ProjectionChart'), { ssr: false, loading: () => <p role="status">Cargando gráfico…</p> });

const SWEEP_SECONDS = 12;
const f2 = (n: number) => n.toFixed(2).replace('.', ',');

export function ScenarioExplorer() {
  const st = useScenarioData();
  if (st.status === 'loading') return <p role="status">Cargando escenarios…</p>;
  if (st.status === 'missing') {
    return (
      <div className="msg msg-warn" role="status">
        Los escenarios todavía no están publicados (falta <code>scenarios/manifest.json</code>). Se generan con <code>python -m pronostica_pipelines scenarios build</code>.
      </div>
    );
  }
  if (st.status === 'error') return <div className="msg msg-error" role="alert">No se pudieron cargar los escenarios: {st.message}</div>;
  return <Loaded data={st.data} />;
}

function Loaded({ data }: { data: ScenarioData }) {
  const { manifest, dem } = data;
  const today = useMemo(() => todayInAsuncion(new Date()), []);
  // Este componente solo se monta en el cliente (después de cargar los datos), así que `window` existe.
  const [state, setState] = useState<ScenarioState>(() => parseScenarioQuery(window.location.search));
  const [forceTex] = useState<TextureMode | null>(() => (new URLSearchParams(window.location.search).get('tex') === 'rgba8' ? 'rgba8' : null));
  const [field, setField] = useState<RasterField | null>(null);
  const [loadProblem, setProblem] = useState<string | null>(null);
  const problem = loadProblem;
  const [texMode, setTexMode] = useState<TextureMode | null>(null);
  const [point, setPoint] = useState<LatLon | null>(() => parseLocationQuery(window.location.search));
  const [flyKey, setFlyKey] = useState(0);
  const [t, setT] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const handle = useRef<MapHandle | null>(null);
  const rangeStop = useRef<(() => void) | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapObj, setMapObj] = useState<MapHandle['map'] | null>(null);
  const tRef = useRef(1);
  const raf = useRef<number | null>(null);
  const speedRef = useRef(speed);
  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  // Estado en la URL para compartir el escenario.
  useEffect(() => {
    const q = new URLSearchParams(serializeScenarioQuery(state));
    appendLocation(q, point);
    window.history.replaceState(null, '', `${window.location.pathname}?${q.toString()}`);
  }, [state, point]);

  // Descarga de los rasters.
  useEffect(() => {
    let alive = true;
    loadRasterField(manifest)
      .then((f) => alive && setField(f))
      .catch((e: unknown) => alive && setProblem(`No se pudieron leer los rasters: ${e instanceof Error ? e.message : String(e)}`));
    return () => {
      alive = false;
    };
  }, [manifest]);

  const { suggested_range: range, gauge } = manifest;
  const estimate = useEstimate(state, data, today);
  const roadsSt = useRoads();
  const roads = roadsSt.status === 'ready' ? roadsSt.roads : null;
  const pondRaster = usePondingRaster();
  const pond = useMemo(() => (roads && pondRaster ? pondingPerVertex(roads.ways, pondRaster) : null), [roads, pondRaster]);
  const mapRainTrigger = useRainTrigger(point?.lat ?? -25.28, point?.lon ?? -57.6, state.date ?? today, today);
  const rainRoads = useMemo(() => (roads && pond && mapRainTrigger && state.showRoads && state.mode === 'escala' ? pluvialFeatures(roads.ways, pond) : null), [roads, pond, mapRainTrigger, state.showRoads, state.mode]);
  const last = data.obs[data.obs.length - 1];
  const defaultH = Math.round((gauge.zero_msnm + (last?.value ?? 8)) * 4) / 4;
  const hTarget = Math.min(range.max_m, Math.max(range.min_m, state.h ?? defaultH));
  const u = gauge.vertical_uncertainty_m;
  const riverLevel = manifest.seeds.elevation_m.p50 - gauge.zero_msnm; // nivel de escala equivalente al cauce en el DSM

  /** Parámetros del shader en el instante t∈[0,1] de la animación (t=1: estado final elegido). Azul = nivel central; ámbar/línea opcionales. */
  const todayLevel = last?.value ?? null;
  const paramsAt = useCallback(
    (tt: number): Partial<WaterParams> => {
      if (state.mode === 'cota') {
        const h = range.min_m + tt * (hTarget - range.min_m);
        return flatWaterParams(h, true, manifest.bbox);
      }
      if (!estimate.ok) return noWaterParams();
      const at = (x: number) => riverLevel + tt * (x - riverLevel);
      const g = { ...gauge, vertical_uncertainty_m: u * tt, calibration_bias_m: (gauge.calibration_bias_m ?? 0) * tt, slope_cm_per_km: { min: gauge.slope_cm_per_km.min * tt, max: gauge.slope_cm_per_km.max * tt } };
      const dated = tt >= 1 && estimate.level.date ? { date: estimate.level.date } : {};
      return mapWaterParams(g, { central: at(estimate.level.central), low: at(estimate.level.low), high: at(estimate.level.high), ...dated }, { showWorst: state.showWorst, showToday: state.showToday, todayLevel, ...(last ? { todayDate: last.date } : {}), bbox: manifest.bbox, depth: state.depth });
    },
    [state.mode, state.showWorst, state.showToday, state.depth, hTarget, estimate, range.min_m, riverLevel, gauge, u, todayLevel, last, manifest.bbox],
  );
  /** Zonas y corredor (S28, S31): el estado final elegido (sin barrido), con la grilla y el desvío de cada área. */
  const areas = useMemo(() => buildAreas(manifest, data.zones, data.profile !== null, data.corridor), [manifest, data.zones, data.profile, data.corridor]);
  const view = useMapView(mapObj);
  const needsParana = useMemo(() => zonesShown(areas, view, point ? [point] : []).some((a) => a.river === 'parana' || a.id === 'py-pilar'), [areas, view, point]);
  const paranaSeries = useParana(data.corridor, needsParana);
  const paranaScenario = state.source === 'tendencia' ? 'ritmo' : state.outlookMode === 'pesimista' && (state.source === 'perspectiva' || state.source === 'combinada') ? 'pesimista' : 'probable';
  const paranaDate = state.date ?? today;
  const zoneParams = useCallback(
    (a: MapArea): Partial<WaterParams> => {
      if (state.mode === 'cota') return flatWaterParams(hTarget, true, a.manifest.bbox);
      const todayEstimate = last ? { central: last.value, low: last.value, high: last.value, date: last.date } : null;
      const parana = paranaContext(data.corridor, paranaSeries, paranaDate, today, paranaScenario);
      return areaWaterParams(a, estimate.ok ? estimate.level : null, todayEstimate, parana, paranaContext(data.corridor, paranaSeries, today, today), { showWorst: state.showWorst, showToday: state.showToday, depth: state.depth });
    },
    [state.mode, state.showWorst, state.showToday, state.depth, hTarget, estimate, last, data.corridor, paranaSeries, paranaDate, paranaScenario, today],
  );
  const [showOrange, setShowOrange] = useState(true);
  const paramsAtRef = useRef(paramsAt);
  useEffect(() => {
    paramsAtRef.current = paramsAt;
  }, [paramsAt]);

  useEffect(() => {
    handle.current?.layer.setParams(paramsAt(t));
  }, [paramsAt, t, mapReady]);

  // Animación: el bucle solo mueve un uniform; React se actualiza a ~10 Hz.
  const stop = useCallback(() => {
    if (raf.current !== null) cancelAnimationFrame(raf.current);
    raf.current = null;
    setPlaying(false);
  }, []);
  const play = useCallback(() => {
    if (raf.current !== null) return;
    if (tRef.current >= 1) tRef.current = 0;
    setPlaying(true);
    let prev = performance.now();
    let lastUi = 0;
    const frame = (now: number) => {
      tRef.current = Math.min(1, tRef.current + ((now - prev) / 1000 / SWEEP_SECONDS) * speedRef.current);
      prev = now;
      handle.current?.layer.setParams(paramsAtRef.current(tRef.current));
      if (now - lastUi > 100 || tRef.current >= 1) {
        lastUi = now;
        setT(tRef.current);
      }
      if (tRef.current >= 1) {
        raf.current = null;
        setPlaying(false);
        return;
      }
      raf.current = requestAnimationFrame(frame);
    };
    raf.current = requestAnimationFrame(frame);
  }, []);
  useEffect(() => () => stop(), [stop]);

  /**
   * Cambia el escenario. Si cambia la fecha o el rango (por ejemplo cada cuadro de ▶ día por día), el mapa muestra el estado
   * COMPLETO de esa fecha: se corta el barrido de «Animación» y se lleva a t = 1, para que nunca quede un cuadro a medias.
   */
  const patch = useCallback(
    (p: Partial<ScenarioState>) => {
      if ('date' in p || 'from' in p || 'to' in p) {
        stop();
        tRef.current = 1;
        setT(1);
      }
      setState((s) => ({ ...s, ...p }));
    },
    [stop],
  );

  const setProgress = (v: number) => {
    stop();
    tRef.current = v;
    setT(v);
  };
  /** Paso a paso: 0,25 m de nivel de agua por clic. */
  const step = (dir: 1 | -1) => {
    const span = state.mode === 'cota' ? hTarget - range.min_m : estimate.ok ? estimate.level.central - riverLevel : 0;
    if (Math.abs(span) < 0.01) return;
    setProgress(Math.min(1, Math.max(0, tRef.current + (dir * 0.25) / Math.abs(span))));
  };

  // Valores en vivo
  const live = paramsAt(t);
  const livePort = lutAt(live as WaterParams, gauge.port.lat);
  const liveCentral = livePort.central;
  const liveWorst = livePort.worst;
  const areaLow = areaAt(manifest.aggregates, liveCentral);
  const areaHigh = areaAt(manifest.aggregates, liveWorst);
  const liveLevel = state.mode === 'cota' ? liveCentral : estimate.ok ? liveCentral : null;

  const bandAtPort = estimate.ok && state.mode === 'escala' ? waterBand(gauge, estimate.level, gauge.port.lat) : null;
  const params = serializeScenarioQuery(state);
  const hypo = state.mode === 'cota' ? hTarget : null;

  const exportJson = () => {
    const doc = {
      kind: 'escenario-hipotetico-screening',
      notice: SCENARIO_NOTICE,
      unofficial: UNOFFICIAL_NOTICE,
      method: manifest.method,
      manifest_version: manifest.version,
      manifest_generated_at: manifest.generated_at,
      raster_sha256: manifest.file.sha256,
      dem_sha256: manifest.dem_source.sha256,
      vertical_datum: manifest.vertical_datum,
      exported_at: new Date().toISOString(),
      mode: state.mode,
      caso: state.mode === 'escala' && (state.source === 'perspectiva' || state.source === 'combinada') ? state.outlookMode : null,
      url_query: params,
      cota_hipotetica_msnm: state.mode === 'cota' ? hTarget : null,
      nivel_escala: estimate.ok && state.mode === 'escala' ? { ...estimate.level, source: state.source, date: state.date ?? today, label: estimate.label } : null,
      cota_agua_en_puerto_msnm: bandAtPort,
      supuestos: { cero_escala_msnm: gauge.zero_msnm, incertidumbre_vertical_m: u, desvio_calibrado_m: gauge.calibration_bias_m ?? 0, perfil_del_rio: data.profile ? data.profile.method : null, distancia: gauge.distance_assumption },
      area_conectada_km2: { nivel_mas_probable: areaLow, peor_caso_razonable: areaHigh },
    };
    download(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }), 'escenario-hipotetico.json');
  };
  const dated = state.source === 'combinada' || state.source === 'tendencia' || state.source === 'perspectiva' || state.source === 'historico' || state.source === 'dmh';
  const headerDate = state.date ?? today;
  const headerRange = dated ? { from: state.from ?? headerDate, to: state.to ?? headerDate } : { from: headerDate, to: headerDate };
  const showChart = state.source === 'tendencia' || state.source === 'dmh' || state.source === 'ultimo';
  const animatable = state.mode === 'escala' && dated && diffDays(headerRange.from, headerRange.to) > 0;
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });
  const setFrame = useCallback(
    (d: string) => {
      patch({ date: d });
      return waitForFrame(() => stateRef.current.date === d);
    },
    [patch],
  );
  const pessLabel = state.outlookMode === 'pesimista' && (state.source === 'perspectiva' || state.source === 'combinada') ? scenarioShortLabel('pesimista') : null;
  const frameInfo = (d: string): FrameInfo => {
    const places = point ? [{ lat: point.lat, lon: point.lon, name: 'Punto elegido', tone: 'unknown' as const, symbol: '•', verdict: '' }] : [];
    const warning = zoneWarning(zonesShown(areas, boundsOf(mapObj), places));
    if (state.mode === 'cota') {
      return { range: headerRange, date: d, levelText: null, tag: null, places, warning, title: `Cota hipotética de ${f2(hTarget)} m s.n.m.`, subtitle: 'Simulación hipotética: no es una fecha ni un nivel medido.' };
    }
    const e = estimateAny({ source: state.source, date: d, today, windowDays: state.windowDays, manualLevel: state.manualLevel, presetId: state.presetId, outlook: data.outlook, outlookMode: state.outlookMode, stationOutlooks: data.stationOutlooks, observations: data.obs, history: data.history, presets: manifest.presets, trend: data.trend });
    return { range: headerRange, date: d, levelText: e.ok ? levelSummary(e.level) : null, tag: e.ok ? estimateTag(e) : null, scenarioLabel: pessLabel, lowConfidence: e.ok ? (e.lowConfidence ?? null) : null, places, warning };
  };
  const shareLink = () => window.location.href;
  const shareMessage = () => {
    const uncertain = shareWarning(zonesShown(areas, boundsOf(mapObj), point ? [point] : []));
    const head = state.mode === 'cota' ? `Simulación hipotética del agua del río a ${f2(hTarget)} m s.n.m.` : 'Simulación de hasta dónde podría llegar el agua del río';
    return buildShareMessage({
      emoji: '🌊',
      who: '',
      head: uncertain ? `${head}. ${uncertain}` : head,
      when: state.mode === 'cota' ? 'sin fecha' : headerRange.from === headerRange.to ? `el ${fullDate(headerRange.from)}` : `del ${fullDate(headerRange.from)} al ${fullDate(headerRange.to)}`,
      scenario: state.mode === 'cota' ? null : pessLabel,
      url: shareLink(),
    });
  };
  const roadsView = roadsInView(manifest.bbox, view);
  const marker = state.mode === 'cota' ? { low: liveCentral, high: liveCentral } : { low: liveCentral, high: liveWorst };

  return (
    <div className="explorer scen">
      <div className="scen-side">
        <GuidedTour id="escenarios" />
        <div className="notice-strong" role="note">
          <strong>Escenario hipotético, no un pronóstico.</strong> Experimental y no oficial.
        </div>
        <Disclosure title="Qué es y qué no es esta simulación" memoryKey="esc-aviso">
          <p>{SCENARIO_NOTICE}</p>
        </Disclosure>
        <div className="actions"><TourReplayButton id="escenarios" /></div>
        <LocationPicker
          heading="Tu lugar (opcional)"
          idPrefix="esc-loc"
          point={point}
          getReference={() => ({ lat: -25.28, lon: -57.63 })}
          onSelect={(p) => {
            setPoint(p);
            setFlyKey((k) => k + 1);
          }}
          mapHint="También podés hacer clic en el mapa o arrastrar el punto."
        />
        <fieldset className="modes" data-tour="esc-modo">
          <legend>Qué querés simular</legend>
          <label>
            <input type="radio" name="modo" checked={state.mode === 'escala'} onChange={() => patch({ mode: 'escala' })} /> Nivel del río en la escala de Asunción
          </label>
          <label>
            <input type="radio" name="modo" checked={state.mode === 'cota'} onChange={() => patch({ mode: 'cota', h: state.h ?? defaultH })} /> Cota hipotética del agua (m s.n.m.)
          </label>
        </fieldset>

        {state.mode === 'escala' ? (
          <div data-tour="esc-fechas"><ProjectionControls idPrefix="esc" state={state} onChange={patch} data={data} today={today} estimate={estimate} stopRef={rangeStop} /></div>
        ) : (
          <fieldset className="proj">
            <legend>Cota hipotética de la superficie del agua</legend>
            <p className="help">
              Elegís una cota (m s.n.m., EGM2008, el datum del DEM). No se deriva de ninguna lectura, pronóstico ni pico histórico. Para partir del nivel de la escala de Asunción usá el otro modo.
            </p>
            <label htmlFor="h-num">Cota (m s.n.m.)</label>
            <input id="h-num" type="number" step={0.25} min={range.min_m} max={range.max_m} value={hTarget} onChange={(e) => e.target.value !== '' && patch({ h: Number(e.target.value) })} />
            <input aria-label="Cota hipotética, control deslizante" type="range" step={0.05} min={range.min_m} max={range.max_m} value={hTarget} onChange={(e) => patch({ h: Number(e.target.value) })} />
          </fieldset>
        )}

        <Disclosure title="Animación del nivel del agua (avanzado)" memoryKey="esc-anim" testId="animacion-nivel">
        <fieldset className="anim">
          <legend>Animación</legend>
          <div className="anim-row">
            <button type="button" onClick={() => step(-1)} aria-label="Paso atrás (0,25 m)" disabled={!field}>◀◀</button>
            <button type="button" onClick={playing ? stop : play} aria-pressed={playing} disabled={!field || (state.mode === 'escala' && !estimate.ok)}>
              {playing ? '⏸ Pausa' : '▶ Reproducir'}
            </button>
            <button type="button" onClick={() => step(1)} aria-label="Paso adelante (0,25 m)" disabled={!field}>▶▶</button>
          </div>
          <label htmlFor="prog">Posición de la animación</label>
          <input id="prog" type="range" min={0} max={1} step={0.005} value={t} onChange={(e) => setProgress(Number(e.target.value))} aria-valuetext={liveLevel !== null ? `${f2(liveLevel)} m s.n.m.` : undefined} />
          <label htmlFor="vel">Velocidad</label>
          <select id="vel" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
            <option value={0.5}>0,5×</option>
            <option value={1}>1×</option>
            <option value={2}>2×</option>
            <option value={4}>4×</option>
          </select>
        </fieldset>
        </Disclosure>

        <section className="card live" aria-live="off" aria-labelledby="live-h">
          <h2 id="live-h">En este instante</h2>
          <dl className="facts">
            <dt>Cota del agua {state.mode === 'escala' ? '(puerto, central)' : ''}</dt>
            <dd>{liveLevel !== null ? `${f2(liveLevel)} m s.n.m.` : '—'}</dd>
            {state.mode === 'escala' && bandAtPort && (
              <>
                <dt>Peor caso razonable (puerto)</dt>
                <dd>{f2(bandAtPort.high)} m s.n.m. (nivel alto + {u} m de incertidumbre). El azul usa solo el nivel central, sin sumar esa incertidumbre.</dd>
              </>
            )}
            <dt>{state.mode === 'cota' ? 'Área conectada al río' : 'Área con agua (nivel más probable, azul)'}</dt>
            <dd>{areaLow === null ? 'fuera del rango calculado' : `${Math.round(areaLow)} km²`}</dd>
            {state.mode === 'escala' && (
              <>
                <dt>Área adicional en el peor caso razonable</dt>
                <dd>{areaLow === null || areaHigh === null ? '—' : `${Math.round(areaHigh - areaLow)} km²`} (sin pendiente)</dd>
              </>
            )}
          </dl>
          <p className="help">El área incluye el propio cauce. Es área del relieve conectada, no área inundada.</p>
        </section>

        <ShareSimulation
          idPrefix="esc"
          tour="esc-compartir"
          map={mapObj}
          range={headerRange}
          date={headerDate}
          shareLink={shareLink}
          shareMessage={shareMessage}
          setFrame={setFrame}
          frameInfo={frameInfo}
          legendSelectors={['.scen-legend', '.sar-legend', '.ponding-legend']}
          stopPlayback={() => { stop(); rangeStop.current?.(); }}
          animatable={animatable}
          onShorten={(r) => { rangeStop.current?.(); patch({ from: r.from, to: r.to, date: r.to }); }}
          extra={<button type="button" className="btn btn-secondary" onClick={exportJson}>Exportar datos (JSON)</button>}
        />
        {data.issues.length > 0 && <div className="msg msg-warn" role="status">{data.issues.join(' ')}</div>}
      </div>

      <div className="scen-main">
        {problem && <div className="msg msg-error" role="alert">{problem}</div>}
        <div className="map-wrap" data-tour="esc-mapa">
          {state.mode === 'escala' ? (
            <SimulationHeader range={headerRange} date={headerDate} levelText={estimate.ok ? levelSummary(estimate.level) : null} tag={estimate.ok ? estimateTag(estimate) : null} lowConfidence={estimate.ok ? estimate.lowConfidence : null} />
          ) : (
            <div className="sim-header" data-testid="cabecera-simulacion"><p><strong>Cota hipotética</strong> de {f2(hTarget)} m s.n.m.: no es una fecha ni un nivel medido.</p></div>
          )}
          <Disclosure title="Capas y opciones del mapa" memoryKey="esc-capas" testId="opciones-mapa">
            {state.mode === 'escala' && (
              <div className="map-toggles">
                <label className="worst-toggle"><input type="checkbox" checked={state.showToday} onChange={(e) => patch({ showToday: e.target.checked })} /> Línea oscura: hasta dónde llega el agua hoy</label>
                <label className="worst-toggle"><input type="checkbox" checked={state.showWorst} onChange={(e) => patch({ showWorst: e.target.checked })} /> Mostrar también hasta dónde podría llegar en el peor caso razonable (rayado ámbar)</label>
                <label className="worst-toggle"><input type="checkbox" checked={state.depth} onChange={(e) => patch({ depth: e.target.checked })} data-testid="toggle-profundidad" /> Colorear el agua por profundidad (poca, media, mucha)</label>
                <label className="worst-toggle"><input type="checkbox" checked={state.showRoads} onChange={(e) => patch({ showRoads: e.target.checked })} disabled={!roads} data-testid="toggle-calles" /> Marcar calles y rutas probablemente anegadas{roads ? '' : ' (sin datos de calles)'}</label>
                <label className="worst-toggle"><input type="checkbox" checked={showOrange} onChange={(e) => setShowOrange(e.target.checked)} disabled={!roads || !state.showRoads} data-testid="toggle-calles-peor" /> Marcar en naranja las calles que solo se mojarían en el peor caso</label>
              </div>
            )}
            <SarLayerPanel map={mapObj} ready={mapReady} idPrefix="esc" date={state.mode === 'escala' ? (state.date ?? null) : null} today={today} />
            <PondingLayerPanel map={mapObj} ready={mapReady} idPrefix="esc" />
            <PoiLayerPanel map={mapObj} ready={mapReady} idPrefix="esc" onAsk={setPoint} />
          </Disclosure>
          <ScenarioMap
            field={field}
            forceTexture={forceTex}
            point={point}
            onReady={(h) => {
              handle.current = h;
              setMapObj(h.map);
              setMapReady(true);
            }}
            onTextureMode={setTexMode}
            onPick={setPoint}
            focus={point && flyKey > 0 ? { lat: point.lat, lon: point.lon, n: flyKey } : null}
            onError={setProblem}
          />
          <FloodedRoadsLayer map={mapObj} ready={mapReady} roads={roads} params={state.mode === 'escala' && estimate.ok && live.lut ? { lut: live.lut, lutSouth: live.lutSouth ?? 0, lutNorth: live.lutNorth ?? 1 } : null} show={state.mode === 'escala' && state.showRoads} includePossible={showOrange} rain={rainRoads} />
          <ZoneWaterLayers map={mapObj} ready={mapReady} areas={areas} paramsFor={zoneParams} />
          <Legend orange={showOrange} mode={state.mode} showToday={state.showToday} showWorst={state.showWorst} depth={state.depth} roads={state.showRoads && !!roads && roadsView.hasRoads} rainRoads={!!rainRoads && rainRoads.features.length > 0} roadsNote={roadsView.mixed ? ` ${ROADS_ONLY_PILOT}` : ''} />
          {texMode === 'rgba8' && <p className="help">Texturas float no disponibles en este navegador: se usa la codificación RGBA8 (misma precisión práctica).</p>}
          <p className="help">Hacé clic en el mapa para ver la cota a la que ese punto queda conectado al río.</p>
          <CreditsLine>Mapa base y calles © OpenStreetMap contributors (OpenFreeMap); relieve FABDEM (Copernicus GLO-30 sin edificios ni árboles, CC BY-NC-SA 4.0); mapa de agua: {coveredText(areas)}.</CreditsLine>
          <p className="help">Vista 3D del terreno: no incluida. La capa de agua se dibuja plana sobre el mapa y no se adapta al relieve en 3D; no se usan teselas comerciales.</p>
        </div>

        {point && (
          <section className="card" aria-labelledby="pt-h">
            <h2 id="pt-h">Punto elegido ({point.lat.toFixed(5)}, {point.lon.toFixed(5)})</h2>
            <PointScenario point={point} manifest={manifest as ScenarioManifest} estimate={estimate} hypothetical={hypo} dem={dem as DemManifest | null} />
          </section>
        )}

        <section className="card" aria-labelledby="area-h">
          <h2 id="area-h">Área conectada según la cota</h2>
          <AreaChart agg={manifest.aggregates} marker={marker} />
          <details>
            <summary>Tabla alternativa: área por cota</summary>
            <AreaTable manifest={manifest} />
          </details>
        </section>

        {state.mode === 'escala' && showChart && data.obs.length > 0 && (
          <section className="card" aria-labelledby="proj-h">
            <h2 id="proj-h">Serie reciente y proyección del nivel en Asunción</h2>
            <ProjectionChart obs={data.obs} state={state} estimate={estimate} trend={data.trend} today={today} />
            <p className="help">Línea continua: observado. Línea punteada y banda naranja: proyección no oficial. Rombo violeta: pronóstico oficial DMH.</p>
          </section>
        )}

        <SarSection levels={data.obs} />

        <section className="card" aria-labelledby="sup-h">
          <h2 id="sup-h">Supuestos y límites</h2>
          <p className="unofficial" role="note">{UNOFFICIAL_NOTICE}</p>
          <Disclosure title="Ver los supuestos y límites en detalle" memoryKey="esc-supuestos">
          <ul>
            <li>Cero de la escala de Asunción: {gauge.zero_msnm} m s.n.m. (verificado por CEMIT-UNA en 2024: {String(gauge.verification.measured_zero_msnm)} m). <a href={gauge.source_url}>Fuente</a>, consultada el {gauge.accessed_on}.</li>
            <li>El datum de la escala es «m s.n.m. local»; el DEM usa EGM2008. La diferencia no está cuantificada: comparar con agua observada por satélite sugería bajar el agua {Math.abs(manifest.calibration?.bias_m ?? 0)} m, pero el satélite no ve bajo techos ni árboles y en zonas con casas eso marcaba menos agua de la real, así que no se resta (desvío aplicado: {gauge.calibration_bias_m ?? 0} m). El azul puede marcar agua de más en campo abierto. Al peor caso se le suma además {u} m.</li>
            <li>{gauge.distance_assumption} Los ceros de las escalas distintas de Asunción son estimaciones (ver «Perfil del río» en la metodología).</li>
            <li>El relieve es FABDEM (terreno sin edificios ni árboles) de 30 m: todavía es un modelo, no la altura de tu piso. No hay profundidad precisa: solo clases anchas (poca / media / mucha).</li>
            <li>No se consideran caudal, duración, desagües, bombeo ni edificios; de las defensas solo se estiman costaneras y terraplenes de OpenStreetMap, con cota incierta. Más en <a href="../metodologia/">Metodología</a>.</li>
            <li>Vista 3D del terreno: no incluida. La capa de agua se dibuja plana sobre el mapa y no se adapta al relieve en 3D; no se usan teselas comerciales.</li>
          </ul>
          </Disclosure>
        </section>
      </div>
    </div>
  );
}

function Legend({ orange, mode, showToday, showWorst, depth, roads, rainRoads, roadsNote }: { orange: boolean; mode: 'cota' | 'escala'; showToday: boolean; showWorst: boolean; depth: boolean; roads: boolean; rainRoads: boolean; roadsNote: string }) {
  return (
    <div className="legend scen-legend" aria-label="Leyenda del escenario">
      {mode === 'escala' ? (
        <>
          <span><i className="sw sw-safe" /> Azul: agua con el nivel más probable de la fecha</span>
          {showToday && <span><i className="sw sw-today" /> Línea oscura: hasta dónde llega el agua hoy</span>}
          {showWorst && <span><i className="sw sw-poss" /> Rayado ámbar: podría llegar (peor caso razonable)</span>}
          {depth && <span data-testid="leyenda-profundidad"><i className="sw sw-depth-1" /> {DEPTH_LABEL.shallow} · <i className="sw sw-depth-2" /> {DEPTH_LABEL.medium} · <i className="sw sw-depth-3" /> {DEPTH_LABEL.deep}</span>}
          {roads && rainRoads && <span data-testid="leyenda-lluvia"><i className="sw" style={{ background: ROADS_RAIN_COLOR }} /> Violeta punteado: calles en terreno bajo con posible anegamiento por LLUVIA (no es el río){roadsNote}</span>}
          {roads && <span data-testid="leyenda-calles"><i className="sw" style={{ background: '#b42318' }} /> Línea roja: calles y rutas probablemente anegadas{orange && <> · <i className="sw" style={{ background: '#b54708' }} /> naranja discontinua: solo en el peor caso</>}{roadsNote}</span>}
          <span><i className="sw sw-none" /> Sin color: no conectado según el relieve</span>
        </>
      ) : (
        <>
          <span><i className="sw sw-shallow" /> Conectado, 0–0,5 m sobre el DSM (celeste rayado)</span>
          <span><i className="sw sw-mid" /> 0,5–1,5 m (azul medio)</span>
          <span><i className="sw sw-deep" /> más de 1,5 m (azul oscuro)</span>
          <span className="muted">Las clases de profundidad son indicativas: el DSM incluye edificios y vegetación.</span>
        </>
      )}
    </div>
  );
}

function AreaTable({ manifest }: { manifest: ScenarioManifest }) {
  const { aggregates: a } = manifest;
  const rows: { h: number; km2: number }[] = [];
  for (let i = 0; i < a.area_km2.length; i++) {
    const h = a.min_m + i * a.step_m;
    if (Math.abs(h - Math.round(h)) < 1e-9) rows.push({ h, km2: a.area_km2[i] ?? 0 });
  }
  return (
    <table className="data-table">
      <caption>Área con relieve conectado al río por cota del agua (incluye el cauce)</caption>
      <thead>
        <tr><th scope="col">Cota (m s.n.m.)</th><th scope="col">Nivel equivalente en la escala (m)</th><th scope="col">Área (km²)</th></tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.h}>
            <th scope="row">{r.h}</th>
            <td>{(r.h - manifest.gauge.zero_msnm).toFixed(2).replace('.', ',')}</td>
            <td>{r.km2.toFixed(0)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

