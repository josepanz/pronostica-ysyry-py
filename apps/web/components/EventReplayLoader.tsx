'use client';
import dynamic from 'next/dynamic';
import type { ReplayModel } from '@/lib/events/replay';

const Chart = dynamic(() => import('./EventReplayChart'), { ssr: false, loading: () => <p role="status">Cargando gráfico…</p> });

export function EventReplayLoader(props: { model: ReplayModel; documentedLabel: string }) {
  return <Chart {...props} />;
}
