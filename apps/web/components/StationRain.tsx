'use client';
import { RainOutlook } from './RainOutlook';

/** Lluvia pronosticada en la ubicación de la estación (si la fuente publicó coordenadas). El nivel del río no depende solo de la lluvia local. */
export function StationRain({ lat, lon, stationName }: { lat: number; lon: number; stationName: string }) {
  return (
    <>
      <RainOutlook lat={lat} lon={lon} days={7} heading={`Lluvia pronosticada en ${stationName}`} headingLevel={2} testId="lluvia-estacion" />
      <p className="help">La lluvia en este punto no es un pronóstico del nivel del río: el nivel depende de toda la cuenca, no solo de lo que llueve acá.</p>
    </>
  );
}
