'use client';
import { useEffect, useRef } from 'react';
import type { ModelChartModel } from '@/lib/glofas';
import { formatDate } from '@/lib/series';

const COLOR_LEVEL = '#0a5a85';
const COLOR_GLOFAS = '#8a4b00';
const COLOR_PRESS = '#7a1f5c';

export default function ModelChart({ model, stationName }: { model: ModelChartModel; stationName: string }) {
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
        charts.ScatterChart,
        components.GridComponent,
        components.TooltipComponent,
        components.LegendComponent,
        components.DataZoomComponent,
        components.MarkLineComponent,
        renderers.CanvasRenderer,
      ]);
      const chart = core.init(el);
      const pressData = model.press.map((p) => (p ? { value: p.value, symbol: p.verified === false ? 'emptyCircle' : 'circle' } : null));
      chart.setOption({
        animation: false,
        grid: { left: 56, right: 64, top: 48, bottom: 70 },
        legend: { top: 0, type: 'scroll' },
        tooltip: {
          trigger: 'axis',
          formatter: (params: unknown) => {
            const items = params as { axisValue: string; seriesName: string; value: number | null; marker: string; seriesIndex: number }[];
            const date = items[0]?.axisValue ?? '';
            const lines = items
              .filter((i) => typeof i.value === 'number')
              .map((i) => {
                const unit = i.seriesIndex === 0 || i.seriesIndex === 1 ? 'm' : 'm³/s';
                return `${i.marker}${i.seriesName}: ${(i.value as number).toFixed(unit === 'm' ? 2 : 0)} ${unit}`;
              });
            const idx = model.dates.indexOf(date);
            const p = idx >= 0 ? model.press[idx] : null;
            if (p) lines.push(`Prensa: ${p.outlet}${p.verified === false ? ' (cita no verificada textual)' : ''}`);
            return `${formatDate(date)}<br/>${lines.join('<br/>')}`;
          },
        },
        xAxis: { type: 'category', data: model.dates, axisLabel: { formatter: (v: string) => formatDate(v) } },
        yAxis: [
          { type: 'value', name: 'Nivel (m)', scale: true },
          { type: 'value', name: 'Caudal modelado (m³/s)', scale: true, splitLine: { show: false } },
        ],
        dataZoom: [{ type: 'inside' }, { type: 'slider' }],
        series: [
          { name: `Nivel observado DMH (${stationName})`, type: 'line', data: model.dmh, connectNulls: false, showSymbol: false, lineStyle: { width: 2, color: COLOR_LEVEL }, itemStyle: { color: COLOR_LEVEL } },
          { name: 'Prensa (calidad menor; círculo vacío = cita no verificada)', type: 'scatter', data: pressData, symbolSize: 9, itemStyle: { color: COLOR_PRESS } },
          { name: 'Caudal GloFAS (MODELADO)', type: 'line', yAxisIndex: 1, data: model.glofasOperational, showSymbol: false, lineStyle: { width: 1.5, type: 'dashed', color: COLOR_GLOFAS }, itemStyle: { color: COLOR_GLOFAS },
            markLine: model.forecastStart ? { silent: true, symbol: 'none', lineStyle: { color: '#666', type: 'dotted' }, label: { formatter: 'inicio del pronóstico' }, data: [{ xAxis: model.forecastStart }] } : undefined },
          { name: 'Pronóstico GloFAS mediana (MODELADO)', type: 'line', yAxisIndex: 1, data: model.forecast.p50, showSymbol: false, lineStyle: { width: 2, color: COLOR_GLOFAS }, itemStyle: { color: COLOR_GLOFAS } },
          { name: 'Pronóstico GloFAS p10', type: 'line', yAxisIndex: 1, data: model.forecast.p10, showSymbol: false, lineStyle: { width: 1, type: 'dotted', color: COLOR_GLOFAS }, itemStyle: { color: COLOR_GLOFAS } },
          { name: 'Pronóstico GloFAS p90', type: 'line', yAxisIndex: 1, data: model.forecast.p90, showSymbol: false, lineStyle: { width: 1, type: 'dotted', color: COLOR_GLOFAS }, itemStyle: { color: COLOR_GLOFAS } },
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
  }, [model, stationName]);

  return <div ref={ref} className="chart" role="img" aria-label={`Gráfico de 2026: nivel observado de ${stationName}, registros de prensa y caudal modelado GloFAS con su pronóstico. La tabla de datos está debajo.`} />;
}
