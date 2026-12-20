'use client';
import { useEffect, useState } from 'react';
import type { ScenarioManifest } from '@/lib/contracts';
import type { Estimate } from '@/lib/scenarios/estimate';
import { CLASS_LABEL, SCENARIO_NOTICE, classifyConnect, connectMargin, waterBand, UNOFFICIAL_NOTICE } from '@/lib/scenarios/model';
import { connectLevelAt } from '@/lib/scenarios/rasterLoad';

type ConnResult = { status: 'loading' } | { status: 'outside' } | { status: 'nodata' } | { status: 'error'; message: string } | { status: 'ok'; level: number };

const f1 = (n: number) => n.toFixed(1).replace('.', ',');
const f2 = (n: number) => n.toFixed(2).replace('.', ',');
const fs1 = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(1).replace('.', ',')}`;

/** Resultado de conexión al río para un punto: modo escala (con banda) o cota hipotética (`hypothetical`). */
export function PointScenario({
  point,
  manifest,
  estimate,
  hypothetical,
}: {
  point: { lat: number; lon: number };
  manifest: ScenarioManifest;
  estimate: Estimate | null;
  hypothetical?: number | null;
}) {
  const key = `${point.lat},${point.lon}`;
  const [res, setRes] = useState<{ key: string; conn: ConnResult } | null>(null);
  const conn: ConnResult = res && res.key === key ? res.conn : { status: 'loading' };
  useEffect(() => {
    let alive = true;
    const setConn = (c: ConnResult) => setRes({ key, conn: c });
    connectLevelAt(manifest, point.lat, point.lon)
      .then((v) => {
        if (!alive) return;
        const [w, s, e, n] = manifest.bbox;
        const inside = point.lon >= w && point.lon <= e && point.lat >= s && point.lat <= n;
        setConn(!inside ? { status: 'outside' } : v === null ? { status: 'nodata' } : { status: 'ok', level: v });
      })
      .catch((e: unknown) => alive && setConn({ status: 'error', message: e instanceof Error ? e.message : 'error' }));
    return () => {
      alive = false;
    };
  }, [point.lat, point.lon, manifest, key]);

  if (conn.status === 'loading') return <p role="status">Calculando conexión al río…</p>;
  if (conn.status === 'outside') return <p>Fuera del área con escenarios publicados (Gran Asunción–Limpio).</p>;
  if (conn.status === 'nodata') return <p>Sin dato de relieve en esa celda.</p>;
  if (conn.status === 'error') return <p role="alert">No se pudo leer el escenario: {conn.message}</p>;
  const c = conn.level;
  return (
    <div className="point-scenario">
      {hypothetical !== undefined && hypothetical !== null && (
        <p>
          Cota hipotética de agua a la que este punto quedaría conectado al río según el relieve: <strong>{f1(c)} m s.n.m.</strong> (screening).{' '}
          {c <= hypothetical ? `Con la cota elegida (${f1(hypothetical)} m) quedaría conectado.` : `Con la cota elegida (${f1(hypothetical)} m) no queda conectado.`}
        </p>
      )}
      {(hypothetical === undefined || hypothetical === null) && estimate?.ok && (
        <ScaleResult c={c} manifest={manifest} estimate={estimate} lat={point.lat} />
      )}
      {(hypothetical === undefined || hypothetical === null) && estimate && !estimate.ok && <p>No se puede estimar el margen: {estimate.reason}</p>}
      <p className="help">{SCENARIO_NOTICE}</p>
      <p className="unofficial">{UNOFFICIAL_NOTICE}</p>
    </div>
  );
}

function ScaleResult({ c, manifest, estimate, lat }: { c: number; manifest: ScenarioManifest; estimate: Extract<Estimate, { ok: true }>; lat: number }) {
  const band = waterBand(manifest.gauge, estimate.level, lat);
  const m = connectMargin(c, band);
  const cls = classifyConnect(c, band);
  const { low, central, high } = estimate.level;
  const levelTxt = low === high ? `${f2(central)} m` : `${f2(central)} m (${f2(low)}–${f2(high)} m)`;
  return (
    <>
      <p>
        Con el río a <strong>{levelTxt}</strong> en Asunción, el agua llegaría a ~<strong>{f1(band.central)} m s.n.m.</strong> (rango {f1(band.low)}–{f1(band.high)}).
        Este punto queda conectado al río por el relieve recién a <strong>{f1(c)} m s.n.m.</strong> → margen ≈ <strong>{fs1(m.central)} m</strong> (rango {fs1(m.min)} a {fs1(m.max)}).
      </p>
      <p className={`class class-${cls}`}>
        Clasificación: <strong>{CLASS_LABEL[cls]}</strong>
        {cls === 'connected' && ' — el relieve lo conecta con el río aun en el caso bajo de la banda.'}
        {cls === 'possible' && ' — el resultado depende de la incertidumbre del datum, del DEM y de la pendiente del río.'}
        {cls === 'none' && ' — el relieve no lo conecta con el río ni en el caso alto de la banda.'}
      </p>
      <p className="help">
        Un margen negativo grande no es «riesgo alto» y uno positivo grande no es «seguro»: el DSM no ve diques, desagües ni la altura real del piso.
        Ante dudas, consultá a la DMH, la SEN y tu municipalidad.
      </p>
    </>
  );
}

