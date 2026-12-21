'use client';
import dynamic from 'next/dynamic';
import type { ModelChartModel } from '@/lib/glofas';

const ModelChart = dynamic(() => import('./ModelChart'), {
  ssr: false,
  loading: () => <p role="status">Cargando gráfico…</p>,
});

export function ModelChartLoader(props: { model: ModelChartModel; stationName: string }) {
  return <ModelChart {...props} />;
}
