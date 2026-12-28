import type { z } from 'zod';
import type { AutoStationsFile, Affected, ReturnPeriods, EmasDaily, EmasLatest, EmasRecent, EmasStations, Outlook, OutlookHistory, PlacesIndex, UpstreamIndex, ExternalSummary, ReconstructedSeries, GlofasFit, GlofasForecast, GlofasSeries, PressLevels, News, AnnualExtremes, CorrectionsFile, DemManifest, Evaluation, Forecast, HydroEvent, HydroManifest, RainSeries, RunsFile, SarFloodedArea, SarManifest, PluvialManifest, ScenarioManifest, FloodZones, FloodCorridor, UpstreamSeriesData, PoiData, WaterProfile, PilotRoads, Series, SourcesFile, StationsFile, TrendError } from '../contracts';
import {
  affectedSchema,
  autoStationsSchema,
  returnPeriodsSchema,
  annualExtremesSchema,
  correctionsSchema,
  demManifestSchema,
  emasDailySchema,
  emasLatestSchema,
  emasRecentSchema,
  emasStationsSchema,
  evaluationSchema,
  forecastSchema,
  glofasFitSchema,
  glofasForecastSchema,
  glofasSeriesSchema,
  outlookHistorySchema,
  outlookSchema,
  placesIndexSchema,
  reconstructedSchema,
  pressLevelsSchema,
  newsSchema,
  eventSchema,
  hydroManifestSchema,
  rainSeriesSchema,
  runsSchema,
  sarFloodedAreaSchema,
  sarManifestSchema,
  pluvialManifestSchema,
  scenarioManifestSchema,
  waterProfileSchema,
  floodZonesSchema,
  poiSchema,
  pilotRoadsSchema,
  seriesSchema,
  upstreamIndexSchema,
  externalSummarySchema,
  upstreamSeriesSchema,
  floodCorridorSchema,
  sourcesSchema,
  stationsSchema,
  trendErrorSchema,
} from '../schemas';

export type Loaded<T> =
  | { status: 'ok'; data: T }
  | { status: 'missing' }
  | { status: 'invalid'; message: string };

/** Lee un archivo relativo a data/v1. Devuelve null si no existe. */
export type ReadText = (relPath: string) => Promise<string | null>;

export function validate<T>(schema: z.ZodType<T>, text: string, label: string): Loaded<T> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { status: 'invalid', message: `${label}: no es JSON válido.` };
  }
  const result = schema.safeParse(json);
  if (result.success) return { status: 'ok', data: result.data };
  const first = result.error.issues[0];
  const where = first && first.path.length > 0 ? first.path.join('.') : '(raíz)';
  return {
    status: 'invalid',
    message: `${label}: no cumple el contrato (${where}: ${first?.message ?? 'error'}).`,
  };
}

async function load<T>(read: ReadText, relPath: string, schema: z.ZodType<T>): Promise<Loaded<T>> {
  let text: string | null;
  try {
    text = await read(relPath);
  } catch (error) {
    return {
      status: 'invalid',
      message: `${relPath}: no se pudo leer (${error instanceof Error ? error.message : 'error'}).`,
    };
  }
  if (text === null) return { status: 'missing' };
  return validate(schema, text, relPath);
}

export interface DataLoader {
  sources(): Promise<Loaded<SourcesFile>>;
  stations(): Promise<Loaded<StationsFile>>;
  autoStations(): Promise<Loaded<AutoStationsFile>>;
  series(stationId: string): Promise<Loaded<Series>>;
  runs(): Promise<Loaded<RunsFile>>;
  event(code: string): Promise<Loaded<HydroEvent>>;
  demManifest(): Promise<Loaded<DemManifest>>;
  annualExtremes(stationId: string): Promise<Loaded<AnnualExtremes>>;
  corrections(stationId: string): Promise<Loaded<CorrectionsFile>>;
  hydroManifest(layerId: string): Promise<Loaded<HydroManifest>>;
  evaluation(stationId: string): Promise<Loaded<Evaluation>>;
  forecast(stationId: string): Promise<Loaded<Forecast>>;
  rain(areaId: string): Promise<Loaded<RainSeries>>;
  glofas(pointId: string): Promise<Loaded<GlofasSeries>>;
  glofasForecast(pointId: string): Promise<Loaded<GlofasForecast>>;
  glofasFit(stationId: string): Promise<Loaded<GlofasFit>>;
  press(stationId: string): Promise<Loaded<PressLevels>>;
  scenarioManifest(): Promise<Loaded<ScenarioManifest>>;
  waterProfile(): Promise<Loaded<WaterProfile>>;
  pilotRoads(): Promise<Loaded<PilotRoads>>;
  pluvialManifest(): Promise<Loaded<PluvialManifest>>;
  trendError(stationId: string): Promise<Loaded<TrendError>>;
  sarManifest(): Promise<Loaded<SarManifest>>;
  sarFloodedArea(): Promise<Loaded<SarFloodedArea>>;
  outlook(stationId: string): Promise<Loaded<Outlook>>;
  placesIndex(): Promise<Loaded<PlacesIndex>>;
  upstreamIndex(): Promise<Loaded<UpstreamIndex>>;
  externalSummary(): Promise<Loaded<ExternalSummary>>;
  outlookHistory(stationId: string): Promise<Loaded<OutlookHistory>>;
  reconstructed(stationId: string): Promise<Loaded<ReconstructedSeries>>;
  emasStations(): Promise<Loaded<EmasStations>>;
  emasLatest(): Promise<Loaded<EmasLatest>>;
  emasDaily(year: number): Promise<Loaded<EmasDaily>>;
  emasRecent(): Promise<Loaded<EmasRecent>>;
  returnPeriods(stationId: string): Promise<Loaded<ReturnPeriods>>;
  affected(): Promise<Loaded<Affected>>;
  floodZones(): Promise<Loaded<FloodZones>>;
  floodCorridor(): Promise<Loaded<FloodCorridor>>;
  upstreamSeries(id: string): Promise<Loaded<UpstreamSeriesData>>;
  poi(): Promise<Loaded<PoiData>>;
  news(): Promise<Loaded<News>>;
}

export function createDataLoader(read: ReadText): DataLoader {
  return {
    sources: () => load(read, 'sources.json', sourcesSchema),
    stations: () => load(read, 'stations.json', stationsSchema),
    autoStations: () => load(read, 'automaticas/stations.json', autoStationsSchema),
    series: (id) => load(read, `series/${id}.json`, seriesSchema),
    runs: () => load(read, 'ingestion/runs.json', runsSchema),
    event: (code) => load(read, `events/${code}.json`, eventSchema),
    demManifest: () => load(read, 'dem/manifest.json', demManifestSchema),
    annualExtremes: (id) => load(read, `annual-extremes/${id}.json`, annualExtremesSchema),
    corrections: (id) => load(read, `corrections/${id}.json`, correctionsSchema),
    hydroManifest: (layerId) => load(read, `hydro/${layerId}.manifest.json`, hydroManifestSchema),
    evaluation: (id) => load(read, `evaluation/${id}.json`, evaluationSchema),
    forecast: (id) => load(read, `forecasts/${id}/latest.json`, forecastSchema),
    glofas: (id) => load(read, `glofas/${id}.json`, glofasSeriesSchema),
    glofasForecast: (id) => load(read, `glofas/${id}.forecast.json`, glofasForecastSchema),
    glofasFit: (id) => load(read, `glofas-fit/${id}.json`, glofasFitSchema),
    press: (id) => load(read, `press/${id}.json`, pressLevelsSchema),
    rain: (id) => load(read, `rain/${id}.json`, rainSeriesSchema),
    floodZones: () => load(read, 'scenarios/zones.json', floodZonesSchema),
    floodCorridor: () => load(read, 'scenarios/corridor.json', floodCorridorSchema),
    upstreamSeries: (id) => load(read, `upstream/${id}.json`, upstreamSeriesSchema),
    poi: () => load(read, 'poi/places.json', poiSchema),
    scenarioManifest: () => load(read, 'scenarios/manifest.json', scenarioManifestSchema),
    waterProfile: () => load(read, 'scenarios/water-profile.json', waterProfileSchema),
    pilotRoads: () => load(read, 'roads/pilot-roads.json', pilotRoadsSchema),
    pluvialManifest: () => load(read, 'pluvial/manifest.json', pluvialManifestSchema),
    outlook: (id) => load(read, `outlook/${id}.json`, outlookSchema),
    placesIndex: () => load(read, 'places/index.json', placesIndexSchema),
    upstreamIndex: () => load(read, 'upstream/index.json', upstreamIndexSchema),
    externalSummary: () => load(read, 'external/summary.json', externalSummarySchema),
    outlookHistory: (id) => load(read, `outlook/${id}.history.json`, outlookHistorySchema),
    reconstructed: (id) => load(read, `outlook/${id}.reconstructed.json`, reconstructedSchema),
    trendError: (id) => load(read, `scenarios/trend-error-${id}.json`, trendErrorSchema),
    sarManifest: () => load(read, 'sar/manifest.json', sarManifestSchema),
    sarFloodedArea: () => load(read, 'sar/flooded-area.json', sarFloodedAreaSchema),
    emasStations: () => load(read, 'emas/stations.json', emasStationsSchema),
    emasLatest: () => load(read, 'emas/latest.json', emasLatestSchema),
    emasDaily: (year) => load(read, `emas/daily/${year}.json`, emasDailySchema),
    emasRecent: () => load(read, 'emas/recent.json', emasRecentSchema),
    returnPeriods: (id) => load(read, `return-periods/${id}.json`, returnPeriodsSchema),
    affected: () => load(read, 'affected/latest.json', affectedSchema),
    news: () => load(read, 'news/latest.json', newsSchema),
  };
}
