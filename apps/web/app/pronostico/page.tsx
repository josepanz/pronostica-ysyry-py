import type { Metadata } from 'next';
import { EvaluationView, type StationEvaluation } from '@/components/EvaluationView';
import { Disclaimer } from '@/components/Notices';
import { dataUrl } from '@/lib/config';
import { serverData } from '@/lib/data/server';

export const metadata: Metadata = { title: 'Pronóstico' };

export default async function Pronostico() {
  const stations = await serverData.stations();
  const list = stations.status === 'ok' ? stations.data.stations : [];
  const loaded = await Promise.all(list.map(async (s) => ({ s, ev: await serverData.evaluation(s.id) })));
  const items: StationEvaluation[] = loaded
    .flatMap(({ s, ev }) => (ev.status === 'ok' ? [{ id: s.id, name: s.name, evaluation: ev.data }] : []))
    .sort((a, b) => (a.id === 'dmh-2000086218' ? -1 : b.id === 'dmh-2000086218' ? 1 : a.name.localeCompare(b.name, 'es')));
  const invalid = loaded.filter(({ ev }) => ev.status === 'invalid');

  return (
    <>
      <h1>Pronóstico</h1>
      <Disclaimer />
      <div className="empty" role="status">
        <strong>Pronóstico operativo no disponible.</strong> Hoy no publicamos ningún pronóstico del nivel del río: la serie
        reciente tiene un hueco (enero a comienzos de diciembre de 2026) que impide alimentar los modelos con datos al día.
        Se publicará solo cuando esté validado.
      </div>
      <h2>Evaluación retrospectiva</h2>
      <p className="lead">
        Para saber si vale la pena pronosticar, probamos qué tan bien habrían acertado métodos sencillos <em>en el pasado</em>,
        a 1 a 7 días. Es un ejercicio de evaluación: no dice qué va a pasar mañana.
      </p>
      <h3>Cómo se evaluó, en simple</h3>
      <ul>
        <li>Cada modelo «simula» pronósticos día a día, usando solo lo que se sabía hasta ese momento. Nunca ve el futuro.</li>
        <li>Se reentrena cada mes con todo el pasado disponible. Sus ajustes se eligen únicamente con datos anteriores.</li>
        <li>2025 es el examen final: no se usó para elegir ni ajustar nada.</li>
        <li>Los días sin dato no se rellenan: esos casos se descartan y se cuentan.</li>
        <li>
          La vara de comparación es la «persistencia»: suponer que mañana el río estará igual que hoy. Un modelo sirve si la
          mejora con claridad.
        </li>
      </ul>
      {invalid.length > 0 && (
        <div className="empty empty-error" role="alert">
          <strong>Algunas evaluaciones publicadas no pasaron la validación</strong> y no se muestran:{' '}
          {invalid.map(({ s }) => s.id).join(', ')}.
        </div>
      )}
      {items.length === 0 ? (
        <div className="empty" role="status">
          <strong>Sin evaluación publicada todavía.</strong> Se genera con{' '}
          <code>python -m pronostica_pipelines evaluate baselines</code>.
        </div>
      ) : (
        <EvaluationView items={items} />
      )}
      <p>
        Los JSON completos están en <a href={dataUrl('evaluation/dmh-2000086218.json')}>evaluation/&#123;estación&#125;.json</a>.
      </p>
    </>
  );
}
