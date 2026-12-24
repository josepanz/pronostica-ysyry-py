'use client';
import { useEffect, useState } from 'react';
import type { WaterProfile } from '@/lib/contracts';
import { valueAt } from '@/lib/scenarios/rasterLoad';
import { ZONE_UNCERTAIN, cityWarning, corridorWarning, lastStationLevel, protectionSentences, type MapArea } from '@/lib/zones/areas';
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
      {area.zone?.very_uncertain && (
        <div data-testid="nota-zona">
          <p className="msg msg-warn" role="note">
            <strong>{cityWarning([area])}</strong>
          </p>
          <Disclosure title="Qué tan bien anduvo la prueba" className="answer-more" memoryKey="zona-incierta">
            <p>
              Comparado con imágenes de satélite (13 y 18 de diciembre de 2026), de cada 100 partes pintadas fuera del cauce, entre{' '}
              {Math.round(Math.min(...(area.zone.false_alarm ?? [0])) * 100)} y {Math.round(Math.max(...(area.zone.false_alarm ?? [0])) * 100)} no tenían agua visible (el satélite no ve bajo techos ni árboles). Nivel: escala de {area.stationName}, cero estimado (±
              {m1(area.zone.station_zero_sigma_m)} m). {area.zone.note}
            </p>
          </Disclosure>
        </div>
      )}
      {area.tramo && (
        <div data-testid="nota-corredor">
          <p className="msg msg-warn" role="note">
            <strong>{corridorWarning([area])}</strong>
          </p>
        </div>
      )}
      {area.zone && !area.zone.very_uncertain && (
        <div data-testid="nota-zona">
          <p className="msg msg-warn" role="note">
            <strong>Estimación más incierta:</strong> en {area.name} el mapa {ZONE_UNCERTAIN}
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
