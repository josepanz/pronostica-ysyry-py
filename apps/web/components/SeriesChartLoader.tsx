'use client';
import dynamic from 'next/dynamic';
import type { Series } from '@/lib/contracts';

const SeriesChart = dynamic(() => import('./SeriesChart'), {
  ssr: false,
  loading: () => <p role="status">Cargando gráfico…</p>,
});

export function SeriesChartLoader(props: { series: Series; stationName: string }) {
  return <SeriesChart {...props} />;
}
