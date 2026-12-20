import type { Metadata } from 'next';
import { MapExplorer } from '@/components/MapExplorer';
import { Disclaimer } from '@/components/Notices';

export const metadata: Metadata = { title: 'Mapa y consulta de ubicación' };

export default function Mapa() {
  return (
    <>
      <h1>Mapa y consulta de ubicación</h1>
      <Disclaimer />
      <MapExplorer />
    </>
  );
}
