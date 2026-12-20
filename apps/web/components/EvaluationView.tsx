'use client';
import { useState } from 'react';
import type { Evaluation } from '@/lib/contracts';
import {
  SKIP_REASON_LABEL,
  SUBSET_LABEL,
  bestByHorizon,
  find,
  formatNum,
  formatPct,
  horizons,
  modelIds,
  modelLabel,
  select,
} from '@/lib/evaluation';
import { EvaluationChartLoader } from './EvaluationChartLoader';

export interface StationEvaluation {
  id: string;
  name: string;
  evaluation: Evaluation;
}

function MaeTable({ ev }: { ev: Evaluation }) {
  const hs = horizons(ev);
  const all = select(ev, 'test', 'all');
  const best = bestByHorizon(all, hs);
  return (
    <div className="table-wide">
      <table>
        <caption>Error absoluto medio (MAE, en metros) en 2025, por modelo y horizonte. En negrita, el mejor modelo de cada horizonte.</caption>
        <thead>
          <tr>
            <th scope="col">Modelo</th>
            {hs.map((h) => (
              <th scope="col" key={h}>{h} d</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {modelIds(ev).map((id) => (
            <tr key={id}>
              <th scope="row">{modelLabel(id)}</th>
              {hs.map((h) => {
                const m = find(all, id, h);
                const isBest = best.get(h)?.model === id;
                return <td key={h}>{m ? (isBest ? <strong>{formatNum(m.mae)}</strong> : formatNum(m.mae)) : 'n/d'}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MaseTable({ ev }: { ev: Evaluation }) {
  const hs = horizons(ev);
  const all = select(ev, 'test', 'all');
  return (
    <div className="table-wide">
      <table>
        <caption>MASE frente a la persistencia en 2025 (menor que 1: mejor que repetir el último valor).</caption>
        <thead>
          <tr>
            <th scope="col">Modelo</th>
            {hs.map((h) => (
              <th scope="col" key={h}>{h} d</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {modelIds(ev).map((id) => (
            <tr key={id}>
              <th scope="row">{modelLabel(id)}</th>
              {hs.map((h) => (
                <td key={h}>{formatNum(find(all, id, h)?.mase ?? null, 2)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FloodTable({ ev }: { ev: Evaluation }) {
  const hs = horizons(ev);
  const crecida = select(ev, 'test', 'crecida');
  const normal = select(ev, 'test', 'normal');
  const best = bestByHorizon(select(ev, 'test', 'all'), hs);
  return (
    <div className="table-wide">
      <table>
        <caption>Mejor modelo de cada horizonte en 2025: error (MAE, m) en crecida y en situación normal.</caption>
        <thead>
          <tr>
            <th scope="col">Horizonte</th>
            <th scope="col">Mejor modelo</th>
            <th scope="col">MAE crecida</th>
            <th scope="col">Casos crecida</th>
            <th scope="col">MAE normal</th>
            <th scope="col">Casos normal</th>
          </tr>
        </thead>
        <tbody>
          {hs.map((h) => {
            const b = best.get(h);
            const c = b ? find(crecida, b.model, h) : undefined;
            const n = b ? find(normal, b.model, h) : undefined;
            return (
              <tr key={h}>
                <th scope="row">{h} d</th>
                <td>{b ? modelLabel(b.model) : 'n/d'}</td>
                <td>{formatNum(c?.mae ?? null)}</td>
                <td>{c?.n ?? 0}</td>
                <td>{formatNum(n?.mae ?? null)}</td>
                <td>{n?.n ?? 0}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CoverageTable({ ev }: { ev: Evaluation }) {
  const hs = horizons(ev);
  const all = select(ev, 'test', 'all');
  return (
    <div className="table-wide">
      <table>
        <caption>
          Cobertura medida en 2025 del intervalo entre los percentiles 10 y 90 de los errores pasados (nominal:{' '}
          {formatPct(ev.protocol.interval.nominal_coverage)}).
        </caption>
        <thead>
          <tr>
            <th scope="col">Modelo</th>
            {hs.map((h) => (
              <th scope="col" key={h}>{h} d</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {modelIds(ev).map((id) => (
            <tr key={id}>
              <th scope="row">{modelLabel(id)}</th>
              {hs.map((h) => (
                <td key={h}>{formatPct(find(all, id, h)?.coverage_p10_p90 ?? null)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DetailedTable({ ev }: { ev: Evaluation }) {
  const rows = select(ev, 'test', 'all');
  return (
    <div className="table-scroll">
      <table>
        <caption>Métricas completas de 2025 (todos los casos)</caption>
        <thead>
          <tr>
            <th scope="col">Modelo</th>
            <th scope="col">Horizonte (d)</th>
            <th scope="col">MAE (m)</th>
            <th scope="col">RMSE (m)</th>
            <th scope="col">Sesgo (m)</th>
            <th scope="col">MASE</th>
            <th scope="col">Cobertura</th>
            <th scope="col">n</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={`${m.model}-${m.horizon}`}>
              <th scope="row">{modelLabel(m.model)}</th>
              <td>{m.horizon}</td>
              <td>{formatNum(m.mae)}</td>
              <td>{formatNum(m.rmse)}</td>
              <td>{formatNum(m.bias)}</td>
              <td>{formatNum(m.mase, 2)}</td>
              <td>{formatPct(m.coverage_p10_p90)}</td>
              <td>{m.n}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function EvaluationView({ items }: { items: StationEvaluation[] }) {
  const [id, setId] = useState(items[0]?.id ?? '');
  const current = items.find((i) => i.id === id) ?? items[0];
  if (!current) return null;
  const ev = current.evaluation;
  const skippedTest = ev.skipped_origins.filter((s) => s.period === 'test');
  return (
    <>
      {items.length > 1 && (
        <p>
          <label>
            Estación:{' '}
            <select value={current.id} onChange={(e) => setId(e.target.value)}>
              {items.map((i) => (
                <option key={i.id} value={i.id}>{i.name}</option>
              ))}
            </select>
          </label>
        </p>
      )}
      <h3>{current.name}: resultado en 2025</h3>
      <p><strong>{ev.conclusion_text}</strong></p>
      <p style={{ color: "var(--muted)" }}>Texto generado automáticamente por reglas fijas desde los números de abajo; no está redactado a mano.</p>

      <h3>Error por horizonte</h3>
      <EvaluationChartLoader evaluation={ev} />
      <MaeTable ev={ev} />
      <MaseTable ev={ev} />

      <h3>Crecida frente a situación normal</h3>
      <p>
        «Crecida» son los días en que el río estaba en el 10 % más alto de lo visto hasta entonces en la estación. Hay pocos
        casos: no saques conclusiones fuertes de esa columna.
      </p>
      <FloodTable ev={ev} />

      <h3>Qué tan confiable es el rango</h3>
      <CoverageTable ev={ev} />

      <h3>Qué se descartó por huecos en los datos</h3>
      <ul>
        {skippedTest.map((s) => (
          <li key={s.reason}>
            {s.count} {SKIP_REASON_LABEL[s.reason]} (2025).
          </li>
        ))}
      </ul>

      <details>
        <summary>Detalle técnico del protocolo y métricas completas</summary>
        <ul>
          <li>{ev.protocol.origin_scheme}</li>
          <li>Backtest de desarrollo: {ev.protocol.backtest_period.start} a {ev.protocol.backtest_period.end}. Test final: {ev.test_period.start} a {ev.test_period.end}, reportado aparte y sin usarse para elegir nada.</li>
          <li>Mínimo de train: {ev.protocol.min_train_days} días; validación interna: últimos {ev.protocol.validation_days} días del train de cada fold.</li>
          <li>Intervalos: {ev.protocol.interval.residual_source}.</li>
          <li>Crecida: percentil {ev.protocol.flood_threshold.quantile * 100} de las {ev.protocol.flood_threshold.computed_on}, aplicado al {ev.protocol.flood_threshold.applied_to}.</li>
          <li>{ev.protocol.skill_reference}. Sesgo: {ev.protocol.bias_sign}.</li>
          <li>Semilla {ev.protocol.seed}; {Object.entries(ev.protocol.libraries).map(([k, v]) => `${k} ${v}`).join(', ')}.</li>
          <li>Datos: sha256 {ev.data_sha256}; código {ev.code_version}; generado {ev.generated_at}.</li>
          {ev.protocol.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
        <DetailedTable ev={ev} />
        <p>Casos mostrados por subconjunto: {Object.values(SUBSET_LABEL).join(', ')} (ver tablas anteriores y el JSON publicado).</p>
      </details>
    </>
  );
}
