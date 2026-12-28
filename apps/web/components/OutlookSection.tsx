import type { Outlook, OutlookHistory, ReconstructedSeries } from '@/lib/contracts';
import { dataUrl } from '@/lib/config';
import { dayMonth, meters } from '@/lib/citizen/simple';
import { OUTLOOK_NOTICE, isParanaOutlook, lowConfidenceOn, lowConfidenceText } from '@/lib/outlook/shared';
import { OutlookChartLoader } from './OutlookChartLoader';
import { Disclosure } from './Disclosure';

const MODEL_NAME: Record<string, string> = {
  persist: 'persistencia', clim: 'climatología', clim_change: 'cambio climatológico', analog: 'años análogos',
  ridge_loc: 'regresión con el propio río', ridge_up: 'regresión + aguas arriba', ridge_glofas: 'regresión + caudal GloFAS de hoy',
  ridge_up_dmh: 'regresión + estaciones aguas arriba', ridge_up_pn: 'regresión + aguas arriba y río Paraná',
};
const isMonthEnd = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).getUTCDate() === 1;
const f2 = (n: number | null | undefined) => (typeof n === 'number' ? meters(n) : '—');

/** Nombre corto del proxy de la reconstrucción («Puerto Pilcomayo», «Ladário»…) para frases corridas. */
const shortProxy = (label: string | undefined) => (label ?? 'Puerto Pilcomayo (INA, desde 1910)').replace(/\s*\(.*\)\s*$/, '').replace(/^(INA|ANA)\s+/, '').replace(/^Reconstrucción de (.*)$/, '$1 (serie reconstruida)');

export function OutlookSection({ outlook, history, recon, stationName, headingLevel = 'h2' }: { outlook: Outlook | null; history: OutlookHistory | null; recon: ReconstructedSeries | null; stationName: string; headingLevel?: 'h2' | 'h3' }) {
  const H = headingLevel;
  const sid = outlook?.station_id ?? 'dmh-2000086218';
  const proxy = shortProxy(outlook?.reconstruction?.proxy_label);
  const isRef = sid === 'dmh-2000086218';
  const parana = isParanaOutlook(sid);
  const anchor = parana ? `perspectiva-${sid}` : 'perspectiva';
  // El horizonte es el último plazo confiable en las pruebas: el título dice hasta qué fecha llega de verdad.
  const until = outlook?.status === 'published' && outlook.target_end ? ` hasta el ${dayMonth(outlook.target_end)}` : '';
  const base = parana ? `Perspectiva del río Paraná${until}` : `Perspectiva del río${until}`;
  const title = isRef ? base : `${base} · ${stationName}`;
  const lowRanges = outlook?.low_confidence_ranges ?? [];
  if (!outlook) {
    return (
      <>
        <H id="perspectiva">Perspectiva del río</H>
        <div className="empty" role="status"><strong>Sin perspectiva publicada todavía.</strong> Se genera con <code>python -m pronostica_pipelines forecast outlook</code>.</div>
      </>
    );
  }
  const hist = recon ? recon.observations.slice(-400).map((o) => [o[0], o[1], o[2]] as [string, number, string]) : [];
  return (
    <>
      <H id={anchor}>{title}</H>
      <div className="big-disclaimer" role="note"><strong>EXPERIMENTAL · NO OFICIAL · SOLO DE REFERENCIA · PUEDE FALLAR.</strong> {OUTLOOK_NOTICE}</div>
      {parana ? (
        <p className="lead">
          Cómo puede estar el río Paraná en {stationName} en las próximas semanas (como mucho 45 días), usando la serie de la DMH y la escala argentina de {proxy} para completar el pasado.{' '}
          <strong>El Paraná está regulado por las represas de Itaipú y Yacyretá:</strong> cuánta agua largan cambia el nivel de un día para otro y eso no lo sabemos de antemano. Tampoco sabe cuánto va a llover.
        </p>
      ) : (
      <p className="lead">
        Hasta dónde puede llegar el río en {stationName} en {(outlook.horizon_days ?? 0) >= 90 ? 'los próximos meses' : 'las próximas semanas'}, usando todo lo disponible: la serie de la DMH, el nivel del río en {proxy} para completar el pasado{isRef ? ' y el hueco de 2026' : ''},
        los niveles aguas arriba (Ladário, Porto Murtinho), el caudal modelado GloFAS y los años que se parecieron al actual. <strong>No sabe cuánto va a llover</strong>: a meses de distancia nadie lo sabe.
      </p>
      )}
      {outlook.status === 'withheld' ? (
        <div className="msg msg-warn" role="status"><strong>Perspectiva retenida hoy:</strong> {outlook.withheld_reasons?.join(' ')}</div>
      ) : (
        <>
          {outlook.extrapolation?.flag && (
            <div className="msg msg-warn" role="note"><strong>Estado fuera de lo visto en esta época.</strong> {outlook.extrapolation.reasons.join('; ')}. {outlook.extrapolation.note}</div>
          )}
          {lowRanges.length > 0 && (
            <div className="msg msg-warn" role="note" data-testid="tramos-menos-confiables">
              {lowRanges.map((r) => (
                <p key={r.from}><strong>Del {dayMonth(r.from)} al {dayMonth(r.to)}.</strong> {lowConfidenceText(r.coverage)}</p>
              ))}
            </div>
          )}
          <div className="cards" aria-label="Fechas clave de la perspectiva">
            {outlook.key_dates?.map((k) => (
              <article key={k.date} className="card">
                <h3>{isMonthEnd(k.date) ? `Fin de ${dayMonth(k.date).split(' de ')[1]}` : dayMonth(k.date)}</h3>
                <p>Lo más probable: <strong>{f2(k.p50)} m</strong></p>
                {lowConfidenceOn(outlook, k.date) && <p className="msg msg-warn">{lowConfidenceOn(outlook, k.date)}</p>}
                <p className="muted">Rango razonable 10–90 %: {f2(k.p10)} a {f2(k.p90)} m · a {k.horizon_days} días · {MODEL_NAME[k.model] ?? k.model}</p>
              </article>
            ))}
          </div>
          {outlook.rows && (
            <OutlookChartLoader
              history={hist}
              rows={outlook.rows}
              lowRanges={lowRanges}
              projections={(outlook.official_projections ?? []).map((p) => ({ date: p.date, level_m: p.level_m, label: p.label }))}
              stationName={stationName}
            />
          )}
          <p className="help">
            Línea azul: observado por la DMH. Gris punteado: reconstruido a partir de {proxy} (no es lectura de la DMH). Naranja: mediana de la perspectiva con su banda 10–90 %.
            {(outlook.official_projections ?? []).map((p) => ` Rombo violeta: ${p.label} (${meters(p.level_m)} m, ${dayMonth(p.date)}; ${p.source}).`).join('')}
            {' '}Perspectiva publicada hasta el {outlook.target_end ? dayMonth(outlook.target_end) : '—'}
            {(outlook.horizon_days ?? 0) < 200
              ? '; ese es el último plazo en que el rango fue confiable en las pruebas, así que más allá no publicamos cifras.'
              : `; desde los ${outlook.long_range_from_days ?? 110} días la evaluación es más débil y la incertidumbre, mayor.`}
            {lowRanges.length > 0 ? ' Las franjas grises del gráfico marcan los tramos menos confiables.' : ''}
          </p>
          <Disclosure title="Cómo se calcula y qué tan bien acierta" memoryKey="perspectiva-metodo" testId="perspectiva-metodo">
          <p className="muted">
            Actualizado hoy con {outlook.training.days_with_data.toLocaleString('es')} días de datos ({outlook.training.days_dmh_observed.toLocaleString('es')} observados por la DMH). El modelo se reentrena cada día con lo nuevo y va mejorando.
            {outlook.history && (
              <> Desde que empezó a archivarse ({dayMonth(outlook.history.first_origin_date)}) hay {outlook.history.runs} corrida(s); {outlook.history.mae_7d_m !== null ? `a 7 días erró en promedio ${(outlook.history.mae_7d_m * 100).toFixed(0)} cm (${outlook.history.mae_7d_n} comparaciones).` : `todavía no hay pronósticos a 7 días para comparar con lo observado (en el backtest histórico el error a 7 días fue de ${outlook.history.backtest_mae_7d_m !== null ? (outlook.history.backtest_mae_7d_m * 100).toFixed(0) : '—'} cm).`}</>
            )}
          </p>
          {history && history.verification.by_horizon.length > 0 && (
            <div className="table-wide" tabIndex={0} role="region" aria-label="Tabla desplazable"><table>
              <caption>Verificación en vivo contra lo observado por la DMH</caption>
              <thead><tr><th>Horizonte</th><th>Comparaciones</th><th>Error medio (m)</th><th>Sesgo (m)</th><th>Dentro de la banda</th></tr></thead>
              <tbody>{history.verification.by_horizon.map((v) => (
                <tr key={v.horizon_days}><td>{v.horizon_days} d</td><td>{v.n}</td><td>{f2(v.mae_m)}</td><td>{f2(v.bias_m)}</td><td>{v.coverage !== null ? `${Math.round(v.coverage * 100)} %` : '—'}</td></tr>
              ))}</tbody>
            </table></div>
          )}
          <h3>¿Qué tan bien acierta? (en simple)</h3>
          <p>Probamos cada método en el pasado ({parana ? `${outlook.training.period_start.slice(0, 4)}–2026` : '1945–2026'}), siempre con lo que se sabía hasta ese día. «Error típico» es cuánto se equivocó la mediana, en metros. Para cada plazo publicamos lo que mejor funciona; si nada le gana a la climatología o a los años análogos, publicamos eso y lo decimos.</p>
          <div className="table-wide" tabIndex={0} role="region" aria-label="Tabla desplazable"><table>
            <caption>Habilidad por plazo (orígenes de noviembre a enero)</caption>
            <thead><tr><th>Plazo</th><th>Método elegido</th><th>Error típico (2018–2026)</th><th>Si el río se quedara igual</th><th>Si se usara el clima típico</th><th>Banda 10–90 % acertó</th></tr></thead>
            <tbody>
              {outlook.skill?.map((s) => {
                const rec = s as unknown as Record<string, unknown>;
                const v = (k: string) => (typeof rec[k] === 'number' ? (rec[k] as number) : null);
                const mae = v('recent_mae_m') ?? v('historic_mae_m');
                const pers = v('recent_persistence_mae_m') ?? v('historic_persistence_mae_m');
                const clim = v('recent_climatology_mae_m') ?? v('historic_climatology_mae_m');
                const cov = v('recent_coverage_cal') ?? v('historic_coverage_cal');
                return (
                  <tr key={s.horizon_days}>
                    <td>{s.horizon_days} días</td>
                    <td>{MODEL_NAME[s.model] ?? s.model}{s.model === s.best_baseline ? ' (línea base: nada la superó)' : ''}</td>
                    <td>{f2(mae)} m</td><td>{f2(pers)} m</td><td>{f2(clim)} m</td><td>{cov !== null ? `${Math.round(cov * 100)} %` : '—'} (objetivo 80 %)</td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
          <p className="help">Detalle completo, con todos los modelos, cobertura y calibración: <a href={dataUrl(`outlook/${sid}.evaluation.json`)}>evaluación</a> · <a href={dataUrl(`outlook/${sid}.json`)}>perspectiva</a> · <a href={dataUrl(`outlook/${sid}.history.json`)}>historial</a> · <a href={dataUrl(`outlook/${sid}.reconstructed.json`)}>serie reconstruida</a>.</p>
          {outlook.analogs && outlook.analogs.length > 0 && (
            <>
              <h3>Años que se parecieron al actual</h3>
              <div className="table-wide" tabIndex={0} role="region" aria-label="Tabla desplazable"><table>
                <caption>Mismo nivel y tendencia en la misma época (serie reconstruida)</caption>
                <thead><tr><th>Año</th><th>Fecha parecida</th><th>Nivel entonces</th><th>Subida 30 d</th>{Object.keys(outlook.analogs[0]?.levels_at_horizon_m ?? {}).map((h) => <th key={h}>A {h} días</th>)}</tr></thead>
                <tbody>{outlook.analogs.map((a) => (
                  <tr key={a.year}><td>{a.year}</td><td>{a.origin_date}</td><td>{f2(a.level_m)} m</td><td>{f2(a.change_30d_m)} m</td>{Object.values(a.levels_at_horizon_m).map((v, i) => <td key={i}>{f2(v)} m</td>)}</tr>
                ))}</tbody>
              </table></div>
            </>
          )}
          {outlook.glofas_signal && <p className="help"><strong>Caudal modelado GloFAS (ensamble):</strong> {outlook.glofas_signal.points.map((p) => `${dayMonth(p.date)}: ${p.ratio_p50 !== null ? Math.round(p.ratio_p50 * 100) : '—'} % del caudal de hoy`).join(' · ')}. {outlook.glofas_signal.note}</p>}
          </Disclosure>
        </>
      )}
      {recon && (
        <p className="help">
          Serie reconstruida: {recon.coverage.days_with_value.toLocaleString('es')} días ({recon.period.start} a {recon.period.end}); proxy {proxy}{typeof recon.method.lag_days === 'number' ? ` (rezago ${recon.method.lag_days > 0 ? '+' : ''}${recon.method.lag_days} días)` : ''}, r = {recon.method.overlap_pearson_r.toFixed(3).replace('.', ',')} con la DMH en {recon.method.overlap_days} días; error del proxy ≈ {f2(recon.method.sigma_new_m)} m{recon.press_check.n > 0 ? `; contra la prensa verificada: error medio absoluto ${f2(recon.press_check.mae_m)} m (${recon.press_check.n} datos)` : '; sin prensa ni extremos anuales para verificarla de forma independiente'}.
        </p>
      )}
      <Disclosure title="Fuentes y límites de esta perspectiva" memoryKey="perspectiva-limites">
        <ul>{outlook.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
      </Disclosure>
    </>
  );
}
