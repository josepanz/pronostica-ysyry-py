'use client';
import { useEffect, useRef } from 'react';
import type { Forecast, Series } from '@/lib/contracts';
import { buildForecastChartModel } from '@/lib/forecast';
import { formatDate } from '@/lib/series';

const OBSERVED = '#0a5a85';
const FORECAST = '#b85c00';

/** Observado (línea azul continua) vs. pronóstico experimental (línea naranja punteada + banda p10–p90). */
export default function ForecastChart({ series, forecast, stationName }: { series: Series; forecast: Forecast; stationName: string }) {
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
      core.use([charts.LineChart, components.GridComponent, components.TooltipComponent, components.LegendComponent, renderers.CanvasRenderer]);
      const model = buildForecastChartModel(series, forecast);
      const chart = core.init(el);
      chart.setOption({
        animation: false,
        grid: { left: 56, right: 24, top: 40, bottom: 50 },
        legend: { top: 0, data: ['Observado', 'Pronóstico experimental (p50)', 'Banda p10–p90 (experimental)'] },
        tooltip: { trigger: 'axis', valueFormatter: (v: unknown) => (typeof v === 'number' ? `${v.toFixed(2)} m` : 'sin dato') },
        xAxis: { type: 'category', data: model.dates, axisLabel: { formatter: (v: string) => formatDate(v) } },
        yAxis: { type: 'value', name: 'm', scale: true },
        series: [
          { name: 'Observado', type: 'line', data: model.observed, connectNulls: false, symbolSize: 5, lineStyle: { width: 2, color: OBSERVED }, itemStyle: { color: OBSERVED } },
          // la banda se dibuja apilando p10 (transparente) + ancho (sombreado)
          { name: 'p10', type: 'line', data: model.bandLow, stack: 'band', symbol: 'none', lineStyle: { opacity: 0 }, tooltip: { show: false }, silent: true },
          { name: 'Banda p10–p90 (experimental)', type: 'line', data: model.bandWidth, stack: 'band', symbol: 'none', lineStyle: { opacity: 0 }, areaStyle: { color: 'rgba(184,92,0,0.22)' }, tooltip: { show: false }, silent: true },
          { name: 'Pronóstico experimental (p50)', type: 'line', data: model.p50, connectNulls: true, symbol: 'diamond', symbolSize: 7, lineStyle: { width: 2, type: 'dashed', color: FORECAST }, itemStyle: { color: FORECAST } },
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
  }, [series, forecast]);

  return <div ref={ref} className="chart" role="img" aria-label={`Gráfico de nivel observado y pronóstico experimental con banda p10–p90 en ${stationName}`} />;
}
