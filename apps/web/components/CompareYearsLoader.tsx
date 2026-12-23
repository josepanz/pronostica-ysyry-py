'use client';
import dynamic from 'next/dynamic';

const CompareYears = dynamic(() => import('./CompareYears'), {
  ssr: false,
  loading: () => <p role="status">Cargando comparador…</p>,
});

export function CompareYearsLoader(props: { stationId: string; stationName: string }) {
  return <CompareYears {...props} />;
}
