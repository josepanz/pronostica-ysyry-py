'use client';
import { useEffect, useMemo, useState } from 'react';
import type { PilotRoads } from '@/lib/contracts';
import { nearbyFlooded, nearbyRuns, radarSeenFn, roadsSentences, type FloodLut } from '@/lib/roads/flooded';
import { pluvialRuns } from '@/lib/roads/pluvial';
import { useRainTrigger } from '@/lib/roads/useRainContext';
import { loadSarMask, sarAtPoint, type SarMask } from '@/lib/sar/mask';
import { sarForDate } from '@/lib/sar/retro';
import { sarDate } from '@/lib/sar/text';
import { useSar } from '@/lib/sar/useSar';

export const NEARBY_RADIUS_M = 800;

interface Props {
  roads: PilotRoads;
  params: FloodLut;
  lat: number;
  lon: number;
  date: string;
  today: string;
  /** Hondonadas por vértice (S20): con lluvia fuerte para la fecha habilita «posible anegamiento por lluvia». */
  pond?: readonly Uint8Array[] | null;
}

/**
 * «Calles cerca con agua»: las calles y rutas de OSM a menos de 800 m cuyo terreno queda por debajo del agua del mapa. Muestra aparte
 * lo probable (azul) y lo que solo pasaría en el peor caso (ámbar), y marca las que la última pasada del radar también vio con agua.
 * Aunque la casa no se inunde, la calle de acceso sí puede: por eso va en cada respuesta.
 */
export function NearbyRoads({ roads, params, lat, lon, date, today, pond }: Props) {
  const trigger = useRainTrigger(lat, lon, date, today);
  const st = useSar();
  const past = date < today;
  const target = useMemo(() => {
    if (st.status !== 'ready') return null;
    if (past) {
      const f = sarForDate(st.data.manifest, st.data.series, date);
      return f.mask ? f.mask.entry : null;
    }
    return [...st.data.manifest.masks].sort((a, b) => b.datetime.localeCompare(a.datetime))[0] ?? null;
  }, [st, past, date]);
  const [mask, setMask] = useState<{ path: string; m: SarMask } | null>(null);
  useEffect(() => {
    if (st.status !== 'ready' || !target) return;
    let alive = true;
    const { manifest } = st.data;
    loadSarMask(target.path, manifest.bbox, manifest.grid.width, manifest.grid.height)
      .then((m) => alive && setMask({ path: target.path, m }))
      .catch(() => undefined); // sin imagen del satélite, la lista sale igual
    return () => {
      alive = false;
    };
  }, [st, target]);
  const radar = mask && target && mask.path === target.path ? mask.m : null;
  const list = useMemo(
    () =>
      nearbyFlooded(
        roads.ways,
        roads.classes,
        lat,
        lon,
        NEARBY_RADIUS_M,
        params,
        true,
        radar ? radarSeenFn((la, lo) => sarAtPoint(radar, la, lo).kind === 'water-here') : undefined,
      ),
    [roads, params, lat, lon, radar],
  );
  const rainList = useMemo(
    () => (trigger && pond ? nearbyRuns(roads.ways, roads.classes, lat, lon, NEARBY_RADIUS_M, (w, i) => pluvialRuns(w, pond[i] as Uint8Array)) : []),
    [roads, lat, lon, trigger, pond],
  );
  const s = roadsSentences([...list, ...rainList]);
  const when = past ? 'ese día' : 'con lo más probable';
  return (
    <div className="nearby-roads" data-testid="calles-cerca">
      {s.probable ? (
        <p>
          <strong>Calles cerca con agua ({past ? 'ese día' : 'probable'}):</strong> {s.probable}.
        </p>
      ) : (
        <p>
          <strong>Calles cerca:</strong> ninguna aparece anegada a menos de {NEARBY_RADIUS_M} m {when}. Un relieve de 30 m no ve cordones, terraplenes ni desagües.
        </p>
      )}
      {s.possible && (
        <p className="muted">
          {past ? 'Contando la incertidumbre, también habrían podido anegarse' : 'Podrían anegarse en el peor caso razonable'}: {s.possible}.
        </p>
      )}
      {trigger && pond && (
        <p data-testid="calles-lluvia" className="nearby-rain">
          <strong>Calles cerca con posible anegamiento por lluvia (no es el río):</strong> {s.rain ?? `ninguna a menos de ${NEARBY_RADIUS_M} m`}. Es terreno bajo del relieve y {trigger.text}. No sabemos si hay desagüe.
        </p>
      )}
      <p className="help">
        Calles de OpenStreetMap (puede faltar alguna). {radar && target ? `Las marcadas «el radar también vio agua» coinciden con la pasada del ${sarDate(target.date)}; ` : ''}el radar no ve agua entre edificios, así que su ausencia no descarta nada.
      </p>
    </div>
  );
}
