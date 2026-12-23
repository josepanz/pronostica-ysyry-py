import Link from 'next/link';
import { DataProblem } from '@/components/Notices';
import { EventReplayLoader } from '@/components/EventReplayLoader';
import type { HydroEvent, ReconstructedSeries } from '@/lib/contracts';
import type { Loaded } from '@/lib/data/load';
import { buildReplayModel, fmtM, fmtSigned, replayScenarioHref } from '@/lib/events/replay';
import { formatDate, safeHref } from '@/lib/series';

/** Ventana del botón al mapa: 1 abr → 30 jul del año (cubre la subida, el pico y la bajada de 1983). */
const MAP_FROM = (y: number) => `${y}-04-01`;
const MAP_TO = (y: number) => `${y}-07-30`;

/**
 * Replay honesto de una crecida con la serie reconstruida (S19): gráfico diario con banda ±σ, el máximo documentado marcado aparte
 * con su fuente, la diferencia entre ambos y su explicación, y el botón que abre /escenarios en esa ventana.
 */
export function EventReplaySection({ loaded, year, peak }: { loaded: Loaded<ReconstructedSeries>; year: number; peak: HydroEvent['peak'] }) {
  const model = loaded.status === 'ok' ? buildReplayModel(loaded.data, year, peak && peak.date ? { date: peak.date, value: peak.value } : null) : null;
  return (
    <>
      <h2 id="replay">Replay diario de {year}, reconstruido</h2>
      <DataProblem loaded={loaded} what={`serie reconstruida de Asunción (${year})`} />
      {loaded.status === 'ok' && !model && <div className="empty">La serie reconstruida no tiene datos de {year}.</div>}
      {model && (
        <>
          <p className="notice-strong" role="note">
            <strong>Reconstruido a partir de Puerto Pilcomayo (INA), no medido.</strong> La DMH no publica la serie diaria de Asunción de {year}. Esta curva es el nivel de
            Puerto Pilcomayo (estación del INA, Argentina, del día siguiente) más un ajuste de época; la banda es la incertidumbre (±σ). No es una lectura de la escala de Asunción.
          </p>
          <EventReplayLoader model={model} documentedLabel="Máximo documentado (DMH / ANNP)" />
          <div className="grid">
            <div className="card">
              <h3>Máximo reconstruido</h3>
              <p className="big">{fmtM(model.reconstructedPeak.value)}</p>
              <p>
                {formatDate(model.reconstructedPeak.date)}
                {model.reconstructedPeak.plateauEnd !== model.reconstructedPeak.date ? ` (se mantiene hasta el ${formatDate(model.reconstructedPeak.plateauEnd)})` : ''} · ±{fmtM(model.reconstructedPeak.sigma).replace(' m', '')} m
              </p>
              <p className="muted">Reconstrucción, no medición.</p>
            </div>
            {model.documented && peak && (
              <div className="card">
                <h3>Máximo documentado</h3>
                <p className="big">{fmtM(model.documented.value)}</p>
                <p>{formatDate(model.documented.date)}</p>
                <p className="muted">
                  Fuente: tabla de estaciones convencionales de la DMH y tabla de máximos anuales de la ANNP
                  {safeHref(peak.source_url) && <> (<a href={peak.source_url}>DMH</a>)</>}. Es un dato aparte: no se usó para dibujar la curva de arriba.
                </p>
              </div>
            )}
          </div>
          {model.difference !== null && model.documented && model.reconstructedAtDocumented !== null && (
            <div className="msg msg-info" role="note" data-testid="diferencia-1983">
              <p>
                <strong>Diferencia: {fmtSigned(model.difference)}</strong> — el {formatDate(model.documented.date)} la reconstrucción da {fmtM(model.reconstructedAtDocumented)} y el máximo
                documentado es {fmtM(model.documented.value)}
                {model.documentedInsideBand === false ? ', fuera de la banda ±σ' : ', dentro de la banda ±σ'}.
              </p>
              <p>
                <strong>Por qué:</strong> el nivel de Puerto Pilcomayo se pasa a Asunción con un ajuste («offset») que cambia con la época.
                {model.appliedOffset !== null && <> Para antes de 2021 se usa {fmtSigned(model.appliedOffset)}, el promedio ajustado con los máximos y mínimos anuales 1980–2019 de la ANNP.</>}
                {model.impliedOffset !== null && <> El máximo documentado de {model.year} por sí solo implicaría {fmtSigned(model.impliedOffset)}.</>} La diferencia es ese desajuste de época, no un error de lectura de la fuente.
                Se muestra tal cual: la serie reconstruida no se «corrige» con el máximo documentado.
              </p>
            </div>
          )}
          <h3>Ver la crecida en el mapa</h3>
          <p>
            <Link className="btn btn-accent" href={replayScenarioHref(MAP_FROM(model.year), MAP_TO(model.year), model.documented?.date ?? model.reconstructedPeak.date)} data-testid="ver-en-mapa">
              Ver la crecida de {model.year} en el mapa
            </Link>
          </p>
          <p className="help" role="note">
            Abre <strong>Escenarios</strong> con la fuente combinada del 1 de abril al 30 de julio de {model.year}, parado en el día del máximo; ▶ recorre el período. El agua se
            dibuja sobre el <strong>relieve de hoy</strong> (relieve sin edificios ni árboles FABDEM, derivado de Copernicus GLO-30): la ciudad, los terraplenes y el relieve cambiaron desde {model.year}, así que es una
            referencia de nivel, no la mancha real de esa inundación.
          </p>
          <details>
            <summary>Ver tabla de datos (alternativa accesible al gráfico)</summary>
            <div className="table-scroll">
              <table>
                <caption>Nivel reconstruido en Asunción, {model.year} (un día por semana, más el máximo y la fecha documentada)</caption>
                <thead>
                  <tr><th scope="col">Fecha</th><th scope="col">Nivel (m)</th><th scope="col">Banda ±σ (m)</th><th scope="col">Tipo</th></tr>
                </thead>
                <tbody>
                  {model.points
                    .filter((p, i) => i % 7 === 0 || p.date === model.reconstructedPeak.date || p.date === model.documented?.date)
                    .map((p) => (
                      <tr key={p.date}>
                        <td>{p.date}</td>
                        <td>{p.level.toFixed(2)}</td>
                        <td>{p.low.toFixed(2)} – {p.high.toFixed(2)}</td>
                        <td>{p.quality === 'i' ? 'interpolado' : 'reconstruido'}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </details>
          <ul>
            <li>Días sin valor en {model.year}: {model.missingDays} (no se rellenan).</li>
            {loaded.status === 'ok' && <li>Antes de 1980 no hay verificación independiente de la reconstrucción. Método y límites: <Link href="/metodologia/">Metodología</Link>.</li>}
          </ul>
        </>
      )}
    </>
  );
}
