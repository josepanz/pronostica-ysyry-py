'use client';
import dynamic from 'next/dynamic';
import type { AlignedDay } from '@/lib/rain';

const RainLevelChart = dynamic(() => import('./RainLevelChart'), {
  ssr: false,
  loading: () => <p role="status">Cargando gráfico…</p>,
});

export function RainLevelLoader(props: { days: AlignedDay[]; stationName: string }) {
  return <RainLevelChart {...props} />;
}
