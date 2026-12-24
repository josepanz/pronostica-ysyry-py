'use client';
import { useEffect, useState } from 'react';
import type { WaterProfile } from '@/lib/contracts';
import { valueAt } from '@/lib/scenarios/rasterLoad';
import { lastStationLevel, protectionSentences, type MapArea } from '@/lib/zones/areas';
import { Disclosure } from './Disclosure';

const m1 = (n: number) => n.toFixed(1).replace('.', ',');

/** Aclaraciones de la respuesta de un lugar según su zona (S28): zona estimada y defensa que lo protege. */
export function PlaceZoneNote({ area, profile, lat, lon }: { area: MapArea | null; profile: WaterProfile | null; lat: number; lon: number }) {
  const key = `${area?.id}:${lat},${lon}`;
  const [res, setRes] = useState<{ key: string; until: number | null } | null>(null);
  useEffect(() => {
    if (!area?.protection) return;
    let alive = true;
    void valueAt(area.protection.path, area.manifest, lat, lon)
      .then((until) => alive && setRes({ key, until }))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [area, lat, lon, key]);
  if (!area) return null;
  const until = res && res.key === key ? res.until : null;
  const prot = until === null ? null : protectionSentences(until, area.stationName, lastStationLevel(profile, area.stationId));
  return (
    <>
      {prot && (
        <p className="msg msg-info" role="note" data-testid="nota-defensa">
          {prot.main}
          {prot.warning && <> <strong>{prot.warning}</strong></>}
        </p>
      )}
      {area.zone && (
        <div data-testid="nota-zona">
          <p className="msg msg-warn" role="note">
            <strong>{area.name}: estimación más incierta.</strong> Puede mostrar agua donde no la hay (por ejemplo detrás de defensas que no conocemos bien).
          </p>
          <Disclosure title="Por qué es más incierta" className="answer-more" memoryKey="zona-incierta">
            <p>
              El nivel sale de la escala de {area.stationName}, cuyo cero es estimado (±{m1(area.zone.station_zero_sigma_m)} m). {area.zone.note}
            </p>
          </Disclosure>
        </div>
      )}
    </>
  );
}
