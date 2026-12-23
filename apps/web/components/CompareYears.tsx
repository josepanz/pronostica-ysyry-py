'use client';
import { Disclosure } from './Disclosure';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReconstructedSeries } from '@/lib/contracts';
import { clientData } from '@/lib/data/client';
import { availableYears, buildYearSeries, dayLabels, MAX_COMPARE_YEARS, peaksOf, QUALITY_WORD, toggleYear } from '@/lib/compare';
import { formatDate } from '@/lib/series';

const COLORS = ['#0a5a85', '#b3390a', '#17663a', '#7a2e8e', '#8a4b00'];
const m2 = (n: number) => n.toFixed(2).replace('.', ',');

type State = { status: 'idle' } | { status: 'loading' } | { status: 'error'; message: string } | { status: 'ok'; data: ReconstructedSeries };

function YearChart({ rows, years }: { rows: ReconstructedSeries['observations']; years: number[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let disposed = false;
    let dispose: (() => void) | undefined;
    void (async () => {
      const [core, charts, components, renderers] = await Promise.all([
        import('echarts/core'), import('echarts/charts'), import('echarts/components'), import('echarts/renderers'),
      ]);
      if (disposed) return;
      core.use([charts.LineChart, components.GridComponent, components.TooltipComponent, components.LegendComponent, renderers.CanvasRenderer]);
      const labels = dayLabels();
      const ys = buildYearSeries(rows, years);
      const series = ys.flatMap((s, i) => {
        const color = COLORS[i % COLORS.length];
        return [
          { name: `${s.year} (observado DMH)`, type: 'line' as const, data: s.observed, showSymbol: false, connectNulls: false, lineStyle: { width: 2.6, color }, itemStyle: { color } },
          { name: `${s.year} (reconstruido)`, type: 'line' as const, data: s.reconstructed, showSymbol: false, connectNulls: false, lineStyle: { width: 1.8, color, type: 'dashed' as const }, itemStyle: { color } },
        ];
      });
      const chart = core.init(el);
      chart.setOption({
        animation: false,
        grid: { left: 48, right: 16, top: 56, bottom: 36 },
        legend: { top: 0, type: 'scroll', textStyle: { color: '#44596b' } },
        tooltip: { trigger: 'axis', valueFormatter: (v: unknown) => (typeof v === 'number' ? `${v.toFixed(2)} m` : '—') },
        xAxis: { type: 'category', data: labels, axisLabel: { interval: 29 } },
        yAxis: { type: 'value', name: 'm', scale: true },
        series,
      });
      const onResize = () => chart.resize();
      window.addEventListener('resize', onResize);
      dispose = () => { window.removeEventListener('resize', onResize); chart.dispose(); };
    })();
    return () => { disposed = true; dispose?.(); };
  }, [rows, years]);
  return <div ref={ref} className="chart" role="img" aria-label={`Niveles diarios del río, un año sobre otro, para ${years.join(', ')}. La tabla de máximos está debajo.`} data-testid="grafico-comparar" />;
}

export default function CompareYears({ stationId, stationName }: { stationId: string; stationName: string }) {
  const [state, setState] = useState<State>({ status: 'idle' });
  const [selected, setSelected] = useState<number[]>([]);
  const [pick, setPick] = useState('');

  async function load() {
    setState({ status: 'loading' });
    try {
      const r = await clientData.reconstructed(stationId);
      if (r.status === 'ok') {
        setState({ status: 'ok', data: r.data });
        const current = Number(r.data.period.end.slice(0, 4));
        const have = new Set(availableYears(r.data.observations));
        setSelected([1983, 2015, current].filter((y) => have.has(y)));
      } else setState({ status: 'error', message: r.status === 'missing' ? 'No hay serie reconstruida publicada.' : r.message });
    } catch (e) {
      setState({ status: 'error', message: e instanceof Error ? e.message : 'No se pudo cargar.' });
    }
  }

  const rows = state.status === 'ok' ? state.data.observations : null;
  const years = useMemo(() => (rows ? availableYears(rows) : []), [rows]);
  const today = state.status === 'ok' ? state.data.period.end : '';
  const peaks = useMemo(() => (rows ? peaksOf(rows, selected, today) : []), [rows, selected, today]);

  function topYears() {
    if (!rows) return;
    const all = peaksOf(rows, years, today).filter((p) => !p.partial || p.year === Number(today.slice(0, 4)));
    setSelected(all.sort((a, b) => b.max - a.max).slice(0, MAX_COMPARE_YEARS).map((p) => p.year).sort((a, b) => a - b));
  }

  return (
    <section aria-labelledby="comparar-title" id="comparar-anios" data-testid="comparar-anios">
      <h2 id="comparar-title">Comparar años</h2>
      <p className="help">
        Elegí hasta {MAX_COMPARE_YEARS} años y mirá el nivel del río día por día, uno sobre otro. Continua: DMH. Punteada: <strong>reconstruida</strong> (no son lecturas de {stationName}).
      </p>
      {state.status === 'idle' && <p><button type="button" className="btn btn-secondary" onClick={() => void load()}>Cargar comparador (datos de 1910 a hoy)</button></p>}
      {state.status === 'loading' && <p role="status">Cargando la serie…</p>}
      {state.status === 'error' && <div className="msg msg-warn" role="alert">{state.message}</div>}
      {state.status === 'ok' && rows && (
        <>
          <div className="compare-controls">
            <label htmlFor="comparar-anio">Agregar un año{' '}
              <select id="comparar-anio" value={pick} onChange={(e) => { const y = Number(e.target.value); setPick(''); if (y) setSelected((s) => toggleYear(s, y)); }}>
                <option value="">Elegí…</option>
                {years.filter((y) => !selected.includes(y)).map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
            <button type="button" className="btn btn-secondary" onClick={topYears}>Las {MAX_COMPARE_YEARS} crecidas más altas</button>
            <button type="button" className="btn btn-secondary" onClick={() => setSelected([])}>Quitar todos</button>
          </div>
          <ul className="chips" aria-label="Años elegidos">
            {selected.map((y, i) => (
              <li key={y}>
                <button type="button" className="chip-btn" onClick={() => setSelected((s) => toggleYear(s, y))} aria-label={`Quitar ${y}`}>
                  <span className="chip-dot" style={{ background: COLORS[i % COLORS.length] }} aria-hidden="true" /> {y} <span aria-hidden="true">✕</span>
                </button>
              </li>
            ))}
            {selected.length === 0 && <li className="muted">Ningún año elegido.</li>}
          </ul>
          {selected.length > 0 && (
            <>
              <YearChart rows={rows} years={selected} />
              <Disclosure title="Ver la tabla de picos por año" memoryKey="comparar-tabla">
              <div className="table-wide" tabIndex={0} role="region" aria-label="Tabla desplazable: picos por año">
                <table>
                  <caption>Pico de cada año elegido (mayor lectura diaria)</caption>
                  <thead><tr><th scope="col">Año</th><th scope="col">Máximo (m)</th><th scope="col">Fecha</th><th scope="col">Origen del máximo</th><th scope="col">Mínimo (m)</th><th scope="col">Días con dato</th></tr></thead>
                  <tbody>
                    {peaks.map((p) => (
                      <tr key={p.year}>
                        <th scope="row">{p.year}{p.partial ? ' (incompleto)' : ''}</th>
                        <td>{m2(p.max)}</td><td>{formatDate(p.date)}</td><td>{QUALITY_WORD[p.quality]}</td><td>{m2(p.min)}</td><td>{p.days}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </Disclosure>
            </>
          )}
          <Disclosure title="Fuentes y límites de la comparación" memoryKey="comparar-limites">
            <p>Antes de 2021 la serie se calcula con el nivel de Puerto Pilcomayo más un ajuste (reconstruida).</p>
            <p className="muted">{state.data.limitations[0]} Máximo oficial de la DMH en Asunción: 9,01 m el 29-05-1983 (la reconstrucción de 1983 da menos).</p>
          </Disclosure>
        </>
      )}
    </section>
  );
}
