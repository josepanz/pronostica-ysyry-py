'use client';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DemManifest, Station } from '@/lib/contracts';
import { clientData } from '@/lib/data/client';
import type { LatLon } from '@/lib/location/parse';
import { LocationInput } from './LocationInput';
import { PointPanel } from './PointPanel';

const MapView = dynamic(() => import('./MapView'), {
  ssr: false,
  loading: () => <div className="map" role="status">Cargando mapa…</div>,
});

type Problem = string | null;

export function MapExplorer() {
  const [stations, setStations] = useState<Station[]>([]);
  const [manifest, setManifest] = useState<DemManifest | null>(null);
  const [problem, setProblem] = useState<Problem>(null);
  const [point, setPoint] = useState<LatLon | null>(null);
  const [flyTo, setFlyTo] = useState<{ lat: number; lon: number; n: number } | null>(null);
  const center = useRef<LatLon>({ lat: -23.4, lon: -58.4 });

  useEffect(() => {
    let alive = true;
    void (async () => {
      const [st, dem] = await Promise.all([clientData.stations(), clientData.demManifest()]);
      if (!alive) return;
      if (st.status === 'ok') setStations(st.data.stations);
      if (dem.status === 'ok') setManifest(dem.data);
      const issues = [st, dem].flatMap((r) => (r.status === 'invalid' ? [r.message] : []));
      if (issues.length) setProblem(issues.join(' '));
    })().catch(() => alive && setProblem('No se pudieron cargar los datos publicados.'));
    return () => {
      alive = false;
    };
  }, []);

  const select = useCallback((p: LatLon, fly: boolean) => {
    setPoint(p);
    if (fly) setFlyTo({ ...p, n: Date.now() });
  }, []);

  return (
    <div className="explorer">
      <div>
        <LocationInput getReference={() => center.current} onSelect={(p) => select(p, true)} />
        {problem && <div className="msg msg-error" role="alert">{problem}</div>}
        <PointPanel point={point} stations={stations} manifest={manifest} />
      </div>
      <div className="map-wrap">
        <MapView
          stations={stations}
          manifest={manifest}
          point={point}
          flyTo={flyTo}
          onCenterChange={(c) => (center.current = c)}
          onPick={(p) => select(p, false)}
        />
        <p className="help">
          Hacé clic en el mapa para consultar un punto. Con teclado, usá el campo de ubicación de la izquierda.
        </p>
      </div>
    </div>
  );
}
