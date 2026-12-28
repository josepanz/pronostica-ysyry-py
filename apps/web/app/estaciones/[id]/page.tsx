import type { Metadata } from 'next';
import Link from 'next/link';
import { AutoStationView } from '@/components/AutoStationView';
import { COMPANION_NOTE, changeText, newerCompanion } from '@/lib/places/auto';
import { AnnualExtremesSection } from '@/components/AnnualExtremesSection';
import { GlofasPressSection } from '@/components/GlofasPressSection';
import { StationRain } from '@/components/StationRain';
import { RainAreaSection } from '@/components/RainAreaSection';
import { CorrectionsSection } from '@/components/CorrectionsSection';
import { SeriesChartLoader } from '@/components/SeriesChartLoader';
import { CompareYearsLoader } from '@/components/CompareYearsLoader';
import { ReturnPeriodSection } from '@/components/ReturnPeriodSection';
import { DataProblem, Disclaimer } from '@/components/Notices';
import { Freshness } from '@/components/StatusIcon';
import { dataUrl } from '@/lib/config';
import { ForecastBlock } from '@/components/ForecastBlock';
import { forecastArchive, serverData } from '@/lib/data/server';
import { PRECISION_LABEL, formatDateTime } from '@/lib/labels';
import { formatDate, formatMeters } from '@/lib/series';
import { STATION_GLOFAS_POINT } from '@/lib/glofas';
import { STATION_RAIN_AREA } from '@/lib/rain';
import { anuarioYears, countByQuality, formatYearRanges } from '@/lib/stations';
import { Disclosure } from '@/components/Disclosure';
import { OutlookSection } from '@/components/OutlookSection';
import { OUTLOOK_STATIONS, PARANA_OUTLOOK_STATIONS } from '@/lib/outlook/shared';

export const dynamicParams = false;

const TABLE_ROWS = 60;

/** Con `output: export` Next exige al menos una ruta: sin estaciones se genera un marcador que muestra el estado vacío. */
const PLACEHOLDER_ID = 'sin-datos';

export async function generateStaticParams(): Promise<{ id: string }[]> {
  const stations = await serverData.stations();
  const ids = stations.status === 'ok' ? stations.data.stations.map((s) => s.id) : [];
  const autos = await serverData.autoStations();
  if (autos.status === 'ok') ids.push(...autos.data.stations.map((s) => s.id));
  return (ids.length > 0 ? ids : [PLACEHOLDER_ID]).map((id) => ({ id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return { title: `Estación ${id}` };
}

export default async function EstacionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const stations = await serverData.stations();
  const station = stations.status === 'ok' ? stations.data.stations.find((s) => s.id === id) : undefined;
  const autos = await serverData.autoStations();
  const auto = autos.status === 'ok' ? autos.data.stations.find((s) => s.id === id) : undefined;
  if (auto && autos.status === 'ok') return <AutoStationView station={auto} file={autos.data} />;
  if (!station) {
    return (
      <>
        <h1>Estación</h1>
        <div className="empty" role="status">
          <strong>Sin datos publicados todavía.</strong> No hay una estación publicada con el identificador «{id}».
        </div>
      </>
    );
  }
  const companion = autos.status === 'ok' ? newerCompanion(autos.data.stations, id, station.latest?.date) : null;
  const series = await serverData.series(id);
  const extremes = await serverData.annualExtremes(id);
  const corrections = await serverData.corrections(id);
  const forecast = await serverData.forecast(id);
  const archive = forecast.status === 'ok' ? await forecastArchive(id) : [];
  const rainAreaId = STATION_RAIN_AREA[id];
  const rain = rainAreaId ? await serverData.rain(rainAreaId) : null;
  const glofasPointId = STATION_GLOFAS_POINT[id];
  const glofas = glofasPointId ? await serverData.glofas(glofasPointId) : null;
  const glofasForecast = glofasPointId ? await serverData.glofasForecast(glofasPointId) : null;
  const glofasFit = glofasPointId ? await serverData.glofasFit(id) : null;
  const press = await serverData.press(id);
  const returnPeriods = await serverData.returnPeriods(id);
  const hasOutlook = [...OUTLOOK_STATIONS, ...PARANA_OUTLOOK_STATIONS].some((s) => s.id === id);
  const [olRes, olHistRes, olReconRes] = hasOutlook ? await Promise.all([serverData.outlook(id), serverData.outlookHistory(id), serverData.reconstructed(id)]) : [null, null, null];
  const obs = series.status === 'ok' ? series.data.observations : [];
  const lastObs = obs[obs.length - 1];
  const years = series.status === 'ok' ? anuarioYears(series.data) : [];
  const quality = series.status === 'ok' ? countByQuality(series.data) : { raw: 0, suspect: 0, estimated: 0 };

  return (
    <>
      <h1>{station.name}</h1>
      <p className="muted">{station.river ?? 'Río sin dato'} · Fuente: {station.source_id} · Código {station.source_station_code}</p>
      <Disclaimer />
      <p><Freshness status={station.freshness.status} /> Último éxito: {formatDateTime(station.freshness.last_success_at)}</p>
      {station.latest ? (
        <p>Última lectura: <strong>{formatMeters(station.latest.value)}</strong> el {formatDate(station.latest.date)}.</p>
      ) : (
        <p>Sin lectura todavía.</p>
      )}
      {companion?.latest && (
        <p data-testid="lectura-automatica">
          Lectura más reciente (automática): <strong>{formatMeters(companion.latest.value)}</strong> el {formatDate(companion.latest.date)}; {changeText(companion.latest.change_cm)}. {COMPANION_NOTE}{' '}
          <Link href={`/estaciones/${companion.id}/`}>Ver la estación automática</Link>
        </p>
      )}
      {station.location && (
        <p className="muted">
          Ubicación {PRECISION_LABEL[station.location.precision]}: {station.location.lat.toFixed(5)}, {station.location.lon.toFixed(5)}. {station.location.note}
        </p>
      )}

      {station.location ? (
        <StationRain lat={station.location.lat} lon={station.location.lon} stationName={station.name} />
      ) : (
        <p className="muted" data-testid="lluvia-estacion-sin-ubicacion">Esta estación no tiene ubicación publicada por la fuente: no mostramos pronóstico de lluvia local.</p>
      )}

      {returnPeriods.status === 'ok' && (
        <>
          <ReturnPeriodSection rp={returnPeriods} level={station.latest?.value ?? null} date={station.latest?.date ?? null} headingId="periodos-de-retorno" />
          <CompareYearsLoader stationId={station.id} stationName={station.name} />
        </>
      )}

      <h2>Serie de nivel (m)</h2>
      <DataProblem loaded={series} what="datos de la serie de esta estación" />
      {series.status === 'ok' && obs.length === 0 && <div className="empty">La serie no tiene observaciones.</div>}
      {series.status === 'ok' && obs.length > 0 && (
        <>
          <SeriesChartLoader series={series.data} stationName={station.name} />
          <p className="muted">
            Unidad: metros · Fuente: {lastObs?.source_dataset} · Última fecha: {lastObs ? formatDate(lastObs.date) : '—'}. Los huecos se
            muestran cortados y sombreados; no se interpolan.
          </p>
          <Disclosure title="Sobre esta serie y su cobertura" memoryKey="estacion-serie">
          <p className="muted">
            Serie diaria publicada:{' '}
            {years.length > 0
              ? `${formatYearRanges(years)} (Anuarios Hidrológicos DMH, solo los años que validan contra sus propios promedios, máximos y mínimos; los demás quedan como hueco) y `
              : ''}
            desde diciembre 2026 por acumulación diaria de la DMH.{' '}
            {years.length > 0 ? 'Los años anteriores o no validados no están disponibles públicamente. ' : 'El histórico anterior no está disponible públicamente. '}
            El gráfico abre en los últimos 90 días; usá el control inferior para ampliar el rango.
          </p>
          </Disclosure>
          {quality.suspect > 0 && (
            <p className="msg msg-warn" role="note">
              <strong>{quality.suspect} {quality.suspect === 1 ? 'observación está marcada' : 'observaciones están marcadas'} como «suspect»:</strong>{' '}
              su valor cae fuera de los extremos históricos que publica la propia DMH. Se muestran tal cual las entrega la fuente, sin corregir.
            </p>
          )}
          <div className="actions">
            <a className="btn" href={dataUrl(`series/${id}.csv`)} download>Descargar CSV</a>
            <a className="btn btn-secondary" href={dataUrl(`series/${id}.json`)} download>Descargar JSON</a>
          </div>
          <Disclosure title={`Ver tabla de los últimos ${TABLE_ROWS} días con dato (alternativa accesible al gráfico)`} memoryKey="estacion-tabla">
            <div className="table-scroll">
              <table>
                <caption>Últimas {TABLE_ROWS} observaciones, más recientes primero. La serie completa está en el CSV.</caption>
                <thead><tr><th scope="col">Fecha</th><th scope="col">Nivel (m)</th><th scope="col">Calidad</th><th scope="col">Texto original</th></tr></thead>
                <tbody>
                  {obs.slice(-TABLE_ROWS).reverse().map((o) => (
                    <tr key={o.date}><td>{formatDate(o.date)}</td><td>{o.value.toFixed(2)}</td><td>{o.quality}</td><td>{o.raw_value}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Disclosure>
          <h2>Revisiones</h2>
          {series.data.revisions.length === 0 ? (
            <p>Sin revisiones: la fuente no cambió valores ya publicados.</p>
          ) : (
            <ul>
              {series.data.revisions.map((r) => (
                <li key={`${r.date}-${r.detected_at}`}>
                  {formatDate(r.date)}: {r.previous_value} → {r.new_value} m (detectado {formatDateTime(r.detected_at)})
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {forecast.status === 'ok' && (
        <ForecastBlock
          stationName={station.name}
          forecast={forecast.data}
          series={series.status === 'ok' ? series.data : null}
          archive={archive}
        />
      )}
      {forecast.status === 'invalid' && <DataProblem loaded={forecast} what="pronóstico experimental" />}
      {olRes && olRes.status === 'ok' && (
        <OutlookSection outlook={olRes.data} history={olHistRes?.status === 'ok' ? olHistRes.data : null} recon={olReconRes?.status === 'ok' ? olReconRes.data : null} stationName={station.name} headingLevel="h2" />
      )}
      {olRes && olRes.status === 'invalid' && <DataProblem loaded={olRes} what="perspectiva estacional" />}
      {rain && rain.status === 'ok' && series.status === 'ok' && (
        <RainAreaSection rain={rain.data} level={series.data} stationName={station.name} />
      )}
      {rain && rain.status === 'invalid' && <DataProblem loaded={rain} what="lluvia areal" />}
      {glofas && glofas.status === 'ok' && series.status === 'ok' && (
        <GlofasPressSection
          stationName={station.name}
          level={series.data}
          glofas={glofas.data}
          forecast={glofasForecast && glofasForecast.status === 'ok' ? glofasForecast.data : null}
          press={press.status === 'ok' ? press.data : null}
          fit={glofasFit && glofasFit.status === 'ok' ? glofasFit.data : null}
        />
      )}
      {glofas && glofas.status === 'invalid' && <DataProblem loaded={glofas} what="caudal modelado GloFAS" />}
      {press.status === 'invalid' && <DataProblem loaded={press} what="registros de prensa" />}
      {corrections.status === 'ok' && <CorrectionsSection corrections={corrections.data} />}
      {corrections.status === 'invalid' && <DataProblem loaded={corrections} what="correcciones" />}
      {extremes.status !== 'missing' && <AnnualExtremesSection loaded={extremes} highlightYear={1983} />}
    </>
  );
}
