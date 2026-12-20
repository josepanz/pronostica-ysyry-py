'use client';
import dynamic from 'next/dynamic';
import type { AnnualExtremes } from '@/lib/contracts';

const Chart = dynamic(() => import('./AnnualExtremesChart'), {
  ssr: false,
  loading: () => <p role="status">Cargando gráfico…</p>,
});

export function AnnualExtremesLoader(props: { data: AnnualExtremes; highlightYear?: number }) {
  return <Chart {...props} />;
}
