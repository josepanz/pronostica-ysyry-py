import { RAIN_THRESHOLD_NOTE } from '@/lib/citizen/rain';
import { OPEN_METEO_ATTRIBUTION, OPEN_METEO_LINK } from '@/lib/openMeteo';
import { RAIN_CREDITS } from '@/lib/ux/copy';
import { CreditsLine, Disclosure } from './Disclosure';

/**
 * Pie de todo bloque de lluvia pronosticada (S26): la atribución CC BY de Open-Meteo queda SIEMPRE visible en una línea;
 * umbrales, límites del modelo y el texto de atribución completo van en «Fuentes y límites».
 */
export function RainSources({ memoryKey = 'lluvia-fuentes', extra }: { memoryKey?: string; extra?: string }) {
  return (
    <>
      <CreditsLine>{RAIN_CREDITS}</CreditsLine>
      <Disclosure title="Fuentes y límites de la lluvia" memoryKey={memoryKey}>
        <p className="help">
          Cantidad y probabilidad son pronósticos de un modelo, no una medición, y fallan más cuanto más lejos. Aviso oficial: DMH. {RAIN_THRESHOLD_NOTE}
          {extra ? ` ${extra}` : ''}
        </p>
        <p className="help">
          {OPEN_METEO_ATTRIBUTION} — <a href={OPEN_METEO_LINK} rel="noreferrer">open-meteo.com</a>.
        </p>
      </Disclosure>
    </>
  );
}
