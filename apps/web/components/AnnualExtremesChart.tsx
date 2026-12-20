'use client';
import { useEffect, useRef } from 'react';
import type { AnnualExtremes } from '@/lib/contracts';
import { buildExtremesModel } from '@/lib/extremes';
import { formatMeters } from '@/lib/series';

export default function AnnualExtremesChart({ data, highlightYear }: { data: AnnualExtremes; highlightYear?: number }) {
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
        charts.BarChart,
        components.GridComponent,
        components.TooltipComponent,
        components.LegendComponent,
        components.DataZoomComponent,
        renderers.CanvasRenderer,
      ]);
      const model = buildExtremesModel(data);
      const point = (value: number, year: number, color: string, kind: 'Máx.' | 'Mín.') => {
        const isPartial = year in model.partial;
        const isHighlight = year === highlightYear;
        return {
          value,
          itemStyle: {
            color,
            borderColor: isHighlight ? '#000' : color,
            borderWidth: isHighlight ? 3 : 0,
            ...(isPartial
              ? { decal: { symbol: 'rect', dashArrayX: [1, 0], dashArrayY: [3, 3], rotation: Math.PI / 4, color: 'rgba(255,255,255,0.8)' } }
              : {}),
          },
          label:
            isHighlight && kind === 'Máx.'
              ? { show: true, position: 'top', formatter: `${year}: ${formatMeters(value)}`, fontWeight: 'bold', color: '#000' }
              : isPartial && kind === 'Máx.'
                ? { show: true, position: 'top', formatter: `${year} (parcial)`, color: '#000' }
                : { show: false },
        };
      };
      const chart = core.init(el);
      chart.setOption({
        animation: false,
        grid: { left: 56, right: 24, top: 56, bottom: 70 },
        legend: { top: 0 },
        tooltip: {
          trigger: 'axis',
          valueFormatter: (v: unknown) => (typeof v === 'number' ? formatMeters(v) : 'sin dato'),
        },
        xAxis: { type: 'category', data: model.years.map(String) },
        yAxis: { type: 'value', name: 'm' },
        dataZoom: [{ type: 'inside' }, { type: 'slider' }],
        series: [
          { name: 'Máximo anual', type: 'bar', data: model.years.map((y, i) => point(model.max[i] ?? 0, y, '#0a5a85', 'Máx.')) },
          { name: 'Mínimo anual', type: 'bar', data: model.years.map((y, i) => point(model.min[i] ?? 0, y, '#8a4b00', 'Mín.')) },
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
  }, [data, highlightYear]);

  return (
    <div
      ref={ref}
      className="chart"
      role="img"
      aria-label="Gráfico de barras de máximos y mínimos anuales del nivel del río Paraguay en Asunción. La tabla de datos está debajo."
    />
  );
}
