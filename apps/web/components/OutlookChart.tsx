'use client';
import { useEffect, useRef } from 'react';
import type { OutlookRow } from '@/lib/contracts';
import { formatDate } from '@/lib/series';

export interface OutlookChartProps {
  /** [fecha, nivel, calidad] */
  history: [string, number, string][];
  rows: OutlookRow[];
  projections: { date: string; level_m: number; label: string }[];
  stationName: string;
  /** Tramos «menos confiables»: se sombrean en el gráfico. */
  lowRanges?: { from: string; to: string }[];
}

/** Abanico: observado DMH (azul), reconstruido (gris punteado), mediana (naranja) y banda p10–p90 hasta el final de la perspectiva. */
export default function OutlookChart({ history, rows, projections, stationName, lowRanges }: OutlookChartProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let disposed = false;
    let dispose: (() => void) | undefined;
    void (async () => {
      const [core, charts, components, renderers] = await Promise.all([import('echarts/core'), import('echarts/charts'), import('echarts/components'), import('echarts/renderers')]);
      if (disposed) return;
      core.use([charts.LineChart, charts.ScatterChart, components.GridComponent, components.TooltipComponent, components.LegendComponent, components.MarkAreaComponent, renderers.CanvasRenderer]);
      const dates = [...history.map((h) => h[0]), ...rows.slice(1).map((r) => r[0])];
      const pos = new Map(dates.map((d, i) => [d, i]));
      const n = dates.length;
      const col = (f: (i: number) => number | null) => Array.from({ length: n }, (_, i) => f(i));
      const observed = new Array<number | null>(n).fill(null);
      const recon = new Array<number | null>(n).fill(null);
      for (const [d, v, q] of history) (q === 'd' ? observed : recon)[pos.get(d) as number] = v;
      // la reconstrucción se une visualmente a lo observado en el primer día DMH
      const lo = new Array<number | null>(n).fill(null);
      const wd = new Array<number | null>(n).fill(null);
      const mid = new Array<number | null>(n).fill(null);
      for (const [d, , p10, p50, p90] of rows) {
        const i = pos.get(d);
        if (i === undefined) {
          const j = history.length - 1;
          mid[j] = p50;
          lo[j] = p10;
          wd[j] = p90 - p10;
          continue;
        }
        mid[i] = p50;
        lo[i] = p10;
        wd[i] = p90 - p10;
      }
      const proj = new Array<number | null>(n).fill(null);
      for (const p of projections) {
        const i = pos.get(p.date);
        if (i !== undefined) proj[i] = p.level_m;
      }
      void col;
      const chart = core.init(el);
      chart.setOption({
        animation: false,
        grid: { left: 56, right: 24, top: 44, bottom: 50 },
        legend: { top: 0, data: ['Observado (DMH)', 'Reconstruido (proxy Pilcomayo)', 'Perspectiva (mediana)', 'Banda 10–90 % (experimental)', 'Proyección oficial DMH'] },
        tooltip: { trigger: 'axis', valueFormatter: (v: unknown) => (typeof v === 'number' ? `${v.toFixed(2)} m` : '—') },
        xAxis: { type: 'category', data: dates, axisLabel: { formatter: (v: string) => formatDate(v) } },
        yAxis: { type: 'value', name: 'm', scale: true },
        series: [
          { name: 'Reconstruido (proxy Pilcomayo)', type: 'line', data: recon, symbol: 'none', connectNulls: false, lineStyle: { width: 1.5, type: 'dotted', color: '#6b7280' }, itemStyle: { color: '#6b7280' } },
          { name: 'Observado (DMH)', type: 'line', data: observed, symbol: 'none', connectNulls: false, lineStyle: { width: 2, color: '#0a5a85' }, itemStyle: { color: '#0a5a85' } },
          { name: 'p10', type: 'line', data: lo, stack: 'band', symbol: 'none', lineStyle: { opacity: 0 }, tooltip: { show: false }, silent: true },
          { name: 'Banda 10–90 % (experimental)', type: 'line', data: wd, stack: 'band', symbol: 'none', lineStyle: { opacity: 0 }, areaStyle: { color: 'rgba(184,92,0,0.22)' }, tooltip: { show: false }, silent: true },
          { name: 'Perspectiva (mediana)', type: 'line', data: mid, connectNulls: true, symbol: 'none', lineStyle: { width: 2, type: 'dashed', color: '#b85c00' }, itemStyle: { color: '#b85c00' }, markArea: { silent: true, itemStyle: { color: 'rgba(107,114,128,0.18)' }, label: { show: true, position: 'insideTop', formatter: 'menos confiable', fontSize: 10 }, data: (lowRanges ?? []).map((r) => [{ xAxis: r.from }, { xAxis: r.to }]) } },
          { name: 'Proyección oficial DMH', type: 'scatter', data: proj, symbolSize: 11, symbol: 'diamond', itemStyle: { color: '#7c3aed' } },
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
  }, [history, rows, projections, lowRanges]);
  return <div ref={ref} className="chart" role="img" aria-label={`Gráfico de la perspectiva experimental del nivel del río en ${stationName}: observado, reconstruido, mediana y banda 10–90 %`} />;
}
