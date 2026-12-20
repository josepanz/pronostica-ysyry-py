import type { RainSeries, Series } from '@/lib/contracts';
import { dataUrl } from '@/lib/config';
import { alignRainLevel } from '@/lib/rain';
import { formatDate } from '@/lib/series';
import { RainLevelLoader } from './RainLevelLoader';

const TABLE_ROWS = 30;

export function RainAreaSection({ rain, level, stationName }: { rain: RainSeries; level: Series; stationName: string }) {
  const days = alignRainLevel(level, rain);
  const lastRain = rain.observations[rain.observations.length - 1];
  return (
    <>
      <h2>Lluvia areal (CHIRPS) y nivel</h2>
      <p className="msg msg-warn" role="note">
        <strong>Es lluvia promedio de ~5 km sobre el área ({rain.area_id}), no lluvia puntual.</strong> Correlación no implica
        causalidad: el nivel del río Paraguay también depende de la lluvia aguas arriba, y el efecto de la lluvia, si lo hay, puede llegar con rezago.
      </p>
      {days.length === 0 ? (
        <div className="empty">Las series de nivel y de lluvia no comparten fechas publicadas todavía.</div>
      ) : (
        <>
          <RainLevelLoader days={days} stationName={stationName} />
          <p className="muted">
            {rain.dataset_version}. Unidad: mm/día (media de las celdas cuyo centro cae en el área). Última fecha de lluvia
            publicada: {lastRain ? formatDate(lastRain.date) : '—'}; los días que la fuente no publica quedan como hueco y no se
            interpolan. La fecha de la lluvia es el día UTC de la fuente. Se grafica solo la serie final; los últimos días
            preliminares se publican aparte (<code>rain/{rain.area_id}.prelim.json</code>).
          </p>
          <ul className="muted">{rain.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
          <p className="muted">
            Fuente: Climate Hazards Center (UCSB), CHIRPS v3. Funk et al. (2026), Scientific Data 13, 718,{' '}
            <a href="https://doi.org/10.1038/s41597-026-07096-4" rel="noreferrer">doi:10.1038/s41597-026-07096-4</a>. Dominio
            público (CC0 / CC BY 4.0: se cita la fuente).
          </p>
          <div className="actions">
            <a className="btn" href={dataUrl(`rain/${rain.area_id}.csv`)} download>Descargar CSV de lluvia</a>
            <a className="btn btn-secondary" href={dataUrl(`rain/${rain.area_id}.json`)} download>Descargar JSON de lluvia</a>
          </div>
          <details>
            <summary>Ver tabla de los últimos {TABLE_ROWS} días con lluvia publicada (alternativa accesible al gráfico)</summary>
            <div className="table-scroll">
              <table>
                <caption>Más recientes primero. Series completas en los CSV.</caption>
                <thead><tr><th scope="col">Fecha</th><th scope="col">Lluvia (mm)</th><th scope="col">Nivel (m)</th></tr></thead>
                <tbody>
                  {days.filter((d) => d.rainMm !== null).slice(-TABLE_ROWS).reverse().map((d) => (
                    <tr key={d.date}>
                      <td>{formatDate(d.date)}</td>
                      <td>{d.rainMm?.toFixed(1)}</td>
                      <td>{d.levelM === null ? 'sin dato' : d.levelM.toFixed(2)}</td>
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
