'use client';
import { useEffect, useRef } from 'react';
import type { ReplayModel } from '@/lib/events/replay';
import { fmtM } from '@/lib/events/replay';

/** Nivel diario reconstruido con banda ±σ y, aparte, el máximo documentado (punto negro con su fuente). */
export default function EventReplayChart({ model, documentedLabel }: { model: ReplayModel; documentedLabel: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let disposed = false;
    let dispose: (() => void) | undefined;
    void (async () => {
      const [core, charts, components, renderers] = await Promise.all([import('echarts/core'), import('echarts/charts'), import('echarts/components'), import('echarts/renderers')]);
      if (disposed) return;
      core.use([charts.LineChart, charts.ScatterChart, components.GridComponent, components.TooltipComponent, components.LegendComponent, components.DataZoomComponent, renderers.CanvasRenderer]);
      const chart = core.init(el);
      const p = model.points;
      const doc = model.documented;
      chart.setOption({
        animation: false,
        grid: { left: 52, right: 20, top: 48, bottom: 64 },
        legend: { top: 0, data: ['Reconstruido (±σ)', documentedLabel] },
        tooltip: {
          trigger: 'axis',
          valueFormatter: (v: unknown) => (typeof v === 'number' ? fmtM(v) : 'sin dato'),
        },
        xAxis: { type: 'category', data: p.map((x) => x.date), axisLabel: { formatter: (v: string) => v.slice(5) } },
        yAxis: { type: 'value', name: 'm', scale: true },
        dataZoom: [{ type: 'inside' }, { type: 'slider', height: 18, bottom: 8 }],
        series: [
          // Banda ±σ: base transparente + diferencia apilada.
          { name: 'banda-base', type: 'line', data: p.map((x) => x.low), stack: 'sigma', symbol: 'none', lineStyle: { opacity: 0 }, silent: true, tooltip: { show: false } },
          { name: 'Banda ±σ', type: 'line', data: p.map((x) => x.high - x.low), stack: 'sigma', symbol: 'none', lineStyle: { opacity: 0 }, areaStyle: { color: 'rgba(10,90,133,0.22)' }, silent: true, tooltip: { show: false } },
          { name: 'Reconstruido (±σ)', type: 'line', data: p.map((x) => x.level), symbol: 'none', lineStyle: { color: '#0a5a85', width: 2 }, itemStyle: { color: '#0a5a85' } },
          ...(doc && p.some((x) => x.date === doc.date)
            ? [
                {
                  name: documentedLabel,
                  type: 'scatter',
                  data: [[doc.date, doc.value]],
                  symbol: 'diamond',
                  symbolSize: 16,
                  itemStyle: { color: '#000', borderColor: '#fff', borderWidth: 2 },
                  label: { show: true, position: 'top', formatter: `${fmtM(doc.value)} (documentado)`, fontWeight: 'bold', color: '#000' },
                  z: 10,
                },
              ]
            : []),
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
  }, [model, documentedLabel]);
  return <div ref={ref} className="chart" role="img" aria-label={`Nivel diario reconstruido del río en Asunción en ${model.year} con banda de incertidumbre; máximo reconstruido ${fmtM(model.reconstructedPeak.value)}${model.documented ? `, máximo documentado ${fmtM(model.documented.value)}` : ''}. Hay una tabla de datos debajo.`} />;
}
