'use client';
import { useEffect, useMemo, useState } from 'react';
import type { DemManifest, Station } from '@/lib/contracts';
import { findDemFile, sampleDem, type DemSample, type RasterReader } from '@/lib/geo/dem';
import { openDemReader } from '@/lib/geo/demReader';
import { formatDistance } from '@/lib/geo/haversine';
import type { LatLon } from '@/lib/location/parse';
import { formatDate, formatMeters } from '@/lib/series';
import { RainForecast } from './RainForecast';
import { nearestLocated } from '@/lib/stations';

type DemState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'nomanifest' }
  | { status: 'error'; message: string }
  | { status: 'done'; sample: DemSample };

const readers = new Map<string, Promise<RasterReader>>();

export function PointPanel({ point, stations, manifest }: { point: LatLon | null; stations: Station[]; manifest: DemManifest | null }) {
  const [dem, setDem] = useState<DemState>({ status: 'idle' });

  useEffect(() => {
    if (!point) return;
    let alive = true;
    void (async () => {
      if (!manifest) return alive && setDem({ status: 'nomanifest' });
      const file = findDemFile(manifest.files, point.lat, point.lon);
      if (!file) return alive && setDem({ status: 'done', sample: { status: 'outside' } });
      setDem({ status: 'loading' });
      let p = readers.get(file.path);
      if (!p) {
        p = openDemReader(file, manifest.nodata);
        readers.set(file.path, p);
        p.catch(() => readers.delete(file.path));
      }
      const sample = await sampleDem(await p, point.lat, point.lon);
      if (alive) setDem({ status: 'done', sample });
    })().catch((e: unknown) => alive && setDem({ status: 'error', message: e instanceof Error ? e.message : 'error desconocido' }));
    return () => {
      alive = false;
    };
  }, [point, manifest]);

  const near = useMemo(() => (point ? nearestLocated(stations, point.lat, point.lon) : null), [point, stations]);

  if (!point) {
    return <div className="empty point-panel">Elegí un punto en el mapa o escribí una ubicación para ver su ficha.</div>;
  }

  return (
    <section className="card point-panel" aria-labelledby="ficha-title">
      <h2 id="ficha-title" style={{ marginTop: 0 }}>Ficha del punto</h2>
      <dl className="facts">
        <dt>Coordenadas</dt>
        <dd>{point.lat.toFixed(5)}, {point.lon.toFixed(5)} (WGS84 / EPSG:4326)</dd>
        <dt>Elevación DSM</dt>
        <dd>
          {dem.status === 'loading' && 'Calculando…'}
          {dem.status === 'nomanifest' && 'Sin DEM publicado todavía.'}
          {dem.status === 'error' && `No se pudo leer el DEM: ${dem.message}`}
          {dem.status === 'done' && dem.sample.status === 'outside' && 'Fuera del área con DEM publicado'}
          {dem.status === 'done' && dem.sample.status === 'nodata' && 'Sin dato en esa celda del DEM'}
          {dem.status === 'done' && dem.sample.status === 'ok' && `${dem.sample.elevationM} m (estimación)`}
        </dd>
        <dt>Pendiente aprox.</dt>
        <dd>
          {dem.status === 'done' && dem.sample.status === 'ok'
            ? dem.sample.slopeDeg !== null
              ? `${dem.sample.slopeDeg}° (ventana 3×3, Horn)`
              : dem.sample.slopeNote
            : '—'}
        </dd>
      </dl>
      <p className="msg msg-warn">
        Es la elevación de la superficie del modelo (DSM, ~30 m por celda). <strong>No es la altura de la vivienda ni la cota
        del piso.</strong>
      </p>
      {manifest && (
        <>
          <dl className="facts">
            <dt>Dataset</dt><dd>{manifest.dataset} ({manifest.product_type})</dd>
            <dt>Resolución</dt><dd>{manifest.resolution_arcsec}″ (~{manifest.approx_resolution_m} m)</dd>
            <dt>Datum vertical</dt><dd>{manifest.vertical_datum}</dd>
            <dt>Atribución</dt><dd>{manifest.attribution}</dd>
          </dl>
          {manifest.warnings.length > 0 && (
            <>
              <h3>Advertencias del dataset</h3>
              <ul className="warn-list">{manifest.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </>
          )}
        </>
      )}
      <RainForecast point={point} />
      <h3>Estación más cercana</h3>
      {near ? (
        <p>
          <strong>{near.station.name}</strong> a {formatDistance(near.meters)} en línea recta
          {near.station.location?.precision === 'approximate' ? ' (ubicación de la estación aproximada)' : ''}.
          {near.station.latest && ` Última lectura: ${formatMeters(near.station.latest.value)} (${formatDate(near.station.latest.date)}).`}{' '}
          <span className="muted">Cercanía no implica relación hidráulica con este punto. Las estaciones sin ubicación publicada por la fuente no se consideran.</span>
        </p>
      ) : (
        <p>Sin estaciones con ubicación publicada.</p>
      )}
    </section>
  );
}
