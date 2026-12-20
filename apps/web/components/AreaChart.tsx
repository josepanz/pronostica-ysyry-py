'use client';
import { useEffect, useRef } from 'react';
import type { ScenarioAggregates } from '@/lib/contracts';

type Chart = { setOption: (o: unknown) => void; resize: () => void; dispose: () => void };

/** Área conectada (km²) vs cota (m s.n.m.), con la posición actual (línea) o la banda seguro→posible (zona). */
export default function AreaChart({ agg, marker }: { agg: ScenarioAggregates; marker: { low: number; high: number } }) {
  const ref = useRef<HTMLDivElement>(null);
  const chart = useRef<Chart | null>(null);
  const markerRef = useRef(marker);
  useEffect(() => {
    markerRef.current = marker;
  }, [marker]);

  const option = (m: { low: number; high: number }) => ({
    animation: false,
    grid: { left: 56, right: 16, top: 16, bottom: 40 },
    tooltip: { trigger: 'axis', valueFormatter: (v: unknown) => (typeof v === 'number' ? `${v.toFixed(0)} km²` : '—') },
    xAxis: { type: 'value', name: 'cota del agua (m s.n.m.)', nameLocation: 'middle', nameGap: 26, min: agg.min_m, max: agg.min_m + agg.step_m * (agg.area_km2.length - 1), scale: true },
    yAxis: { type: 'value', name: 'km²', min: 0 },
    series: [
      {
        type: 'line',
        symbol: 'none',
        data: agg.area_km2.map((a, i) => [agg.min_m + i * agg.step_m, a]),
        lineStyle: { color: '#0a5a85', width: 2.5 },
        areaStyle: { color: '#0a5a85', opacity: 0.12 },
        markLine: { silent: true, symbol: 'none', lineStyle: { color: '#c2410c', width: 2 }, label: { show: false }, data: [{ xAxis: m.low }] },
        markArea: m.high > m.low ? { silent: true, itemStyle: { color: 'rgba(217,119,6,0.22)' }, data: [[{ xAxis: m.low }, { xAxis: m.high }]] } : undefined,
      },
    ],
  });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let disposed = false;
    const onResize = () => chart.current?.resize();
    void (async () => {
      const [core, charts, comps, renderers] = await Promise.all([import('echarts/core'), import('echarts/charts'), import('echarts/components'), import('echarts/renderers')]);
      if (disposed) return;
      core.use([charts.LineChart, comps.GridComponent, comps.TooltipComponent, comps.MarkLineComponent, comps.MarkAreaComponent, renderers.CanvasRenderer]);
      chart.current = core.init(el) as unknown as Chart;
      chart.current.setOption(option(markerRef.current));
      window.addEventListener('resize', onResize);
    })();
    return () => {
      disposed = true;
      window.removeEventListener('resize', onResize);
      chart.current?.dispose();
      chart.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agg]);

  useEffect(() => {
    chart.current?.setOption(option(marker));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marker.low, marker.high]);

  return <div ref={ref} className="chart-area" role="img" aria-label="Gráfico del área conectada al río según la cota del agua. La tabla alternativa está debajo." />;
}
