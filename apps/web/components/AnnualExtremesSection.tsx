import { AnnualExtremesLoader } from '@/components/AnnualExtremesLoader';
import { DataProblem } from '@/components/Notices';
import type { AnnualExtremes } from '@/lib/contracts';
import type { Loaded } from '@/lib/data/load';
import { formatDate, safeHref } from '@/lib/series';

export function AnnualExtremesSection({ loaded, highlightYear }: { loaded: Loaded<AnnualExtremes>; highlightYear?: number }) {
  const first = loaded.status === 'ok' ? loaded.data.years[0]?.year : undefined;
  const last = loaded.status === 'ok' ? loaded.data.years[loaded.data.years.length - 1]?.year : undefined;
  return (
    <>
      <h2>Máximos y mínimos anuales{first && last ? ` ${first}–${last}` : ''}</h2>
      <DataProblem loaded={loaded} what="máximos y mínimos anuales" />
      {loaded.status === 'ok' && (
        <>
          <AnnualExtremesLoader data={loaded.data} highlightYear={highlightYear} />
          <p className="muted">
            Fuente: ANNP{safeHref(loaded.data.source_url) && <> (<a href={loaded.data.source_url}>publicación original</a>)</>}.{' '}
            Transcripción manual desde gráfico de ANNP ({formatDate(loaded.data.transcription.transcribed_on)}
            {loaded.data.transcription.verified_by_second_reader ? '' : ', sin segunda lectura'}). Unidad: metros.
            {highlightYear ? ` ${highlightYear} está resaltado con borde negro y etiqueta.` : ''} Los años parciales llevan
            trama y la etiqueta «parcial». No se conocen las fechas de los extremos.
          </p>
          <ul>{loaded.data.notes.map((n) => <li key={n}>{n}</li>)}</ul>
          <details>
            <summary>Ver tabla de datos (alternativa accesible al gráfico)</summary>
            <div className="table-scroll">
              <table>
                <caption>Máximos y mínimos anuales (m)</caption>
                <thead>
                  <tr><th scope="col">Año</th><th scope="col">Máximo (m)</th><th scope="col">Mínimo (m)</th><th scope="col">Observación</th></tr>
                </thead>
                <tbody>
                  {loaded.data.years.map((y) => (
                    <tr key={y.year}>
                      <td>{y.year}</td>
                      <td>{y.max.toFixed(2)}</td>
                      <td>{y.min.toFixed(2)}</td>
                      <td>
                        {y.partial_until ? `Parcial hasta ${formatDate(y.partial_until)}` : ''}
                        {y.year === highlightYear ? ' Año destacado' : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </>
  );
}
