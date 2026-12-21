'use client';
import dynamic from 'next/dynamic';
import type { OutlookChartProps } from './OutlookChart';

const OutlookChart = dynamic(() => import('./OutlookChart'), { ssr: false, loading: () => <p role="status">Cargando gráfico…</p> });

export function OutlookChartLoader(props: OutlookChartProps) {
  return <OutlookChart {...props} />;
}
