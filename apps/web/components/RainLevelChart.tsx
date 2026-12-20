'use client';
import { useEffect, useRef } from 'react';
import type { AlignedDay } from '@/lib/rain';
import { formatDate } from '@/lib/series';

const INITIAL_ZOOM_DAYS = 180;

export default function RainLevelChart({ days, stationName }: { days: AlignedDay[]; stationName: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let disposed = false;
    let dispose: (() => void) | undefined;
    void (async () => {
      const [core, charts, components, renderers] = await Promise.all([
        import('echarts/core'),
        import('echarts/charts'),
        import('echarts/components'),
        import('echarts/renderers'),
      ]);
      if (disposed) return;
      core.use([
        charts.LineChart,
        charts.BarChart,
        components.GridComponent,
        components.TooltipComponent,
        components.DataZoomComponent,
        components.LegendComponent,
        renderers.CanvasRenderer,
      ]);
      const chart = core.init(el);
      const end = Math.max(0, days.length - 1);
      const zoom = { startValue: Math.max(0, days.length - INITIAL_ZOOM_DAYS), endValue: end };
      chart.setOption({
        animation: false,
        grid: { left: 56, right: 56, top: 40, bottom: 70 },
        legend: { top: 0 },
        tooltip: { trigger: 'axis' },
        xAxis: { type: 'category', data: days.map((d) => d.date), axisLabel: { formatter: (v: string) => formatDate(v) } },
        yAxis: [
          { type: 'value', name: 'nivel (m)', scale: true },
          { type: 'value', name: 'lluvia (mm/día)', inverse: true, splitLine: { show: false } },
        ],
        dataZoom: [{ type: 'inside', ...zoom }, { type: 'slider', ...zoom }],
        series: [
          {
            name: `Nivel ${stationName} (m)`,
            type: 'line',
            yAxisIndex: 0,
            data: days.map((d) => d.levelM),
            connectNulls: false,
            showSymbol: false,
            lineStyle: { width: 2, color: '#0a5a85' },
            itemStyle: { color: '#0a5a85' },
          },
          {
            name: 'Lluvia areal CHIRPS (mm/día)',
            type: 'bar',
            yAxisIndex: 1,
            data: days.map((d) => d.rainMm),
            itemStyle: { color: '#5b8f3e' },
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
  }, [days, stationName]);

  return (
    <div
      ref={ref}
      className="chart"
      role="img"
      aria-label={`Nivel del río en ${stationName} y lluvia areal diaria CHIRPS, alineados por fecha. La tabla de datos está debajo.`}
    />
  );
}
