'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import type { Outlook, Station } from '@/lib/contracts';
import { clientData } from '@/lib/data/client';
import { dayMonth, meters, type CitizenScenario } from '@/lib/citizen/simple';
import { OUTLOOK_NOTICE, usableOutlook } from '@/lib/outlook/shared';
import { classifyOutside } from '@/lib/places/outside';
import { formatDistance } from '@/lib/geo/haversine';
import { todayInAsuncion } from '@/lib/scenarios/trend';

/** Qué podemos decir de un lugar fuera del mapa de inundación: estación DMH más cercana, nivel de hoy, perspectiva y aclaraciones. */
export function OutsideRiver({ name, lat, lon, scenario = 'probable' }: { name: string; lat: number; lon: number; scenario?: CitizenScenario }) {
  const [stations, setStations] = useState<Station[] | null>(null);
  const [outlook, setOutlook] = useState<{ id: string; data: Outlook | null } | null>(null);
  useEffect(() => {
    let alive = true;
    void clientData.stations().then((r) => alive && setStations(r.status === 'ok' ? r.data.stations : []));
    return () => {
      alive = false;
    };
  }, []);
  const info = useMemo(() => (stations ? classifyOutside(lat, lon, stations) : null), [stations, lat, lon]);
  const stationId = info?.kind === 'paraguay' || info?.kind === 'chaco' || info?.kind === 'lejos' ? (info.station.river === 'Paraguay' ? info.station.id : null) : null;
  useEffect(() => {
    if (!stationId) return;
    let alive = true;
    void clientData.outlook(stationId).then((r) => alive && setOutlook({ id: stationId, data: r.status === 'ok' ? r.data : null })).catch(() => alive && setOutlook({ id: stationId, data: null }));
    return () => {
      alive = false;
    };
  }, [stationId]);
  const today = useMemo(() => todayInAsuncion(new Date()), []);
  const usable = outlook && outlook.id === stationId ? usableOutlook(outlook.data, today) : null;

  if (!stations) return <p role="status">Buscando la estación del río más cercana…</p>;
  if (!info) return <div className="msg msg-warn" role="status">{`${name}: sin estaciones del río con ubicación publicada.`}</div>;
  const s = info.station;
  const keys = usable?.key_dates?.slice(0, 3) ?? [];
  return (
    <section className="outside-river" aria-labelledby="fuera-mapa" data-testid="fuera-del-mapa">
      <h3 id="fuera-mapa">Río cerca de {name}</h3>
      <p className="msg msg-warn" role="note"><strong>{info.headline}</strong></p>
      {info.notes.map((n) => <p key={n} className="muted">{n}</p>)}
      <p data-testid="estacion-cercana">
        Estación más cercana: <strong>{s.name}</strong> (río {s.river ?? '—'}, a {formatDistance(info.km * 1000)}).{' '}
        {s.latest ? <>Último nivel: <strong>{meters(s.latest.value)} m</strong> el {dayMonth(s.latest.date)}.</> : 'Sin lectura reciente.'}{' '}
        <Link href={`/estaciones/${s.id}/`} prefetch={false}>Ver la estación</Link>
      </p>
      {keys.length > 0 && (
        <div data-testid="perspectiva-estacion">
          <p>
            Perspectiva experimental de {s.name} (muy incierta){scenario === 'pesimista' ? ', caso pesimista razonable (se superaría solo 1 de cada 10 veces)' : ''}:{' '}
            {keys.map((k) => (scenario === 'pesimista' ? `${dayMonth(k.date)}: ${meters(k.p90)} m` : `${dayMonth(k.date)}: ${meters(k.p50)} m (entre ${meters(k.p10)} y ${meters(k.p90)})`)).join(' · ')}.
          </p>
          {scenario === 'ritmo' && <p className="muted">El escenario «al ritmo de la última semana» solo se calcula para Asunción: no cambia estas cifras.</p>}
          <p className="muted">{OUTLOOK_NOTICE} Es el nivel del río en esa estación, no la altura del agua en tu lugar.</p>
        </div>
      )}
      <p className="help">Más abajo está la lluvia pronosticada y observada cerca de tu lugar: en zonas sin mapa del río, la lluvia es lo más útil que podemos decirte.</p>
    </section>
  );
}
