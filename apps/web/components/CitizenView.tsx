'use client';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BIG_DISCLAIMER_HEAD,
  NOT_ONLY_RIVER,
  PREPARE_LIST,
  SEASON_TEXT,
  TONE_TITLE,
  answerForPlace,
  centralVerdict,
  dayMonth,
  gapSentence,
  longDate,
  meters,
  nearestReference,
  nextDays,
  riverForScenario,
  SCENARIO_LABEL,
  scenarioShortLabel,
  type CitizenScenario,
  riverSentence,
  riverSourceTag,
  levelSummary,
  shortDate,
  toneTitleFor,
  worstVerdict,
  type PlaceAnswer,
  type PlaceTerrain,
  type RiverForDate,
  type Tone,
} from '@/lib/citizen/simple';
import { OUTLOOK_NOTICE, outlookEnd, usableOutlook } from '@/lib/outlook/shared';
import { MAX_PLACES, addPlace, loadPlaces, removePlace, samePlace, savePlaces, type SavedPlace } from '@/lib/citizen/places';
import { parseCitizenQuery, serializeCitizenQuery } from '@/lib/citizen/url';
import { clampRange, setTo, type DateRange } from '@/lib/citizen/range';
import type { LatLon } from '@/lib/location/parse';
import { connectLevelAt, elevationAt, loadRasterField } from '@/lib/scenarios/rasterLoad';
import { addDays, diffDays, todayInAsuncion } from '@/lib/scenarios/trend';
import { mapWaterParams, noWaterParams } from '@/lib/scenarios/waterParams';
import { FloodedRoadsLayer, ROADS_POSSIBLE_COLOR, ROADS_PROBABLE_COLOR, ROADS_RAIN_COLOR } from './FloodedRoadsLayer';
import { NearbyRoads } from './NearbyRoads';
import { pluvialFeatures, pondingPerVertex } from '@/lib/roads/pluvial';
import { usePondingRaster, useRainTrigger } from '@/lib/roads/useRainContext';
import { useRoads } from '@/lib/roads/useRoads';
import type { FloodLut } from '@/lib/roads/flooded';
import { DEPTH_LABEL } from '@/lib/scenarios/model';
import { useScenarioData, type ScenarioData } from '@/lib/scenarios/useScenarioData';
import type { RasterField } from '@/lib/scenarios/waterLayer';
import { IconCloudRain, IconPin } from './Icons';
import { DateRangeControls, useRangePlayer } from './DateRangeControls';
import { LocationPicker } from './LocationPicker';
import { PlaceRain } from './PlaceRain';
import { OutsideRiver } from './OutsideRiver';
import { pondingAt, type PondingResult } from '@/lib/citizen/pluvial';
import { clientData } from '@/lib/data/client';
import type { PluvialManifest } from '@/lib/contracts';
import { SarEvidence } from './SarEvidence';
import { SimulationHeader } from './SimulationHeader';
import { SarRetroOverlay } from './SarRetroOverlay';
import { sarForDate } from '@/lib/sar/retro';
import { useSar } from '@/lib/sar/useSar';
import { fullDate } from '@/lib/history/level';
import type { MapHandle, PlaceMarker } from './ScenarioMap';
import type * as maplibregl from 'maplibre-gl';
import { PondingLayerPanel } from './PondingLayerPanel';
import { Disclosure, CreditsLine } from './Disclosure';
import { GuidedTour, TourReplayButton } from './GuidedTour';
import { ShareSimulation } from './ShareSimulation';
import { PlaceZoneNote } from './PlaceZoneNote';
import { PoiLayerPanel } from './PoiLayerPanel';
import { ZoneWaterLayers } from './ZoneWaterLayers';
import { areaAtPoint, buildAreas, coveredText, resolveArea, shareWarning, zoneWarning, zonesShown, type MapArea } from '@/lib/zones/areas';
import { paranaAsRiver, paranaStationAt } from '@/lib/zones/parana';
import { useParana } from '@/lib/zones/useParana';
import { useMapView } from '@/lib/zones/useMapView';
import { ROADS_ONLY_PILOT, roadsInView } from '@/lib/zones/waterZones';
import { areaBand, areaWaterParams, paranaContext, type ParanaContext } from '@/lib/zones/water';
import { boundsOf } from '@/lib/zones/waterZones';
import { buildShareMessage } from '@/lib/share/text';
import { waitForFrame } from '@/lib/share/wait';
import type { FrameInfo } from '@/lib/share/overlay';
import { DISCLAIMER_MORE, DISCLAIMER_SHORT } from '@/lib/ux/copy';

const ScenarioMap = dynamic(() => import('./ScenarioMap'), { ssr: false, loading: () => <div className="map" role="status">Cargando mapa…</div> });

const HORIZON = 14;
const SYMBOL: Record<Tone, string> = { safe: '✓', near: '!', likely: '✕', unknown: '?' };
const EMOJI: Record<Tone, string> = { safe: '🟢', near: '🟡', likely: '🔴', unknown: '⚪' };

interface Entry {
  id: string;
  name: string;
  lat: number;
  lon: number;
  saved: boolean;
}
const keyOf = (p: { lat: number; lon: number }) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;

function ToneIcon({ tone }: { tone: Tone }) {
  const common = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false, className: 'tone-icon' } as const;
  if (tone === 'safe') return <svg {...common}><circle cx="12" cy="12" r="9.5" /><path d="m7.5 12.5 3 3 6-7" /></svg>;
  if (tone === 'near') return <svg {...common}><path d="M12 3 22 20.5H2z" /><path d="M12 10v5M12 17.8v.1" /></svg>;
  if (tone === 'likely') return <svg {...common}><path d="M8 2.5h8L21.5 8v8L16 21.5H8L2.5 16V8z" /><path d="m9 9 6 6M15 9l-6 6" /></svg>;
  return <svg {...common}><circle cx="12" cy="12" r="9.5" /><path d="M9.5 9.4a2.6 2.6 0 1 1 3.6 2.4c-.7.4-1.1.9-1.1 1.7M12 17v.1" /></svg>;
}

export function CitizenView() {
  const st = useScenarioData();
  if (st.status === 'loading') return <p role="status">Cargando los datos del río y del relieve…</p>;
  if (st.status === 'missing') {
    return <div className="msg msg-warn" role="status">Los datos para esta vista todavía no están publicados. Volvé a intentar más tarde.</div>;
  }
  if (st.status === 'error') return <div className="msg msg-error" role="alert">No se pudieron cargar los datos: {st.message}</div>;
  return <Loaded data={st.data} />;
}

function Loaded({ data }: { data: ScenarioData }) {
  const { manifest, dem, obs, trend, history } = data;
  const { gauge, presets } = manifest;
  /** Áreas con mapa de agua: piloto + zonas de 30 m (S28) + tramos de 90 m del corredor (S31). */
  const areas = useMemo(() => buildAreas(manifest, data.zones, data.profile !== null, data.corridor), [manifest, data.zones, data.profile, data.corridor]);
  const covered = useMemo(() => coveredText(areas), [areas]);
  const today = useMemo(() => todayInAsuncion(new Date()), []);
  const outlook = useMemo(() => usableOutlook(data.outlook, today), [data.outlook, today]);
  const lastMax = outlook ? outlookEnd(outlook) : addDays(today, HORIZON);
  /** Fecha más antigua elegible: la primera con nivel medido o reconstruido (S22); sin serie histórica, hoy. */
  const minDate = history && history.start < today ? history.start : today;

  const [initial] = useState(() => parseCitizenQuery(window.location.search, today, minDate));
  const [range, setRange] = useState<DateRange>(() => clampRange(initial.range ?? { from: today, to: today }, minDate, lastMax));
  const [date, setDate] = useState<string>(() => initial.shown ?? initial.range?.to ?? today);
  const [saved, setSaved] = useState<SavedPlace[]>(() => loadPlaces(window.localStorage));
  const [candidate, setCandidate] = useState<LatLon | null>(() => (initial.lat !== null && initial.lon !== null ? { lat: initial.lat, lon: initial.lon } : null));
  const [candidateName, setCandidateName] = useState(initial.name);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [terrain, setTerrain] = useState<Record<string, PlaceTerrain & { areaId?: string }>>({});
  const requested = useRef(new Set<string>());
  const [focus, setFocus] = useState<{ lat: number; lon: number; n: number } | null>(null);
  const [field, setField] = useState<RasterField | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapObj, setMapObj] = useState<maplibregl.Map | null>(null);
  const handle = useRef<MapHandle | null>(null);
  const [msg, setMsg] = useState<{ kind: 'info' | 'warn' | 'error'; text: string } | null>(null);
  const [saveName, setSaveName] = useState('');
  const [scenario, setScenario] = useState<CitizenScenario>(initial.scenario);
  const [showWorstMap, setShowWorstMap] = useState(true);
  const [showTodayLine, setShowTodayLine] = useState(true);
  const [showDepth, setShowDepth] = useState(false);
  const [showRoads, setShowRoads] = useState(true);
  /** Calles naranjas (solo peor caso): casilla propia, independiente del rayado ámbar (S28). */
  const [showOrange, setShowOrange] = useState(true);
  const roadsSt = useRoads();
  const roads = roadsSt.status === 'ready' ? roadsSt.roads : null;
  const pondRaster = usePondingRaster();
  const pond = useMemo(() => (roads && pondRaster ? pondingPerVertex(roads.ways, pondRaster) : null), [roads, pondRaster]);

  const offset = diffDays(today, date);
  const beyond = offset > HORIZON;

  /* ---- lugares ---- */
  const entries = useMemo<Entry[]>(() => {
    const list: Entry[] = saved.map((p) => ({ id: p.id, name: p.name, lat: p.lat, lon: p.lon, saved: true }));
    if (candidate && !saved.some((p) => samePlace(p, candidate))) {
      list.push({ id: 'candidato', name: candidateName ?? 'Lugar elegido', lat: candidate.lat, lon: candidate.lon, saved: false });
    }
    return list;
  }, [saved, candidate, candidateName]);
  const active = entries.find((e) => e.id === activeId) ?? entries[entries.length - 1] ?? null;

  const pick = useCallback((p: LatLon, label?: string) => {
    setCandidate(p);
    setCandidateName(label ?? null);
    setActiveId('candidato');
    setFocus({ ...p, n: Date.now() });
    setMsg(null);
  }, []);

  const savePlace = () => {
    if (!candidate) return;
    const r = addPlace(saved, saveName, candidate.lat, candidate.lon, `p${Date.now().toString(36)}`);
    if (!r.ok) {
      setMsg({ kind: 'warn', text: r.reason });
      return;
    }
    const ok = savePlaces(window.localStorage, r.places);
    setSaved(r.places);
    setSaveName('');
    setActiveId(r.places[r.places.length - 1]?.id ?? null);
    setMsg(ok ? { kind: 'info', text: 'Guardado en este dispositivo.' } : { kind: 'warn', text: 'No pudimos guardarlo en este navegador (¿modo privado?). Lo verás solo mientras la página esté abierta.' });
  };
  const dropPlace = (id: string) => {
    const next = removePlace(saved, id);
    setSaved(next);
    savePlaces(window.localStorage, next);
    setActiveId(null);
  };

  /* ---- relieve de cada lugar ---- */
  useEffect(() => {
    for (const e of entries) {
      const k = keyOf(e);
      if (requested.current.has(k)) continue;
      requested.current.add(k);
      const set = (t: PlaceTerrain & { areaId?: string }) => setTerrain((prev) => ({ ...prev, [k]: t }));
      resolveArea(areas, e.lat, e.lon, (a) => connectLevelAt(a.manifest, e.lat, e.lon))
        .then(async (r) => {
          if (!r) return set({ status: 'outside' });
          if (r.connect === null) return set({ status: 'nodata', areaId: r.area.id });
          const elev = await elevationAt(r.area.manifest, e.lat, e.lon).catch(() => null);
          set({ status: 'ok', connectLevel: r.connect, elevation: elev, areaId: r.area.id });
        })
        .catch((err: unknown) => set({ status: 'error', message: err instanceof Error ? err.message : 'No se pudo leer el relieve.' }));
    }
  }, [entries, manifest, areas, dem]);

  /* ---- hondonadas (anegamiento por lluvia) del lugar activo ---- */
  const [pluvialM, setPluvialM] = useState<PluvialManifest | null>(null);
  const [pondingRes, setPondingRes] = useState<{ key: string; r: PondingResult } | null>(null);
  useEffect(() => {
    let alive = true;
    void clientData.pluvialManifest().then((r) => alive && r.status === 'ok' && setPluvialM(r.data)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  const activeKey = active ? keyOf(active) : null;
  useEffect(() => {
    if (!pluvialM || !active || !activeKey) return;
    let alive = true;
    void pondingAt(pluvialM, active.lat, active.lon).then((r) => alive && setPondingRes({ key: activeKey, r }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pluvialM, activeKey]);
  const ponding = pondingRes && pondingRes.key === activeKey ? pondingRes.r : null;

  /* ---- raster para el mapa ---- */
  useEffect(() => {
    let alive = true;
    loadRasterField(manifest)
      .then((f) => alive && setField(f))
      .catch((e: unknown) => alive && setProblem(`No se pudo cargar el relieve del mapa: ${e instanceof Error ? e.message : String(e)}`));
    return () => {
      alive = false;
    };
  }, [manifest]);

  /* ---- río por día (hoy…+14) y para la fecha elegida ---- */
  const days = useMemo(() => nextDays(today, HORIZON), [today]);
  const riverBy = useMemo(() => {
    const m = new Map<string, RiverForDate>();
    for (const d of days) m.set(d, riverForScenario({ date: d, today, observations: obs, presets, trend, outlook, stationOutlooks: data.stationOutlooks, history }, scenario));
    return m;
  }, [days, today, obs, presets, trend, outlook, scenario, data.stationOutlooks, history]);
  const river: RiverForDate = useMemo(
    () => riverBy.get(date) ?? riverForScenario({ date, today, observations: obs, presets, trend, outlook, stationOutlooks: data.stationOutlooks, history }, scenario),
    [riverBy, date, today, obs, presets, trend, outlook, scenario, data.stationOutlooks, history],
  );
  const past = date < today;
  const last = obs[obs.length - 1] ?? null;

  /** Área que de verdad tiene mapa en el lugar (mientras se lee el relieve, la primera que lo contiene). */
  const areaFor = useCallback(
    (e: { lat: number; lon: number }): MapArea | null => {
      const t = terrain[keyOf(e)];
      return t ? (areas.find((a) => a.id === t.areaId) ?? null) : areaAtPoint(areas, e.lat, e.lon);
    },
    [terrain, areas],
  );

  /* ---- Paraná (S31): sus lecturas se descargan solo si hay un lugar o un mapa que las use ---- */
  const view = useMapView(mapObj);
  const needsParana = useMemo(() => zonesShown(areas, view, entries).some((a) => a.river === 'parana' || a.id === 'py-pilar'), [areas, view, entries]);
  const paranaSeries = useParana(data.corridor, needsParana);
  const paranaFor = useCallback((d: string): ParanaContext | null => paranaContext(data.corridor, paranaSeries, d, today, scenario), [data.corridor, paranaSeries, today, scenario]);

  /** El río que corresponde al lugar: el de Asunción o, en el Paraná, el propio. */
  const riverAt = useCallback(
    (e: { lat: number; lon: number } | null, r: RiverForDate, d: string): RiverForDate => {
      const area = e ? areaFor(e) : null;
      if (!e || area?.river !== 'parana') return r;
      const ctx = paranaFor(d);
      return ctx ? paranaAsRiver(ctx.corridor, ctx.river, e.lon, area.reservoir) : { ok: false, kind: 'insufficient', reason: 'Cargando las lecturas del río Paraná…' };
    },
    [areaFor, paranaFor],
  );

  const answerFor = useCallback(
    (e: Entry, r: RiverForDate, d: string): PlaceAnswer => {
      const t = terrain[keyOf(e)];
      if (!t) return { tone: 'unknown', why: 'nodata', detail: 'Calculando…' };
      const area = areaFor(e);
      const rv = riverAt(e, r, d);
      const band = area && rv.ok ? areaBand(area, rv.level, e.lat, e.lon, paranaFor(d)) : null;
      return answerForPlace(area?.manifest.gauge ?? gauge, rv, t, e.lat, { band, covered });
    },
    [terrain, gauge, areaFor, riverAt, paranaFor, covered],
  );
  const answers = useMemo(() => entries.map((e) => ({ e, a: answerFor(e, river, date), rv: riverAt(e, river, date), loading: terrain[keyOf(e)] === undefined })), [entries, answerFor, riverAt, river, date, terrain]);
  const activeRiver = riverAt(active, river, date);
  const onParana = active !== null && areaFor(active)?.river === 'parana';
  /** «río en Asunción 8,2 m» o la escala del Paraná del lugar elegido. */
  const headerLevel = useCallback(
    (r: RiverForDate): string | null => {
      if (!r.ok) return null;
      const area = active ? areaFor(active) : null;
      if (r.source !== 'parana' || !active || !area || !data.corridor) return levelSummary(r.level);
      return `río Paraná en ${paranaStationAt(data.corridor, active.lon, area.reservoir).name} ${meters(r.level.central)} m`;
    },
    [active, areaFor, data.corridor],
  );

  /* ---- mapa: agua del nivel más probable de la fecha (misma banda que el texto y el color) ---- */
  const mapParams = useMemo(
    () =>
      river.ok
        ? mapWaterParams(gauge, river.level, { showWorst: showWorstMap, showToday: showTodayLine, todayLevel: last?.value ?? null, ...(last ? { todayDate: last.date } : {}), bbox: manifest.bbox, depth: showDepth })
        : null,
    [river, gauge, manifest.bbox, showWorstMap, showTodayLine, last, showDepth],
  );
  const floodLut = useMemo<FloodLut | null>(() => (mapParams?.lut ? { lut: mapParams.lut, lutSouth: mapParams.lutSouth ?? 0, lutNorth: mapParams.lutNorth ?? 1 } : null), [mapParams]);
  /** Lluvia fuerte para la fecha cerca del lugar activo (o del centro del piloto): habilita la capa de calles con posible anegamiento por lluvia. */
  const rainAnchor = active ?? { lat: -25.28, lon: -57.6 };
  const mapRainTrigger = useRainTrigger(rainAnchor.lat, rainAnchor.lon, date, today);
  const rainRoads = useMemo(() => (roads && pond && mapRainTrigger && showRoads ? pluvialFeatures(roads.ways, pond) : null), [roads, pond, mapRainTrigger, showRoads]);
  const zoneParams = useCallback(
    (a: MapArea) => {
      const todayLevel = last ? { central: last.value, low: last.value, high: last.value, date: last.date } : null;
      return areaWaterParams(a, river.ok ? river.level : null, todayLevel, paranaFor(date), paranaFor(today), { showWorst: showWorstMap, showToday: showTodayLine, depth: showDepth });
    },
    [river, date, today, paranaFor, showWorstMap, showTodayLine, last, showDepth],
  );
  useEffect(() => {
    const h = handle.current;
    if (!h) return;
    h.layer.setParams(mapParams ?? noWaterParams());
  }, [mapParams, mapReady, field]);

  const markers = useMemo<PlaceMarker[]>(
    () =>
      answers.map(({ e, a, loading }) => {
        const tone: Tone = loading ? 'unknown' : a.tone;
        return { id: e.id, lat: e.lat, lon: e.lon, tone, symbol: SYMBOL[tone], active: e.id === active?.id, draggable: !e.saved, label: `${e.name}: ${loading ? 'calculando' : TONE_TITLE[tone]}` };
      }),
    [answers, active?.id],
  );

  /* ---- ▶ recorrer el rango elegido (de a 1 día hasta un año; más allá, por mes) ---- */
  const player = useRangePlayer(range, date, setDate);
  const playing = player.playing;
  /** Fuente del cuadro mostrado («medido (DMH)», «reconstruido · satélite»…), para el ▶ pasado→futuro. */
  const sar = useSar();
  const frameTag = useMemo(() => {
    const parts = [`fuente: ${riverSourceTag(river)}`];
    if (sar.status === 'ready' && date < today) {
      const m = sarForDate(sar.data.manifest, sar.data.series, date).mask;
      if (m) parts.push(m.offsetDays === 0 ? 'con imagen del satélite de ese día' : `con imagen del satélite (${m.entry.date})`);
    }
    return parts.join(' · ');
  }, [river, sar, date, today]);
  /** Cambia el rango: se muestra «hasta». */
  const applyRange = (r: DateRange) => {
    const c = clampRange(r, minDate, lastMax);
    setRange(c);
    setDate(c.to);
  };
  const chooseDate = (d: string) => {
    player.stop();
    applyRange(setTo(range, d, minDate, lastMax));
  };

  /* ---- URL (para recargar / compartir) ---- */
  useEffect(() => {
    const q = serializeCitizenQuery({ lat: active?.lat, lon: active?.lon, range, shown: date, scenario });
    window.history.replaceState(null, '', `${window.location.pathname}${q ? `?${q}` : ''}`);
  }, [active?.lat, active?.lon, range, date, scenario]);

  /* ---- compartir ---- */
  const activeAnswer = active ? answers.find((x) => x.e.id === active.id) : undefined;
  const roadsView = roadsInView(manifest.bbox, view);
  const roadsNote = roadsView.mixed ? ` ${ROADS_ONLY_PILOT}` : '';
  const shareUrl = () => `${window.location.origin}${window.location.pathname}?${serializeCitizenQuery({ lat: active?.lat, lon: active?.lon, range, shown: date, scenario })}`;
  const shareText = () => {
    const tone: Tone = activeAnswer?.a.tone ?? 'unknown';
    const a = activeAnswer?.a;
    const head = a && a.tone !== 'unknown' ? `${centralVerdict(a, activeAnswer.rv.ok && activeAnswer.rv.source === 'perspectiva', past)}. ${worstVerdict(a, past)}` : toneTitleFor(tone, false, past);
    const uncertain = shareWarning(zonesShown(areas, null, active ? [active] : []));
    return buildShareMessage({ emoji: EMOJI[tone], who: active ? `${active.saved ? active.name : 'Mi lugar'}: ` : '', head: uncertain ? `${head}. ${uncertain.replace(/\.$/, '')}` : head, when: past ? `el ${fullDate(date)}` : `para el ${dayMonth(date)}`, scenario: past ? null : [scenarioShortLabel(scenario), river.ok && !onParana && river.lowConfidence ? river.lowConfidence.replace(/\.$/, '').toLowerCase() : null].filter(Boolean).join(', ') || null, url: shareUrl() });
  };
  /* ---- exportar imagen / video / GIF (S26): cada cuadro se arma con datos puros; la fecha la mueve el mismo estado que ▶ ---- */
  const dateRef = useRef(date);
  useEffect(() => {
    dateRef.current = date;
  });
  const setFrame = useCallback(
    (d: string) => {
      setDate(d);
      return waitForFrame(() => dateRef.current === d);
    },
    [],
  );
  const frameInfo = (d: string): FrameInfo => {
    const base = riverBy.get(d) ?? riverForScenario({ date: d, today, observations: obs, presets, trend, outlook, stationOutlooks: data.stationOutlooks, history }, scenario);
    const r = riverAt(active, base, d);
    return {
      range,
      date: d,
      warning: zoneWarning(zonesShown(areas, boundsOf(mapObj), entries)),
      levelText: headerLevel(r),
      tag: riverSourceTag(r),
      lowConfidence: r.ok ? (r.lowConfidence ?? null) : null,
      scenarioLabel: d < today ? null : scenarioShortLabel(scenario),
      places: entries.map((e) => {
        const loading = terrain[keyOf(e)] === undefined;
        const a = answerFor(e, base, d);
        const rv = riverAt(e, base, d);
        const tone: Tone = loading ? 'unknown' : a.tone;
        return { lat: e.lat, lon: e.lon, name: e.name, tone, symbol: SYMBOL[tone], verdict: loading ? 'calculando…' : centralVerdict(a, rv.ok && rv.source === 'perspectiva', d < today) };
      }),
    };
  };

  const refText = river.ok && !onParana ? nearestReference(river.level.central, presets).sentence : '';
  const rain = active ? `/mapa/?lat=${active.lat.toFixed(5)}&lon=${active.lon.toFixed(5)}` : '/mapa/';

  return (
    <div className="citizen">
      <GuidedTour id="ciudadano" />
      <div className="big-disclaimer" role="note">
        <strong>{BIG_DISCLAIMER_HEAD}</strong> {DISCLAIMER_SHORT}
      </div>
      <Disclosure title="Qué quiere decir «experimental»" className="short-more" memoryKey="ciudadano-aviso">
        <p>{DISCLAIMER_MORE}</p>
      </Disclosure>
      <div className="actions"><TourReplayButton id="ciudadano" /></div>

      {/* Paso 1 */}
      <section className="step" aria-labelledby="paso1" data-tour="lugar">
        <h2 id="paso1"><span className="step-n" aria-hidden="true">1</span> Tu lugar</h2>
        <LocationPicker
          heading={null}
          idPrefix="loc"
          saved={saved}
          point={active ? { lat: active.lat, lon: active.lon } : null}
          getReference={() => ({ lat: -25.28, lon: -57.63 })}
          onSelect={(p, _source, label) => pick(p, label)}
          mapHint="También podés tocar un punto en el mapa de más abajo o arrastrar el punto."
        />
        <div className="actions">
          <a className="btn btn-secondary" href="#mapa-ciudadano">Ir al mapa ↓</a>
        </div>
        {msg && <div className={`msg msg-${msg.kind}`} role="status">{msg.text}</div>}

        {entries.length > 0 && (
          <div className="chips" role="group" aria-label="Tus lugares">
            {entries.map((e) => (
              <button key={e.id} type="button" className="place-chip" aria-pressed={e.id === active?.id} onClick={() => { setActiveId(e.id); setFocus({ lat: e.lat, lon: e.lon, n: Date.now() }); }}>
                <IconPin /> {e.name}{e.saved ? '' : ' (sin guardar)'}
              </button>
            ))}
          </div>
        )}
        {candidate && !saved.some((p) => samePlace(p, candidate)) && (
          <form className="save-form" onSubmit={(ev) => { ev.preventDefault(); savePlace(); }}>
            <label htmlFor="place-name">Ponele un nombre para guardarlo y compararlo (hasta {MAX_PLACES} lugares)</label>
            <div className="form-row">
              <input id="place-name" type="text" list="place-names" maxLength={30} value={saveName} onChange={(e) => setSaveName(e.target.value)} autoComplete="off" placeholder="Mi casa" />
              <datalist id="place-names"><option value="Mi casa" /><option value="Casa de mis padres" /><option value="Mi trabajo" /></datalist>
              <button type="submit" className="btn" disabled={saved.length >= MAX_PLACES}>Guardar lugar</button>
            </div>
          </form>
        )}
        <p className="help">Se guarda solo en este dispositivo; no se envía a ningún servidor.</p>
      </section>

      {/* Paso 2 */}
      <section className="step" aria-labelledby="paso2" data-tour="fechas">
        <h2 id="paso2"><span className="step-n" aria-hidden="true">2</span> ¿Para qué fecha?</h2>
        <DateRangeControls idPrefix="rango" today={today} min={minDate} max={lastMax} history={history} frameTag={frameTag} range={range} date={date} player={player} onRange={applyRange} />
        <div className="day-strip" role="group" aria-label={active ? `Cómo se ve cada día para ${active.name}` : 'Días'}>
          {days.map((d) => {
            const r = riverBy.get(d);
            const e = active;
            const t = e && r ? (terrain[keyOf(e)] ? answerFor(e, r, d).tone : 'unknown') : 'unknown';
            return (
              <button key={d} type="button" className={`day tone-${t}`} aria-pressed={d === date} aria-label={`${longDate(d)}: ${active ? TONE_TITLE[t] : 'elegí un lugar'}`} onClick={() => chooseDate(d)}>
                <span className="day-sym" aria-hidden="true">{active ? SYMBOL[t] : '·'}</span>
                <span className="day-d" aria-hidden="true">{shortDate(d)}</span>
              </button>
            );
          })}
        </div>
        <p className="help">Los símbolos resumen cada día para el lugar marcado: ✓ no llegaría · ! podría llegar cerca · ✕ es probable que llegue · ? sin datos.</p>
      </section>

      {/* Respuesta */}
      <section className="step" aria-labelledby="respuesta" data-tour="respuesta">
        <h2 id="respuesta"><span className="step-n" aria-hidden="true">3</span> {past ? `Lo que pasó el ${fullDate(date)}` : `La respuesta para el ${dayMonth(date)}`}</h2>
        {!past && (
          <fieldset className="scenario-picker" data-testid="selector-escenario">
            <legend>Escenario</legend>
            {(['probable', 'pesimista', 'ritmo'] as const).map((k) => (
              <label key={k} className="worst-toggle">
                <input type="radio" name="escenario-ciudadano" value={k} checked={scenario === k} onChange={() => { player.stop(); setScenario(k); }} /> {SCENARIO_LABEL[k]}
                {k === 'ritmo' && beyond && <span className="muted"> (solo se puede calcular para las próximas 2 semanas)</span>}
              </label>
            ))}
          </fieldset>
        )}
        <div aria-live={playing ? 'off' : 'polite'} aria-atomic="false" className="answers" data-testid="respuesta">
          <div className="river-box">
            {activeRiver.ok ? (
              <>
                <p className="river-main">{activeRiver.sentence ?? riverSentence(date, activeRiver.level, last, today)}</p>
                {past && activeRiver.source === 'reconstruido' && <p className="msg msg-info" role="note" data-testid="aviso-reconstruido"><strong>Reconstruido, no medido.</strong> {activeRiver.assumption}</p>}
                {activeRiver.lowConfidence && <p className="msg msg-warn" role="note" data-testid="menos-confiable"><strong>{activeRiver.lowConfidence}</strong></p>}
                {activeRiver.source === 'perspectiva' && <p className="msg msg-warn" role="note"><strong>Perspectiva, muy incierta.</strong> {OUTLOOK_NOTICE}</p>}
                <p className="muted">{past ? 'Fuente' : 'Dato'}: {activeRiver.sourceText}.</p>
                {activeRiver.cautions.map((c) => <p key={c} className="msg msg-warn">{c}</p>)}
                {(refText || (activeRiver.assumption && !(past && activeRiver.source === 'reconstruido')) || (activeRiver.daysAhead > 7 && activeRiver.source !== 'perspectiva')) && (
                  <Disclosure title="Cómo se calcula este nivel" memoryKey="ciudadano-nivel" testId="como-se-calcula-nivel">
                    {refText && <p>{refText}</p>}
                    {activeRiver.assumption && !(past && activeRiver.source === 'reconstruido') && <p>{activeRiver.assumption}</p>}
                    {activeRiver.daysAhead > 7 && activeRiver.source !== 'perspectiva' && <p>Cuanto más lejos la fecha, menos confiable es la estimación.</p>}
                  </Disclosure>
                )}
              </>
            ) : (
              <>
                <p className="river-main">{activeRiver.kind === 'nodata' ? 'No tenemos el nivel del río de ese día.' : activeRiver.kind === 'horizon' ? 'Para esa fecha no hay estimación posible.' : 'No pudimos estimar el nivel del río para esa fecha.'}</p>
                <p>{activeRiver.reason}</p>
                {activeRiver.kind === 'horizon' && scenario !== 'ritmo' && <p>{SEASON_TEXT}</p>}
              </>
            )}
          </div>

          {entries.length === 0 && <div className="empty">Elegí un lugar en el paso 1 y te decimos si el agua del río le llegaría.</div>}

          {answers.map(({ e, a, rv, loading }) => {
            const tone: Tone = loading ? 'unknown' : a.tone;
            return (
              <article key={e.id} className={`answer tone-${tone}${e.id === active?.id ? ' is-active' : ''}`} aria-labelledby={`ans-${e.id}`}>
                <ToneIcon tone={tone} />
                <div className="answer-body">
                  <p className="answer-place" id={`ans-${e.id}`}>{e.name}{e.saved ? '' : ' (sin guardar)'}</p>
                  <p className="answer-title">{loading ? 'Calculando…' : centralVerdict(a, rv.ok && rv.source === 'perspectiva', past)}</p>
                  {!loading && a.tone === 'unknown' && <p>{a.detail}</p>}
                  {!loading && a.tone !== 'unknown' && (
                    <>
                      <p className="answer-worst">{worstVerdict(a, past)}</p>
                      <p>{gapSentence(a.marginCentral, past)}</p>
                      {areaFor(e)?.river === 'parana' && rv.ok && <p className="muted" data-testid="rio-parana">{rv.sentence} {rv.sourceText}.</p>}
                      {roads && floodLut && river.ok && areaFor(e)?.kind === 'pilot' && <NearbyRoads roads={roads} params={floodLut} lat={e.lat} lon={e.lon} date={date} today={today} pond={pond} />}
                      <PlaceZoneNote area={areaFor(e)} profile={data.profile} lat={e.lat} lon={e.lon} />
                      <Disclosure title="Ver más sobre esta respuesta" className="answer-more" memoryKey="ciudadano-respuesta">
                      <p className="muted">
                        {past ? (
                          <>Es lo que dice el relieve del mapa (incluye edificios y árboles) con el nivel de ese día; no es una medición en tu lugar. {a.tone === 'safe' && 'Quedó con buen margen.'}{a.tone === 'near' && 'Quedó cerca: con la incertidumbre podría haber sido alcanzado.'}{a.tone === 'likely' && 'La altura es la del relieve, no la de tu piso.'}</>
                        ) : (
                          <>
                            {a.tone === 'safe' && 'Hay buen margen, incluso en el peor caso razonable. Igual, seguí los avisos oficiales.'}
                            {a.tone === 'near' && 'Con lo más probable queda a salvo, pero la incertidumbre es grande: podría ser alcanzado.'}
                            {a.tone === 'likely' && 'La altura es la del relieve del mapa (incluye edificios y árboles): no es la altura de tu piso. Podría variar.'}
                          </>
                        )}
                      </p>
                      </Disclosure>
                    </>
                  )}
                </div>
                <div className="answer-actions">
                  <button type="button" className="btn btn-secondary" onClick={() => { setActiveId(e.id); setFocus({ lat: e.lat, lon: e.lon, n: Date.now() }); }}>Ver en el mapa</button>
                  {e.saved && <button type="button" className="btn btn-secondary" onClick={() => dropPlace(e.id)} aria-label={`Quitar ${e.name}`}>Quitar</button>}
                </div>
              </article>
            );
          })}
        </div>
        {active && terrain[keyOf(active)]?.status === 'outside' && <OutsideRiver name={active.name} lat={active.lat} lon={active.lon} scenario={scenario} covered={covered} />}
        {active && terrain[keyOf(active)]?.status !== 'outside' && <SarEvidence name={active.name} lat={active.lat} lon={active.lon} date={date} today={today} />}
        {active && <PlaceRain name={active.name} lat={active.lat} lon={active.lon} today={today} range={range} date={date} ponding={ponding} />}
        <p className="msg msg-info" role="note">
          <IconCloudRain className="note-icon" /> {NOT_ONLY_RIVER}{' '}
          <Link href={rain} prefetch={false}>Ver el pronóstico de lluvia de este punto</Link>.
        </p>
      </section>

      {/* Mapa */}
      <section className="step" aria-labelledby="mapa-h" id="mapa-ciudadano">
        <h2 id="mapa-h"><span className="step-n" aria-hidden="true">4</span> {past ? `El mapa del ${fullDate(date)}` : `El mapa para el ${dayMonth(date)}`}</h2>
        {problem && <div className="msg msg-error" role="alert">{problem}</div>}
        <SimulationHeader range={range} date={date} levelText={headerLevel(activeRiver)} tag={riverSourceTag(activeRiver)} lowConfidence={activeRiver.ok ? activeRiver.lowConfidence : null} />
        <div className="map-wrap citizen-map" data-tour="mapa">
          <ScenarioMap
            field={field}
            forceTexture={null}
            point={null}
            markers={markers}
            focus={focus}
            ariaLabel={past ? `Mapa con la zona donde llegó el agua del río el ${dayMonth(date)}` : `Mapa con la zona donde el agua del río podría llegar el ${dayMonth(date)}`}
            onReady={(h) => {
              handle.current = h;
              setMapObj(h.map);
              setMapReady(true);
            }}
            onTextureMode={() => undefined}
            onPick={(p) => pick(p)}
            onError={setProblem}
          />
        </div>
        <ZoneWaterLayers map={mapObj} ready={mapReady} areas={areas} paramsFor={zoneParams} />
        <Disclosure title="Capas y opciones del mapa" memoryKey="ciudadano-capas" testId="opciones-mapa">
          <div className="map-toggles">
            <label className="worst-toggle"><input type="checkbox" checked={showTodayLine} onChange={(e) => setShowTodayLine(e.target.checked)} /> Mostrar con una línea oscura hasta dónde llega el agua hoy</label>
            <label className="worst-toggle"><input type="checkbox" checked={showWorstMap} onChange={(e) => setShowWorstMap(e.target.checked)} /> Mostrar también hasta dónde podría llegar en el peor caso razonable (rayado ámbar)</label>
            <label className="worst-toggle"><input type="checkbox" checked={showDepth} onChange={(e) => setShowDepth(e.target.checked)} data-testid="toggle-profundidad" /> Colorear el agua por profundidad (poca, media, mucha)</label>
            <label className="worst-toggle"><input type="checkbox" checked={showRoads} onChange={(e) => setShowRoads(e.target.checked)} disabled={!roads} data-testid="toggle-calles" /> Marcar calles y rutas probablemente anegadas{roads ? '' : ' (sin datos de calles)'}</label>
            <label className="worst-toggle"><input type="checkbox" checked={showOrange} onChange={(e) => setShowOrange(e.target.checked)} disabled={!roads || !showRoads} data-testid="toggle-calles-peor" /> Marcar en naranja las calles que solo se mojarían en el peor caso</label>
          </div>
          <PoiLayerPanel map={mapObj} ready={mapReady} idPrefix="ciud" onAsk={pick} />
          <SarRetroOverlay map={mapObj} ready={mapReady} date={date} today={today} />
          <PondingLayerPanel map={mapObj} ready={mapReady} idPrefix="ciud" />
        </Disclosure>
        <FloodedRoadsLayer map={mapObj} ready={mapReady} roads={roads} params={floodLut} show={showRoads && river.ok} includePossible={showOrange} rain={rainRoads} />
        <div className="legend citizen-legend" aria-label="Leyenda del mapa">
          <span><i className="sw sw-safe" /> Azul: {past ? 'el agua del río con el nivel de ese día (medido o reconstruido)' : 'el agua del río con el nivel más probable de esa fecha'}</span>
          {showTodayLine && <span><i className="sw sw-today" /> Línea oscura: hasta dónde llega el agua hoy</span>}
          {showWorstMap && <span><i className="sw sw-poss" /> Rayado ámbar: {past ? 'podría haber llegado (contando la incertidumbre)' : 'podría llegar (peor caso razonable)'}</span>}
          {showDepth && <span data-testid="leyenda-profundidad"><i className="sw sw-depth-1" /> {DEPTH_LABEL.shallow} · <i className="sw sw-depth-2" /> {DEPTH_LABEL.medium} · <i className="sw sw-depth-3" /> {DEPTH_LABEL.deep}</span>}
          {showRoads && roads && roadsView.hasRoads && rainRoads && rainRoads.features.length > 0 && <span data-testid="leyenda-lluvia"><i className="sw" style={{ background: ROADS_RAIN_COLOR }} /> Violeta punteado: calles en terreno bajo con posible anegamiento por LLUVIA (no es el río){roadsNote}</span>}
          {showRoads && roads && roadsView.hasRoads && <span data-testid="leyenda-calles"><i className="sw" style={{ background: ROADS_PROBABLE_COLOR }} /> Línea roja: calles y rutas probablemente anegadas{showOrange && <> · <i className="sw" style={{ background: ROADS_POSSIBLE_COLOR }} /> naranja discontinua: solo en el peor caso</>}{roadsNote}</span>}
          <span><i className="sw sw-none" /> Sin color: el agua no llegaría según el relieve (solo en {covered}; fuera no hay mapa)</span>
        </div>
        <p className="help">Tocá un punto del mapa para ver ese lugar. {river.ok ? '' : 'Para esta fecha no se dibuja agua porque no hay dato ni estimación.'}</p>
        <CreditsLine>Mapa base y calles © OpenStreetMap contributors (OpenFreeMap) · relieve FABDEM (Copernicus GLO-30 sin edificios ni árboles, CC BY-NC-SA 4.0) · mapa de agua: {covered}</CreditsLine>
      </section>

      {/* Qué hacer */}
      <section className="step" aria-labelledby="prepararte">
        <h2 id="prepararte">Cómo prepararte</h2>
        <p><strong>Emergencias: 911.</strong></p>
        <Disclosure title="Qué conviene hacer para prepararte" memoryKey="ciudadano-preparar">
          <ul className="prepare">{PREPARE_LIST.map((t) => <li key={t}>{t}</li>)}</ul>
        </Disclosure>
      </section>

      {/* Compartir */}
      <section className="step" aria-labelledby="compartir" data-tour="compartir">
        <h2 id="compartir">Compartir o descargar</h2>
        <ShareSimulation
          idPrefix="ciud"
          map={mapObj}
          range={range}
          date={date}
          shareLink={shareUrl}
          shareMessage={shareText}
          setFrame={setFrame}
          frameInfo={frameInfo}
          legendSelectors={['.citizen-legend', '.sar-legend', '.ponding-legend']}
          stopPlayback={player.stop}
          onShorten={(r) => { player.stop(); applyRange(r); }}
          animatable={diffDays(range.from, range.to) > 0}
        />
      </section>

      {/* Detalles técnicos */}
      <Disclosure title="Cómo se calcula y detalles técnicos" memoryKey="ciudadano-tecnico" testId="detalles-tecnicos">
        <TechDetails river={activeRiver} parana={onParana} active={active} activeAnswer={activeAnswer?.a ?? null} terrain={active ? terrain[keyOf(active)] : undefined} gauge={(active ? areaFor(active)?.manifest.gauge : undefined) ?? gauge} date={date} />
      </Disclosure>
    </div>
  );
}

function TechDetails({
  river,
  parana,
  active,
  activeAnswer,
  terrain,
  gauge,
  date,
}: {
  river: RiverForDate;
  parana: boolean;
  active: Entry | null;
  activeAnswer: PlaceAnswer | null;
  terrain: PlaceTerrain | undefined;
  gauge: ScenarioData['manifest']['gauge'];
  date: string;
}) {
  return (
    <div>
      <dl className="facts">
        <dt>Fecha</dt><dd>{date}</dd>
        <dt>{parana ? 'Nivel del río Paraná (escala usada)' : 'Nivel del río en la escala de Asunción'}</dt>
        <dd>{river.ok ? `${meters(river.level.central)} m (rango ${meters(river.level.low)}–${meters(river.level.high)} m). ${river.sourceText}.` : river.reason}</dd>
        {!parana && <><dt>Cero de la escala</dt><dd>{gauge.zero_msnm} m s.n.m. (la escala marca 0 a esa altura sobre el nivel del mar)</dd></>}
        {active && <><dt>Lugar</dt><dd>{active.lat.toFixed(5)}, {active.lon.toFixed(5)}</dd></>}
        {terrain?.status === 'ok' && <><dt>Altura del terreno para que el agua llegue (conexión al río)</dt><dd>{meters(terrain.connectLevel, 1)} m s.n.m.</dd></>}
        {activeAnswer && activeAnswer.tone !== 'unknown' && (
          <>
            <dt>Altura del agua en ese lugar</dt>
            <dd>Más probable ≈ {meters(activeAnswer.band.central, 1)} m s.n.m. (azul). Peor caso razonable ≈ {meters(activeAnswer.band.high, 1)} m s.n.m. (ámbar). El rango bajo, {meters(activeAnswer.band.low, 1)} m, ya no se usa para pintar.</dd>
            <dt>Margen (terreno − agua)</dt>
            <dd>≈ {meters(activeAnswer.marginCentral, 1)} m (de {meters(activeAnswer.marginMin, 1)} a {meters(activeAnswer.marginMax, 1)} m)</dd>
          </>
        )}
      </dl>
      <p>
        Método: el nivel de la escala se convierte en altura sobre el nivel del mar sumando el cero de la escala; entre estaciones de la DMH (Concepción, Rosario, Asunción, Villeta, Alberdi, Pilar…) la superficie del agua se interpola por latitud (los ceros distintos de Asunción son estimaciones). No se resta nada por la comparación con satélite (no ve agua bajo techos ni árboles); solo para el peor caso se suman {gauge.vertical_uncertainty_m} m de incertidumbre.
        El agua «llega» donde el relieve queda conectado al río por debajo de esa altura. El agua se pinta en azul donde el relieve queda conectado al río por debajo de la altura del nivel más probable. Rojo: ese nivel llega. Amarillo: no llega, pero sí en el peor caso razonable (nivel alto + incertidumbre) o queda a menos de 1 m de margen. Verde: el terreno queda más de 1 m por encima del peor caso razonable.
        El relieve es un modelo de 30 m que incluye edificios y árboles: no es la altura de tu piso.
      </p>
      <p>
        <Link href="/escenarios/" prefetch={false}>Escenarios (modo avanzado)</Link> · <Link href="/metodologia/" prefetch={false}>Metodología</Link>
      </p>
    </div>
  );
}
