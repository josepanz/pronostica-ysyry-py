'use client';
import { useEffect, useState } from 'react';
import type { DemManifest, FloodCorridor, FloodZones, Outlook, ScenarioManifest, TrendError, WaterProfile } from '../contracts';
import { clientData } from '../data/client';
import { buildHistory, type LevelHistory } from '../history/level';
import { HIGHLIGHT_STATION_ID } from '../stations';
import { ANCHOR_STATION_ID, OUTLOOK_STATIONS } from '../outlook/shared';
import { setActiveProfile } from './surface';
import type { Obs } from './trend';

export interface ScenarioData {
  manifest: ScenarioManifest;
  /** Perfil de la superficie del agua entre estaciones (S24); null si no está publicado (se usa el modelo anterior). */
  profile: WaterProfile | null;
  dem: DemManifest | null;
  /** Zonas del corredor y defensas (S28); null si no está publicado (solo se calcula el área piloto). */
  zones: FloodZones | null;
  /** Corredor de 90 m de los ríos Paraguay y Paraná (S31); null si no está publicado. */
  corridor: FloodCorridor | null;
  obs: Obs[];
  trend: TrendError | null;
  /** Perspectiva estacional (null si no está publicada o no valida). */
  outlook: Outlook | null;
  /** S27: perspectivas de las demás estaciones del río Paraguay (por id), para el perfil del agua. */
  stationOutlooks: Record<string, Outlook>;
  /** Serie histórica de Asunción (DMH + reconstruida a partir de Puerto Pilcomayo, desde 1910) para las fechas pasadas; null si no está publicada. */
  history: LevelHistory | null;
  issues: string[];
}

export type ScenarioDataState =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: ScenarioData };

let cached: Promise<ScenarioDataState> | null = null;

async function load(): Promise<ScenarioDataState> {
  const others = await Promise.all(
    OUTLOOK_STATIONS.filter((s) => s.id !== ANCHOR_STATION_ID).map(async (s) => [s.id, await clientData.outlook(s.id).catch(() => ({ status: 'missing' }) as const)] as const),
  );
  const stationOutlooks: Record<string, Outlook> = {};
  for (const [id, r] of others) if (r.status === 'ok') stationOutlooks[id] = r.data;
  const [m, dem, series, trend, outlook, recon, prof, zones, corridor] = await Promise.all([
    clientData.scenarioManifest(),
    clientData.demManifest(),
    clientData.series(HIGHLIGHT_STATION_ID),
    clientData.trendError(HIGHLIGHT_STATION_ID),
    clientData.outlook(HIGHLIGHT_STATION_ID).catch(() => ({ status: 'missing' }) as const),
    clientData.reconstructed(HIGHLIGHT_STATION_ID).catch(() => ({ status: 'missing' }) as const),
    clientData.waterProfile().catch(() => ({ status: 'missing' }) as const),
    clientData.floodZones().catch(() => ({ status: 'missing' }) as const),
    clientData.floodCorridor().catch(() => ({ status: 'missing' }) as const),
  ]);
  if (m.status === 'missing') return { status: 'missing' };
  if (m.status === 'invalid') return { status: 'error', message: m.message };
  const issues: string[] = [];
  if (dem.status === 'invalid') issues.push(dem.message);
  if (series.status !== 'ok') issues.push(series.status === 'invalid' ? series.message : 'Serie de Asunción no publicada: no hay nivel observado ni tendencia.');
  if (trend.status === 'invalid') issues.push(trend.message);
  if (trend.status === 'missing') issues.push('Falta el cálculo de error de la tendencia: la fuente «Tendencia observada» no está disponible.');
  if (recon.status === 'invalid') issues.push(`Serie reconstruida: ${recon.message} (no se podrá elegir fechas anteriores a las lecturas de la DMH).`);
  if (prof.status === 'invalid') issues.push(`Perfil del río: ${prof.message} (se usa el modelo de una sola estación).`);
  if (zones.status === 'invalid') issues.push(`Zonas del corredor: ${zones.message} (solo se calcula el área piloto).`);
  if (corridor.status === 'invalid') issues.push(`Corredor: ${corridor.message} (sin mapa fuera de las zonas).`);
  const profile = prof.status === 'ok' ? prof.data : null;
  setActiveProfile(profile);
  const obs = series.status === 'ok' ? series.data.observations.map((o) => ({ date: o.date, value: o.value })) : [];
  return {
    status: 'ready',
    data: {
      manifest: m.data,
      profile,
      zones: zones.status === 'ok' ? zones.data : null,
      corridor: corridor.status === 'ok' ? corridor.data : null,
      dem: dem.status === 'ok' ? dem.data : null,
      obs,
      history: buildHistory(recon.status === 'ok' ? recon.data : null, obs),
      trend: trend.status === 'ok' ? trend.data : null,
      outlook: outlook.status === 'ok' ? outlook.data : null,
      stationOutlooks,
      issues,
    },
  };
}

/** Carga (una sola vez por sesión) manifest de escenarios, DEM, serie de Asunción y error de tendencia. */
export function useScenarioData(): ScenarioDataState {
  const [state, setState] = useState<ScenarioDataState>({ status: 'loading' });
  useEffect(() => {
    let alive = true;
    cached ??= load().catch((e: unknown): ScenarioDataState => ({ status: 'error', message: e instanceof Error ? e.message : 'error desconocido' }));
    void cached.then((s) => alive && setState(s));
    return () => {
      alive = false;
    };
  }, []);
  return state;
}
