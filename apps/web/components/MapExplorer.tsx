'use client';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DemManifest, HydroManifest, Station } from '@/lib/contracts';
import { clientData } from '@/lib/data/client';
import type { LatLon } from '@/lib/location/parse';
import { appendLocation, parseLocationQuery } from '@/lib/location/url';
import { LocationPicker } from './LocationPicker';
import { PointPanel } from './PointPanel';

const MapView = dynamic(() => import('./MapView'), {
  ssr: false,
  loading: () => <div className="map" role="status">Cargando mapa…</div>,
});

type Problem = string | null;

export function MapExplorer() {
  const [stations, setStations] = useState<Station[]>([]);
  const [manifest, setManifest] = useState<DemManifest | null>(null);
  const [hydro, setHydro] = useState<{ pilot: HydroManifest | null; country: HydroManifest | null }>({ pilot: null, country: null });
  const [drainage, setDrainage] = useState<HydroManifest | null>(null);
  const [problem, setProblem] = useState<Problem>(null);
  const [point, setPoint] = useState<LatLon | null>(null);
  const [flyTo, setFlyTo] = useState<{ lat: number; lon: number; n: number } | null>(null);
  const center = useRef<LatLon>({ lat: -23.4, lon: -58.4 });

  useEffect(() => {
    let alive = true;
    void (async () => {
      const [st, dem, hp, hc, hd] = await Promise.all([
        clientData.stations(),
        clientData.demManifest(),
        clientData.hydroManifest('osm-pilot'),
        clientData.hydroManifest('osm-py-rivers'),
        clientData.hydroManifest('osm-pilot-drainage'),
      ]);
      if (!alive) return;
      // Enlace compartido o desde «¿Me llega el agua?»: ?lat=…&lon=… deja el punto consultado.
      const q = parseLocationQuery(window.location.search);
      if (q) {
        setPoint(q);
        setFlyTo({ ...q, n: Date.now() });
      }
      if (st.status === 'ok') setStations(st.data.stations);
      if (dem.status === 'ok') setManifest(dem.data);
      setDrainage(hd.status === 'ok' ? hd.data : null);
      setHydro({ pilot: hp.status === 'ok' ? hp.data : null, country: hc.status === 'ok' ? hc.data : null });
      const issues = [st, dem, hp, hc].flatMap((r) => (r.status === 'invalid' ? [r.message] : []));
      if (issues.length) setProblem(issues.join(' '));
    })().catch(() => alive && setProblem('No se pudieron cargar los datos publicados.'));
    return () => {
      alive = false;
    };
  }, []);

  const select = useCallback((p: LatLon, fly: boolean) => {
    setPoint(p);
    if (fly) setFlyTo({ ...p, n: Date.now() });
    const q = new URLSearchParams(window.location.search);
    appendLocation(q, p);
    window.history.replaceState(null, '', `${window.location.pathname}?${q.toString()}`);
  }, []);

  return (
    <div className="explorer">
      <div>
        <LocationPicker getReference={() => center.current} onSelect={(p) => select(p, true)} point={point} />
        {problem && <div className="msg msg-error" role="alert">{problem}</div>}
        <PointPanel point={point} stations={stations} manifest={manifest} hydro={hydro} />
      </div>
      <div className="map-wrap">
        <MapView
          stations={stations}
          manifest={manifest}
          hydro={hydro}
          drainage={drainage}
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
