'use client';
import dynamic from 'next/dynamic';
import type { Forecast, Series } from '@/lib/contracts';

const ForecastChart = dynamic(() => import('./ForecastChart'), {
  ssr: false,
  loading: () => <p role="status">Cargando gráfico…</p>,
});

export function ForecastChartLoader(props: { series: Series; forecast: Forecast; stationName: string }) {
  return <ForecastChart {...props} />;
}
