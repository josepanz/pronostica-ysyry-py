import { EmasObservedVsForecast } from './EmasObservedVsForecast';
import { RainOutlook } from './RainOutlook';
import { Disclosure } from './Disclosure';
import { GRAN_ASUNCION } from '@/lib/rain/summary';

const BACKTEST_URL = 'https://github.com/josepanz/pronostica-ysyry-py/blob/main/docs/methodology/outlook-rain-backtest.json';
const METHOD_URL = 'https://github.com/josepanz/pronostica-ysyry-py/blob/main/docs/methodology/seasonal-outlook.md';

/** Contexto de lluvia para Gran Asunción en /pronostico, con la aclaración de que NO entra en el pronóstico del nivel del río. */
export function RainContextSection() {
  return (
    <>
      <h2 id="lluvia-contexto">Lluvia en Gran Asunción (contexto)</h2>
      <EmasObservedVsForecast />
      <RainOutlook lat={GRAN_ASUNCION.lat} lon={GRAN_ASUNCION.lon} days={16} heading="Próximos 16 días" headingLevel={3} testId="lluvia-asuncion" />
      <div className="msg msg-info" role="note" data-testid="lluvia-no-integrada">
        <p>
          <strong>Esta lluvia local no es un dato del pronóstico del nivel del río.</strong> Los pronósticos por estación y la perspectiva estacional se calculan solo con niveles y caudal modelado, sin lluvia. La lluvia de arriba sirve para
          saber si se esperan calles anegadas por tormentas, que es un riesgo distinto del de la crecida del río.
        </p>
        <Disclosure title="Por qué no usamos la lluvia de la cuenca alta" memoryKey="lluvia-cuenca-alta">
        <p>
          <strong>La lluvia de la cuenca alta se evaluó y no se integró.</strong> Probamos sumar la lluvia mensual de la cuenca alta del río Paraguay (Pantanal, CHIRPS v3) a la perspectiva y comparamos contra el mismo modelo sin lluvia (error de
          cuantiles en metros, menor es mejor; modelo «regresión + aguas arriba»):
        </p>
        <ul>
          <li>A 30 días: 0,331 → 0,319 (selección 2010–2017) y sin cambio en la confirmación 2018–2026 (0,254).</li>
          <li>A 60 días: 0,414 → 0,392 (selección) y 0,367 → 0,354 (confirmación).</li>
          <li>A 90 días: sin mejora en la selección (0,409 → 0,409); a 100 días empeora (0,404 → 0,409).</li>
        </ul>
        <p>
          Son diferencias de 0 a ~5 % medidas en unas 8 temporadas muy parecidas entre sí, que no se distinguen del azar, y a 90–100 días el mejor modelo sigue siendo uno sin lluvia. Por eso no se agregó al pronóstico diario; se volverá a evaluar
          con más temporadas. Tampoco hay un pronóstico estacional de lluvia gratuito y evaluable. Cifras tomadas de <a href={BACKTEST_URL} target="_blank" rel="noopener noreferrer">outlook-rain-backtest.json</a> y explicadas en la{' '}
          <a href={METHOD_URL} target="_blank" rel="noopener noreferrer">metodología</a>.
        </p>
        </Disclosure>
      </div>
    </>
  );
}
