import type { GlofasFit, GlofasForecast, GlofasSeries, PressLevels, Series } from '@/lib/contracts';
import { dataUrl } from '@/lib/config';
import { buildModelChart } from '@/lib/glofas';
import { formatDate } from '@/lib/series';
import { ModelChartLoader } from './ModelChartLoader';

/** Caudal modelado (GloFAS) + registros de prensa sobre el nivel observado; todo rotulado según su calidad. */
export function GlofasPressSection(props: {
  stationName: string;
  level: Series;
  glofas: GlofasSeries;
  forecast: GlofasForecast | null;
  press: PressLevels | null;
  fit: GlofasFit | null;
}) {
  const { stationName, level, glofas, forecast, press, fit } = props;
  const model = buildModelChart(level, glofas, forecast, press);
  const verified = press?.records.filter((r) => r.quote_verified === true).length ?? 0;
  const lastFc = forecast?.rows[forecast.rows.length - 1];
  return (
    <>
      <h2>Caudal modelado (GloFAS) y prensa en 2026</h2>
      <p className="msg msg-warn" role="note">
        <strong>El caudal GloFAS es MODELADO, no observado</strong>, y está en m³/s, no en metros de regla: no se lee como nivel.
        La prensa es de calidad menor que la DMH. Todo es informativo; el nivel observado (línea azul) es el de la DMH.
      </p>
      <ModelChartLoader model={model} stationName={stationName} />
      <ul className="muted">
        <li>
          <strong>Línea azul</strong>: nivel observado DMH. <strong>Círculos violeta</strong>: registros periodísticos (calidad «press»
          {press ? `, ${press.records.length} registros, ${verified} con la cita encontrada textual en la página` : ''}); sirven para ver el hueco
          de 2026 hasta la reanudación de los datos DMH.
        </li>
        <li>
          <strong>Línea naranja discontinua</strong>: caudal GloFAS v4 modelado (celda {glofas.grid.lat.toFixed(3)}, {glofas.grid.lon.toFixed(3)}; caudal medio de
          la reanálisis {glofas.mean_discharge_m3s ?? '—'} m³/s). <strong>Línea naranja continua y punteadas</strong>: mediana y p10/p90 del
          ensamble de {forecast?.ensemble_members ?? '—'} miembros{lastFc ? ` hasta ${formatDate(lastFc[0])}` : ''}; es una perspectiva experimental, la dispersión crece con el plazo.
        </li>
        {glofas.selection_note && <li>Elección del punto: {glofas.selection_note}</li>}
      </ul>
      {fit && (
        <p className="muted">
          Relación caudal GloFAS ↔ nivel DMH en el solapamiento ({formatDate(fit.overlap.from)}–{formatDate(fit.overlap.to)}, {fit.n} días): r de Pearson {fit.pearson_r.toFixed(2)},
          mejor rezago {fit.best_lag_days} días, error medio del ajuste monótono {fit.residual.mae_m.toFixed(2)} m (con corte temporal: {fit.residual.mae_m_test_half.toFixed(2)} m).{' '}
          <strong>{fit.verdict}</strong>
        </p>
      )}
      <ul className="muted">{[...glofas.limitations, ...(forecast?.limitations ?? [])].map((l) => <li key={l}>{l}</li>)}</ul>
      <p className="muted">{glofas.attribution}</p>
      {press && press.records.length > 0 && (
        <details>
          <summary>Registros de prensa ({press.records.length}): fecha, nivel, medio y cita</summary>
          <div className="table-scroll">
            <table>
              <caption>Cifras publicadas por medios paraguayos, de segunda mano; ver los límites en la documentación de la fuente.</caption>
              <thead><tr><th scope="col">Fecha de la lectura</th><th scope="col">Nivel (m)</th><th scope="col">Medio</th><th scope="col">Cita</th><th scope="col">Cita verificada</th></tr></thead>
              <tbody>
                {press.records.map((r) => (
                  <tr key={`${r.reading_date}-${r.url}`}>
                    <td>{formatDate(r.reading_date)}{r.date_inferred ? ' (inferida)' : ''}</td>
                    <td>{r.level_m.toFixed(2)}</td>
                    <td><a href={r.url} rel="noreferrer">{r.outlet}</a></td>
                    <td>«{r.quote}»</td>
                    <td>{r.quote_verified === true ? 'sí' : r.quote_verified === false ? 'no' : 'sin verificar'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      <div className="actions">
        <a className="btn btn-secondary" href={dataUrl(`glofas/${glofas.point_id}.json`)} download>JSON de caudal GloFAS</a>
        <a className="btn btn-secondary" href={dataUrl(`glofas/${glofas.point_id}.forecast.json`)} download>JSON del pronóstico GloFAS</a>
        {press && <a className="btn btn-secondary" href={dataUrl(`press/${press.station_id}.json`)} download>JSON de prensa</a>}
      </div>
    </>
  );
}
