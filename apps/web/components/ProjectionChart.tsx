'use client';
import { useEffect, useRef } from 'react';
import type { Estimate } from '@/lib/scenarios/estimate';
import type { TrendError } from '@/lib/contracts';
import { addDays, diffDays, projectionPath, type Obs } from '@/lib/scenarios/trend';
import type { ScenarioState } from '@/lib/scenarios/url';

const RECENT_DAYS = 21;

/** Serie reciente observada (línea continua) + proyección (línea punteada) con su banda (área naranja rayada de otro color). */
export default function ProjectionChart({ obs, state, estimate, trend, today }: { obs: Obs[]; state: ScenarioState; estimate: Estimate; trend: TrendError | null; today: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    const last = obs[obs.length - 1];
    if (!el || !last) return;
    let disposed = false;
    let dispose: (() => void) | undefined;
    void (async () => {
      const [core, charts, comps, renderers] = await Promise.all([import('echarts/core'), import('echarts/charts'), import('echarts/components'), import('echarts/renderers')]);
      if (disposed) return;
      core.use([charts.LineChart, comps.GridComponent, comps.TooltipComponent, comps.LegendComponent, renderers.CanvasRenderer]);
      const target = state.date ?? today;
      const end = state.source === 'dmh' || state.source === 'tendencia' ? target : addDays(last.date, 0);
      const horizon = Math.max(0, Math.min(14, diffDays(last.date, end)));
      const dates: string[] = [];
      for (let i = -(RECENT_DAYS - 1); i <= horizon; i++) dates.push(addDays(last.date, i));
      const byDate = new Map(obs.map((o) => [o.date, o.value]));
      const observed = dates.map((d) => byDate.get(d) ?? null);
      const n = dates.length;
      const central: (number | null)[] = Array(n).fill(null);
      const low: (number | null)[] = Array(n).fill(null);
      const span: (number | null)[] = Array(n).fill(null);
      const idxLast = RECENT_DAYS - 1;
      let dmh: { i: number; c: number; lo: number; hi: number } | null = null;
      if (state.source === 'tendencia' && trend) {
        const path = projectionPath(obs, state.windowDays, end, trend);
        central[idxLast] = last.value;
        low[idxLast] = last.value;
        span[idxLast] = 0;
        path.forEach((p, k) => {
          central[idxLast + 1 + k] = p.central;
          low[idxLast + 1 + k] = p.low;
          span[idxLast + 1 + k] = p.high - p.low;
        });
      } else if (state.source === 'dmh' && estimate.ok) {
        const i = dates.indexOf(target);
        if (i >= 0) dmh = { i, c: estimate.level.central, lo: estimate.level.low, hi: estimate.level.high };
      }
      const chart = core.init(el);
      chart.setOption({
        animation: false,
        grid: { left: 48, right: 16, top: 36, bottom: 56 },
        legend: { bottom: 0, data: ['Observado', 'Proyección (no oficial)', 'Banda de incertidumbre', 'DMH (rango)'] },
        tooltip: { trigger: 'axis', valueFormatter: (v: unknown) => (typeof v === 'number' ? `${v.toFixed(2)} m` : '—') },
        xAxis: { type: 'category', data: dates, axisLabel: { formatter: (v: string) => v.slice(5) } },
        yAxis: { type: 'value', name: 'm (escala)', scale: true },
        series: [
          { name: 'Observado', type: 'line', data: observed, connectNulls: false, symbolSize: 5, lineStyle: { width: 2.5, color: '#0a5a85' }, itemStyle: { color: '#0a5a85' } },
          { name: 'bajo', type: 'line', data: low, stack: 'band', symbol: 'none', lineStyle: { opacity: 0 }, tooltip: { show: false }, silent: true },
          { name: 'Banda de incertidumbre', type: 'line', data: span, stack: 'band', symbol: 'none', lineStyle: { opacity: 0 }, areaStyle: { color: '#d97706', opacity: 0.28 }, tooltip: { show: false } },
          { name: 'Proyección (no oficial)', type: 'line', data: central, symbolSize: 5, lineStyle: { width: 2.5, type: 'dashed', color: '#c2410c' }, itemStyle: { color: '#c2410c' } },
          {
            name: 'DMH (rango)',
            type: 'line',
            data: dates.map((_, i) => (dmh && i === dmh.i ? dmh.c : null)),
            symbol: 'diamond',
            symbolSize: 11,
            itemStyle: { color: '#7a2e8e' },
            lineStyle: { opacity: 0 },
            markLine: dmh ? { silent: true, symbol: 'none', lineStyle: { color: '#7a2e8e', type: 'dotted' }, data: [[{ coord: [dmh.i, dmh.lo] }, { coord: [dmh.i, dmh.hi] }]] } : undefined,
          },
        ],
      });
      const onResize = () => chart.resize();
      window.addEventListener('resize', onResize);
      dispose = () => {
        window.removeEventListener('resize', onResize);
        chart.dispose();
      };
    })();
    return () => {
      disposed = true;
      dispose?.();
    };
  }, [obs, state, estimate, trend, today]);
  return <div ref={ref} className="chart-proj" role="img" aria-label="Gráfico de la serie reciente del nivel en Asunción, con la proyección estimativa y su banda de incertidumbre en otro estilo" />;
}
