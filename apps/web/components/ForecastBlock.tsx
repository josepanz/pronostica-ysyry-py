import type { Forecast, Series } from '@/lib/contracts';
import { Disclosure } from './Disclosure';
import { formatNum, formatPct, modelLabel } from '@/lib/evaluation';
import {
  FORECAST_NOTICE,
  UNCALIBRATED_LABEL,
  anyUncalibrated,
  formatBand,
  skillRows,
  summarizeVerification,
  usesByHorizon,
  verifiedRows,
} from '@/lib/forecast';
import { formatDate } from '@/lib/series';
import { formatDateTime } from '@/lib/labels';
import { ForecastChartLoader } from './ForecastChartLoader';

const HISTORY_ROWS = 30;

export function ForecastNotice() {
  return (
    <p className="disclaimer forecast-notice" role="note">
      <strong>Pronóstico experimental.</strong> {FORECAST_NOTICE}
    </p>
  );
}

/** Bloque «Pronóstico experimental» de una estación: cifras solo si pasaron todas las salvaguardas. */
export function ForecastBlock({
  stationName,
  forecast,
  series,
  archive,
  heading = 'h2',
}: {
  stationName: string;
  forecast: Forecast;
  series: Series | null;
  archive: Forecast[];
  heading?: 'h2' | 'h3';
}) {
  const H = heading;
  const S = heading === 'h2' ? 'h3' : 'h4';
  const published = forecast.status === 'published';
  const rows = skillRows(forecast);
  const verified = verifiedRows(archive).sort((a, b) => b.origin.localeCompare(a.origin) || a.lead - b.lead);
  const summary = summarizeVerification(verified);
  return (
    <section className="forecast" aria-label={`Pronóstico experimental de ${stationName}`}>
      <H>Pronóstico experimental</H>
      <ForecastNotice />
      <p className="muted">
        Emitido el {formatDateTime(forecast.issued_at)} · último dato observado: {formatDate(forecast.origin_date)} · modelo:{' '}
        {forecast.model_id ? modelLabel(forecast.model_id) : 'ninguno (retenido)'}
        {forecast.max_lag ? ` · mira hasta ${forecast.max_lag} días hacia atrás` : ''}.
      </p>
      {!published && (
        <div className="forecast-withheld" role="alert">
          <p className="forecast-withheld-title">Pronóstico retenido: no publicamos cifras.</p>
          <ul>
            {forecast.withheld_reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          <p className="muted">
            Esto es una salvaguarda, no un error: preferimos no mostrar una cifra antes que mostrar una que no podemos respaldar.
          </p>
        </div>
      )}
      {published && (
        <>
          {anyUncalibrated(forecast) && (
            <p className="msg msg-warn" role="note">
              <strong>{UNCALIBRATED_LABEL}</strong> en los horizontes marcados: en la evaluación de 2025 la banda p10–p90 cubrió
              menos (o más) del 80 % ± 5 % que promete. Tomala como orientativa.
            </p>
          )}
          {series && <ForecastChartLoader series={series} forecast={forecast} stationName={stationName} />}
          <p className="forecast-legend muted">
            Línea azul continua: lo observado. Línea naranja punteada y banda sombreada: <strong>pronóstico experimental</strong> (mediana p50 y banda
            p10–p90). No son datos medidos.
          </p>
          <div className="table-wide">
            <table className="forecast-table">
              <caption>Pronóstico experimental de nivel (m, escala de la estación) a {forecast.values[forecast.values.length - 1]?.lead_days ?? 14} días.</caption>
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col">Horizonte</th>
                  <th scope="col">p50 (m)</th>
                  <th scope="col">Banda p10–p90</th>
                  <th scope="col">Error típico en 2025</th>
                  <th scope="col">Modelo</th>
                </tr>
              </thead>
              <tbody>
                {forecast.values.map((v) => (
                  <tr key={v.lead_days}>
                    <td>{formatDate(v.valid_date)}</td>
                    <td>{v.lead_days} d</td>
                    <td>{formatNum(v.p50, 2)}</td>
                    <td>
                      {formatBand(v)}
                      {!v.interval_calibrated && <span className="forecast-tag"> {UNCALIBRATED_LABEL}</span>}
                    </td>
                    <td>{v.mae_test_m == null ? 'n/d' : `${formatNum(v.mae_test_m, 2)} m`}</td>
                    <td>{modelLabel(v.model_id)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="muted">
            {usesByHorizon(forecast).map((u) => (
              <li key={u.from}>
                <strong>{u.from === u.to ? `A ${u.from} d` : `De ${u.from} a ${u.to} d`}.</strong> {u.text}
              </li>
            ))}
          </ul>
        </>
      )}
      <Disclosure title="Habilidad medida en el pasado, por horizonte" defaultOpen={!published} memoryKey={`forecast-habilidad-${stationName}`}>
        <div className="table-wide">
          <table>
            <caption>
              MASE de backtest (antes de 2025; menor que 1: mejor que repetir el último valor) y cobertura de la banda p10–p90 en
              el test 2025 (nominal {formatPct(forecast.skill_summary.nominal_coverage)}).
            </caption>
            <thead>
              <tr>
                <th scope="col">Horizonte</th>
                <th scope="col">Modelo elegido (por backtest)</th>
                <th scope="col">MASE backtest</th>
                <th scope="col">Cobertura test 2025</th>
                <th scope="col">Estado</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.lead}>
                  <th scope="row">{r.lead} d</th>
                  <td>{r.model ? modelLabel(r.model) : 'n/d'}</td>
                  <td>{formatNum(r.mase, 2)}</td>
                  <td>{formatPct(r.coverage)}</td>
                  <td>
                    {r.published ? (r.calibrated ? 'publicado' : `publicado, ${UNCALIBRATED_LABEL}`) : (r.note ?? 'no publicado')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Disclosure>
      <S>Pronósticos pasados verificados</S>
      {verified.length === 0 ? (
        <p className="muted">
          Todavía no hay pronósticos pasados con su resultado real. A medida que llegue lo observado, acá se muestra el error de cada
          pronóstico emitido.
        </p>
      ) : (
        <>
          <p>
            {summary.n} comparaciones: error absoluto medio <strong>{formatNum(summary.mae, 2)} m</strong>; el valor real cayó dentro de la banda
            p10–p90 el <strong>{formatPct(summary.coverage)}</strong> de las veces.
          </p>
          <div className="table-wide">
            <table>
              <caption>Pronóstico emitido vs. observado (error = p50 − observado). Los {HISTORY_ROWS} más recientes.</caption>
              <thead>
                <tr>
                  <th scope="col">Emitido (último dato)</th>
                  <th scope="col">Fecha pronosticada</th>
                  <th scope="col">Horizonte</th>
                  <th scope="col">p50 (m)</th>
                  <th scope="col">Observado (m)</th>
                  <th scope="col">Error (m)</th>
                  <th scope="col">¿Dentro de la banda?</th>
                </tr>
              </thead>
              <tbody>
                {verified.slice(0, HISTORY_ROWS).map((r) => (
                  <tr key={`${r.origin}-${r.lead}`}>
                    <td>{formatDate(r.origin)}</td>
                    <td>{formatDate(r.valid)}</td>
                    <td>{r.lead} d</td>
                    <td>{formatNum(r.p50, 2)}</td>
                    <td>{formatNum(r.observed, 2)}</td>
                    <td>{formatNum(r.error, 2)}</td>
                    <td>{r.inside ? 'sí' : 'no'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <ul className="muted forecast-limits">
        {forecast.limitations.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </section>
  );
}
