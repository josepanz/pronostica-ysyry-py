'use client';
import { useEffect, useRef } from 'react';
import type { SarPass } from '@/lib/contracts';

type Chart = { setOption: (o: unknown) => void; resize: () => void; dispose: () => void };
export interface LevelObs {
  date: string;
  value: number;
}

/** Área anegada observada por radar (puntos, km², eje izq.) contra el nivel diario en Asunción (línea, m, eje der.). */
export default function SarChart({ passes, levels }: { passes: SarPass[]; levels: LevelObs[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let disposed = false;
    let chart: Chart | null = null;
    const onResize = () => chart?.resize();
    void (async () => {
      const [core, charts, comps, renderers] = await Promise.all([import('echarts/core'), import('echarts/charts'), import('echarts/components'), import('echarts/renderers')]);
      if (disposed) return;
      core.use([charts.LineChart, charts.ScatterChart, comps.GridComponent, comps.TooltipComponent, comps.LegendComponent, comps.DataZoomComponent, renderers.CanvasRenderer]);
      chart = core.init(el) as unknown as Chart;
      const ok = passes.filter((p) => p.status === 'ok' && p.flooded_km2 !== null);
      const partial = passes.filter((p) => p.status === 'partial' && p.flooded_km2 !== null);
      chart.setOption({
        animation: false,
        legend: { top: 0, data: ['Área observada fuera del cauce (km²)', 'Pasada parcial (km², franja incompleta)', 'Nivel en Asunción (m)'] },
        grid: { left: 52, right: 52, top: 56, bottom: 72 },
        tooltip: { trigger: 'axis', axisPointer: { type: 'cross' } },
        xAxis: { type: 'time' },
        yAxis: [
          { type: 'value', name: 'km²', min: 0 },
          { type: 'value', name: 'm', position: 'right', splitLine: { show: false }, scale: true },
        ],
        dataZoom: [{ type: 'inside' }, { type: 'slider', height: 22, bottom: 8 }],
        series: [
          { name: 'Nivel en Asunción (m)', type: 'line', yAxisIndex: 1, symbol: 'none', data: levels.map((o) => [o.date, o.value]), lineStyle: { color: '#0b5394', width: 1.5 }, itemStyle: { color: '#0b5394' } },
          { name: 'Área observada fuera del cauce (km²)', type: 'scatter', symbolSize: 7, data: ok.map((p) => [p.date, p.flooded_km2]), itemStyle: { color: '#00897b' } },
          { name: 'Pasada parcial (km², franja incompleta)', type: 'scatter', symbol: 'diamond', symbolSize: 7, data: partial.map((p) => [p.date, p.flooded_km2]), itemStyle: { color: '#b3390a', opacity: 0.6 } },
        ],
      });
      window.addEventListener('resize', onResize);
    })();
    return () => {
      disposed = true;
      window.removeEventListener('resize', onResize);
      chart?.dispose();
    };
  }, [passes, levels]);
  return <div ref={ref} className="sar-chart" role="img" aria-label="Gráfico: área de agua observada por radar y nivel del río en Asunción a lo largo del tiempo. Hay una tabla alternativa debajo." />;
}
