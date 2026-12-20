'use client';
import { useEffect, useRef } from 'react';
import type { Series } from '@/lib/contracts';
import { buildChartModel, formatDate } from '@/lib/series';

const INITIAL_ZOOM_DAYS = 90;
const LONG_SERIES_POINTS = 400;

export default function SeriesChart({ series, stationName }: { series: Series; stationName: string }) {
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
        components.GridComponent,
        components.TooltipComponent,
        components.DataZoomComponent,
        components.MarkAreaComponent,
        renderers.CanvasRenderer,
      ]);
      const model = buildChartModel(series);
      const chart = core.init(el);
      // Rango inicial: últimos 90 días (la serie completa tiene ~2.000 puntos); el usuario puede ampliar.
      const zoom = { startValue: Math.max(0, model.dates.length - INITIAL_ZOOM_DAYS), endValue: Math.max(0, model.dates.length - 1) };
      chart.setOption({
        animation: false,
        grid: { left: 56, right: 24, top: 24, bottom: 70 },
        tooltip: {
          trigger: 'axis',
          valueFormatter: (v: unknown) => (typeof v === 'number' ? `${v.toFixed(2)} m` : 'sin dato'),
        },
        xAxis: { type: 'category', data: model.dates, axisLabel: { formatter: (v: string) => formatDate(v) } },
        yAxis: { type: 'value', name: 'm', scale: true },
        dataZoom: [{ type: 'inside', ...zoom }, { type: 'slider', ...zoom }],
        series: [
          {
            name: stationName,
            type: 'line',
            data: model.values,
            connectNulls: false,
            showSymbol: model.dates.length <= LONG_SERIES_POINTS,
            symbolSize: 6,
            lineStyle: { width: 2, color: '#0a5a85' },
            itemStyle: { color: '#0a5a85' },
            markArea: {
              silent: true,
              itemStyle: { color: 'rgba(138,75,0,0.15)' },
              data: model.gapRanges.map((g) => [{ xAxis: g.from }, { xAxis: g.to }]),
            },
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
  }, [series, stationName]);

  return <div ref={ref} className="chart" role="img" aria-label={`Gráfico de nivel de ${stationName}. La tabla de datos está debajo.`} />;
}
