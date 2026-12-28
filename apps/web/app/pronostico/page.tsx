import type { Metadata } from 'next';
import Link from 'next/link';
import { EvaluationView, type StationEvaluation } from '@/components/EvaluationView';
import { Disclaimer } from '@/components/Notices';
import { Disclosure } from '@/components/Disclosure';
import { dataUrl } from '@/lib/config';
import { RainContextSection } from '@/components/RainContextSection';
import { OutlookSection } from '@/components/OutlookSection';
import { OutlookStationPicker } from '@/components/OutlookStationPicker';
import { OUTLOOK_STATIONS, PARANA_OUTLOOK_STATIONS } from '@/lib/outlook/shared';
import { ForecastBlock } from '@/components/ForecastBlock';
import { forecastArchive, serverData } from '@/lib/data/server';
import type { Forecast, Series } from '@/lib/contracts';

export const metadata: Metadata = { title: 'Pronóstico' };

export default async function Pronostico() {
  const stations = await serverData.stations();
  const list = stations.status === 'ok' ? stations.data.stations : [];
  const loaded = await Promise.all(list.map(async (s) => ({ s, ev: await serverData.evaluation(s.id) })));
  const items: StationEvaluation[] = loaded
    .flatMap(({ s, ev }) => (ev.status === 'ok' ? [{ id: s.id, name: s.name, evaluation: ev.data }] : []))
    .sort((a, b) => (a.id === 'dmh-2000086218' ? -1 : b.id === 'dmh-2000086218' ? 1 : a.name.localeCompare(b.name, 'es')));
  const invalid = loaded.filter(({ ev }) => ev.status === 'invalid');
  const fcs = await Promise.all(
    list.map(async (s) => ({
      s,
      fc: await serverData.forecast(s.id),
      series: await serverData.series(s.id),
      archive: await forecastArchive(s.id),
    })),
  );
  type FcItem = { id: string; name: string; fc: Forecast; series: Series | null; archive: Forecast[] };
  const forecasts: FcItem[] = fcs
    .flatMap(({ s, fc, series, archive }) =>
      fc.status === 'ok' ? [{ id: s.id, name: s.name, fc: fc.data, series: series.status === 'ok' ? series.data : null, archive }] : [],
    )
    .sort(
      (a, b) =>
        Number(b.fc.status === 'published') - Number(a.fc.status === 'published') || a.name.localeCompare(b.name, 'es'),
    );
  const badForecasts = fcs.filter(({ fc }) => fc.status === 'invalid');
  const outlooks = await Promise.all(
    [...OUTLOOK_STATIONS, ...PARANA_OUTLOOK_STATIONS].map(async (s) => {
      const [ol, hist, recon] = await Promise.all([serverData.outlook(s.id), serverData.outlookHistory(s.id), serverData.reconstructed(s.id)]);
      return { ...s, ol: ol.status === 'ok' ? ol.data : null, hist: hist.status === 'ok' ? hist.data : null, recon: recon.status === 'ok' ? recon.data : null };
    }),
  );
  const withOutlook = outlooks.filter((o) => o.ol !== null && OUTLOOK_STATIONS.some((s) => s.id === o.id));
  const parana = outlooks.filter((o) => o.ol !== null && PARANA_OUTLOOK_STATIONS.some((s) => s.id === o.id));
  const paranaPanels = Object.fromEntries(parana.map((o) => [o.id, <OutlookSection key={o.id} outlook={o.ol} history={o.hist} recon={o.recon} stationName={o.name} headingLevel="h3" />]));
  const panels = Object.fromEntries(withOutlook.map((o) => [o.id, <OutlookSection key={o.id} outlook={o.ol} history={o.hist} recon={o.recon} stationName={o.name} />]));

  return (
    <>
      <h1>Pronóstico</h1>
      <Disclaimer />
      {withOutlook.length > 1 ? (
        <OutlookStationPicker stations={withOutlook.map((o) => ({ id: o.id, name: o.name }))} initial="dmh-2000086218" panels={panels} />
      ) : (
        <OutlookSection outlook={outlooks[0]?.ol ?? null} history={outlooks[0]?.hist ?? null} recon={outlooks[0]?.recon ?? null} stationName="Asunción" />
      )}
      {parana.length > 0 && (
        <>
          <h2 id="rio-parana">Río Paraná</h2>
          <p className="lead">
            El río lo regulan las represas de Itaipú y Yacyretá. Publicamos una perspectiva corta (hasta 45 días) solo si en las pruebas acertó lo suficiente
            {parana.some((o) => o.ol?.status === 'published') ? '; donde no, decimos por qué.' : ': hoy ninguna estación cumple, y en cada una decimos por qué. El nivel de hoy y la tendencia sí están.'}
          </p>
          <OutlookStationPicker river="Paraná" stations={parana.map((o) => ({ id: o.id, name: o.name }))} initial={parana[0]?.id ?? ''} panels={paranaPanels} />
          <p className="muted">Del río Pilcomayo solo hay una estación con lectura al día (Pozo Hondo), sin historial suficiente para una perspectiva: se muestra su nivel en <Link href="/estaciones/dmh-2000086067/">su ficha</Link>.</p>
        </>
      )}
      <RainContextSection />
      <h2>Pronóstico experimental por estación</h2>
      <p className="lead">
        Cada día, para las estaciones con modelo evaluado, calculamos el nivel esperado a 1 a 14 días,
        usando el propio río y, cuando en las pruebas ayudó, lo que pasa río arriba y río abajo. Si alguna salvaguarda falla
        (nivel nunca visto en el entrenamiento, datos con huecos o desactualizados, habilidad insuficiente), no publicamos cifras y
        decimos por qué.
      </p>
      {badForecasts.length > 0 && (
        <div className="empty empty-error" role="alert">
          <strong>Algunos pronósticos publicados no pasaron la validación</strong> y no se muestran:{' '}
          {badForecasts.map(({ s }) => s.id).join(', ')}.
        </div>
      )}
      {forecasts.length === 0 ? (
        <div className="empty" role="status">
          <strong>Sin pronóstico publicado todavía.</strong> Se genera con <code>python -m pronostica_pipelines forecast run</code>.
        </div>
      ) : (
        forecasts.map((f) => (
          <ForecastBlock key={f.id} heading="h3" stationName={f.name} forecast={f.fc} series={f.series} archive={f.archive} />
        ))
      )}
      <h2>Evaluación retrospectiva</h2>
      <p className="lead">
        Para saber si vale la pena pronosticar, probamos qué tan bien habrían acertado métodos sencillos <em>en el pasado</em>,
        a 1 a 7 días. Es un ejercicio de evaluación: no dice qué va a pasar mañana.
      </p>
      <Disclosure title="Cómo se evaluó, en simple" memoryKey="pronostico-evaluo">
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
      </Disclosure>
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
      <Disclosure title="Datos abiertos (JSON)" memoryKey="pronostico-json">
      <p>
        Los JSON completos están en <a href={dataUrl('evaluation/dmh-2000086218.json')}>evaluation/&#123;estación&#125;.json</a>; la
        evaluación de la variante operativa (rezagos limitados, modelos en diferencias, intervalos calibrados) en{' '}
        <a href={dataUrl('evaluation/dmh-2000086218.operational.json')}>evaluation/&#123;estación&#125;.operational.json</a> y los
        pronósticos en <a href={dataUrl('forecasts/dmh-2000086218/latest.json')}>forecasts/&#123;estación&#125;/latest.json</a>.
      </p>
      </Disclosure>
    </>
  );
}
