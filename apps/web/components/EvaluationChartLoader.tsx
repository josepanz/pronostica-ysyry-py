'use client';
import dynamic from 'next/dynamic';
import type { Evaluation } from '@/lib/contracts';

const EvaluationChart = dynamic(() => import('./EvaluationChart'), {
  ssr: false,
  loading: () => <p role="status">Cargando gráfico…</p>,
});

export function EvaluationChartLoader(props: { evaluation: Evaluation }) {
  return <EvaluationChart {...props} />;
}
