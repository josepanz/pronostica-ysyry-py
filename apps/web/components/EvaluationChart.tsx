'use client';
import { useEffect, useRef } from 'react';
import type { Evaluation } from '@/lib/contracts';
import { buildMaeChartModel } from '@/lib/evaluation';

const COLORS = ['#555555', '#0a5a85', '#8a4b00', '#2e7d32', '#7b1fa2', '#b71c1c'];
const SYMBOLS = ['circle', 'rect', 'triangle', 'diamond', 'pin', 'arrow'];

export default function EvaluationChart({ evaluation }: { evaluation: Evaluation }) {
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
      const model = buildMaeChartModel(evaluation, 'test', 'all');
      const chart = core.init(el);
      chart.setOption({
        animation: false,
        grid: { left: 60, right: 24, top: 70, bottom: 48 },
        legend: { top: 0, type: 'scroll' },
        tooltip: { trigger: 'axis', valueFormatter: (v: unknown) => (typeof v === 'number' ? `${v.toFixed(3)} m` : 'sin dato') },
        xAxis: { type: 'category', name: 'Horizonte (días)', nameLocation: 'middle', nameGap: 28, data: model.horizons.map(String) },
        yAxis: { type: 'value', name: 'MAE (m)' },
        series: model.series.map((s, i) => ({
          name: s.label,
          type: 'line',
          data: s.values,
          symbol: SYMBOLS[i % SYMBOLS.length],
          symbolSize: 8,
          lineStyle: { type: i === 0 ? 'dashed' : 'solid', width: 2 },
          itemStyle: { color: COLORS[i % COLORS.length] },
        })),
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
  }, [evaluation]);

  return (
    <div
      ref={ref}
      className="chart-eval"
      role="img"
      aria-label="Gráfico de líneas: error absoluto medio por horizonte y modelo en 2025. Los mismos valores están en la tabla siguiente."
      style={{ width: '100%', height: 360 }}
    />
  );
}
