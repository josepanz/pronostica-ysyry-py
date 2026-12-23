import type { Metadata } from 'next';
import { ScenarioExplorer } from '@/components/ScenarioExplorer';
import { Disclaimer } from '@/components/Notices';
import { Disclosure } from '@/components/Disclosure';

export const metadata: Metadata = { title: 'Escenarios hipotéticos' };

export default function Escenarios() {
  return (
    <>
      <h1>Escenarios hipotéticos de nivel del agua</h1>
      <Disclaimer />
      <p className="lead">Mirá qué zonas quedarían conectadas al río Paraguay si el agua llegara a cierto nivel, y cómo cambia día por día.</p>
      <Disclosure title="Qué es esta simulación" memoryKey="esc-intro">
        <p>
          Simulación de <strong>screening topográfico</strong>: muestra qué zonas del relieve quedarían conectadas al río Paraguay si el agua llegara a una cota dada.
          Podés partir de una cota hipotética o del nivel de la escala de Asunción (observado, pronóstico oficial de la DMH, tendencia o manual).
          No es un mapa de inundación ni un pronóstico.
        </p>
      </Disclosure>
      <ScenarioExplorer />
    </>
  );
}
