'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import type { AutoStation, Outlook, Station, UpstreamStationSummary } from '@/lib/contracts';
import { COMPANION_NOTE, changeText, newerCompanion, riverLabel } from '@/lib/places/auto';
import { pairedGauge, shortTrend, trendText, withApproxLocations, type ShortTrend } from '@/lib/places/rivers';
import { clientData } from '@/lib/data/client';
import { dayMonth, meters, type CitizenScenario } from '@/lib/citizen/simple';
import { OUTLOOK_NOTICE, isParanaOutlook, lowConfidenceOn, usableOutlook } from '@/lib/outlook/shared';
import { classifyOutside } from '@/lib/places/outside';
import { formatDistance } from '@/lib/geo/haversine';
import { todayInAsuncion } from '@/lib/scenarios/trend';

/** Qué podemos decir de un lugar fuera del mapa de inundación: estación DMH más cercana, nivel de hoy, perspectiva y aclaraciones. */
export function OutsideRiver({ name, lat, lon, scenario = 'probable', covered }: { name: string; lat: number; lon: number; scenario?: CitizenScenario; covered?: string }) {
  const [stations, setStations] = useState<Station[] | null>(null);
  const [outlook, setOutlook] = useState<{ id: string; data: Outlook | null } | null>(null);
  const [gauges, setGauges] = useState<UpstreamStationSummary[]>([]);
  const [autos, setAutos] = useState<AutoStation[]>([]);
  const [trends, setTrends] = useState<Record<string, ShortTrend | null>>({});
  useEffect(() => {
    let alive = true;
    void clientData.stations().then((r) => alive && setStations(r.status === 'ok' ? withApproxLocations(r.data.stations) : []));
    void clientData.autoStations().then((r) => alive && setAutos(r.status === 'ok' ? r.data.stations : [])).catch(() => undefined);
    void clientData.upstreamIndex().then((r) => alive && setGauges(r.status === 'ok' ? r.data.stations : [])).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  const today = useMemo(() => todayInAsuncion(new Date()), []);
  const info = useMemo(() => (stations ? classifyOutside(lat, lon, stations, covered, autos, today) : null), [stations, lat, lon, covered, autos, today]);
  const river = info?.station.river;
  const stationId = info && (river === 'Paraguay' || isParanaOutlook(info.station.id)) ? info.station.id : null;
  const mainId = info?.station.id;
  const secondId = info?.secondary?.station.id;
  useEffect(() => {
    let alive = true;
    for (const id of [mainId, secondId]) {
      if (!id) continue;
      void clientData.series(id).then((r) => {
        if (alive && r.status === 'ok') setTrends((t) => ({ ...t, [id]: shortTrend(r.data.observations.slice(-20).map((o) => [o.date, o.value] as const)) }));
      }).catch(() => undefined);
    }
    return () => {
      alive = false;
    };
  }, [mainId, secondId]);
  useEffect(() => {
    if (!stationId) return;
    let alive = true;
    void clientData.outlook(stationId).then((r) => alive && setOutlook({ id: stationId, data: r.status === 'ok' ? r.data : null })).catch(() => alive && setOutlook({ id: stationId, data: null }));
    return () => {
      alive = false;
    };
  }, [stationId]);
  const usable = outlook && outlook.id === stationId ? usableOutlook(outlook.data, today) : null;

  if (!stations) return <p role="status">Buscando la estación del río más cercana…</p>;
  if (!info) return <div className="msg msg-warn" role="status">{`${name}: sin estaciones del río con ubicación publicada.`}</div>;
  const s = info.station;
  const auto = info.auto;
  const companion = newerCompanion(autos, s.id, s.latest?.date);
  const keys = usable?.key_dates?.slice(0, 3) ?? [];
  const pair = river === 'Paraná' ? pairedGauge(s, gauges) : null;
  const withheld = outlook && outlook.id === stationId && outlook.data?.status === 'withheld' ? outlook.data.withheld_reasons?.[0] : null;
  return (
    <section className="outside-river" aria-labelledby="fuera-mapa" data-testid="fuera-del-mapa">
      <h3 id="fuera-mapa">Río cerca de {name}</h3>
      <p className="msg msg-warn" role="note"><strong>{info.headline}</strong></p>
      {info.notes.map((n) => <p key={n} className="muted">{n}</p>)}
      {auto?.station.latest && (
        <div data-testid="estacion-automatica">
          <p>
            Estación automática más cercana: <strong>{auto.station.name}</strong> ({riverLabel(auto.station.river)}, a {formatDistance(auto.km * 1000)}). Nivel: <strong>{meters(auto.station.latest.value)} m</strong> el {dayMonth(auto.station.latest.date)}; {changeText(auto.station.latest.change_cm)}.{' '}
            <Link href={`/estaciones/${auto.station.id}/`} prefetch={false}>Ver la estación automática</Link>
          </p>
          <p className="muted">{auto.station.location.note}</p>
        </div>
      )}
      <p data-testid="estacion-cercana">
        {auto ? 'Estación convencional más cercana' : 'Estación más cercana'}: <strong>{s.name}</strong> (río {s.river ?? '—'}, a {formatDistance(info.km * 1000)}).{' '}
        {s.latest ? <>Último nivel: <strong>{meters(s.latest.value)} m</strong> el {dayMonth(s.latest.date)}.</> : 'Sin lectura reciente.'}{' '}
        <Link href={`/estaciones/${s.id}/`} prefetch={false}>Ver la estación</Link>
      </p>
      {companion?.latest && (
        <p data-testid="lectura-automatica">
          Lectura más reciente (automática): <strong>{meters(companion.latest.value)} m</strong> el {dayMonth(companion.latest.date)}; {changeText(companion.latest.change_cm)}. {COMPANION_NOTE}
        </p>
      )}
      {trends[s.id] !== undefined && <p data-testid="tendencia-estacion">{trendText(trends[s.id] ?? null)}</p>}
      {s.location?.precision === 'approximate' && <p className="muted">{s.location.note}</p>}
      {pair?.gauge.latest && (
        <div data-testid="escala-vecina">
          <p>
            Enfrente o cerca, del lado argentino (escala de <strong>{pair.gauge.name}</strong>, a {formatDistance(pair.km * 1000)} de la estación): <strong>{meters(pair.gauge.latest.value)} m</strong> el {dayMonth(pair.gauge.latest.date)}.{' '}
            {trendText(shortTrend(pair.gauge.recent ?? []))}
          </p>
          {pair.gauge.reference_levels && (
            <p>
              Niveles oficiales de esa escala: <strong>alerta {meters(pair.gauge.reference_levels.alert_m)} m</strong>, <strong>evacuación {meters(pair.gauge.reference_levels.evacuation_m)} m</strong>{' '}
              (fuente: <a href={pair.gauge.reference_levels.source_url}>INA Argentina</a>). Valen para esa regla, no para la altura del agua en tu lugar ni para la estación DMH.
            </p>
          )}
        </div>
      )}
      {info.secondary && info.secondary.station.latest && (
        <p data-testid="estacion-secundaria">
          Río {info.secondary.station.river}: estación <strong>{info.secondary.station.name}</strong> (a {formatDistance(info.secondary.km * 1000)}), <strong>{meters(info.secondary.station.latest.value)} m</strong> el {dayMonth(info.secondary.station.latest.date)}.{' '}
          {trends[info.secondary.station.id] !== undefined ? trendText(trends[info.secondary.station.id] ?? null) : ''}{' '}
          <Link href={`/estaciones/${info.secondary.station.id}/`} prefetch={false}>Ver la estación</Link>
        </p>
      )}
      {withheld && <p className="muted" data-testid="perspectiva-retenida">No publicamos perspectiva para {s.name}: {withheld}</p>}
      {keys.length > 0 && (
        <div data-testid="perspectiva-estacion">
          <p>
            Perspectiva experimental de {s.name} (muy incierta){scenario === 'pesimista' ? ', caso pesimista razonable (se superaría solo 1 de cada 10 veces)' : ''}:{' '}
            {keys.map((k) => (scenario === 'pesimista' ? `${dayMonth(k.date)}: ${meters(k.p90)} m` : `${dayMonth(k.date)}: ${meters(k.p50)} m (entre ${meters(k.p10)} y ${meters(k.p90)})`)).join(' · ')}.
          </p>
          {keys.map((k) => {
            const low = lowConfidenceOn(usable, k.date);
            return low ? <p key={k.date} className="msg msg-warn" role="note" data-testid="menos-confiable">{dayMonth(k.date)}: {low}</p> : null;
          })}
          {scenario === 'ritmo' && <p className="muted">El escenario «al ritmo de la última semana» solo se calcula para Asunción: no cambia estas cifras.</p>}
          <p className="muted">{OUTLOOK_NOTICE} Es el nivel del río en esa estación, no la altura del agua en tu lugar.</p>
        </div>
      )}
      <p className="help">Más abajo está la lluvia pronosticada y observada cerca de tu lugar: en zonas sin mapa del río, la lluvia es lo más útil que podemos decirte.</p>
    </section>
  );
}
