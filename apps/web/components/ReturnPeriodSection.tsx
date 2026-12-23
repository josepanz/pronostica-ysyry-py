import Link from 'next/link';
import type { ReturnPeriods } from '@/lib/contracts';
import type { Loaded } from '@/lib/data/load';
import { formatDate, formatMeters, safeHref } from '@/lib/series';
import {
  annualPercent, axisDomain, axisPercent, bidPoints, formatPercent, frequencyPhrase, headlineFit,
  ownPoints, placeLevel, placementText, statusFrom, type Placement,
} from '@/lib/returnPeriods';
import { DataProblem } from './Notices';
import { Disclosure } from './Disclosure';

const m2 = (n: number) => n.toFixed(2).replace('.', ',');

/** Marca de color + forma + texto: la etiqueta de estado nunca depende solo del color. */
export function RiverStatus({ rp, level }: { rp: Loaded<ReturnPeriods>; level: number | null }) {
  if (rp.status !== 'ok' || level === null) return null;
  const placement = placeLevel(bidPoints(rp.data), level);
  const status = statusFrom(placement);
  if (!status) return null;
  const detail = placement?.kind === 'between' ? `entre 1 en ${placement.tLow} y 1 en ${placement.tHigh} años` : placement?.kind === 'above' ? `más alto que 1 en ${placement.t} años` : 'más bajo que 1 en 2 años';
  return (
    <p className={`river-status status-${status.key}`} data-testid="estado-rio">
      <span className="status-shape" aria-hidden="true">{status.key === 'habitual' ? '●' : status.key === 'frecuente' ? '▲' : status.key === 'rara' ? '◆' : '⬣'}</span>
      <strong>{status.label}</strong>
      <span> · {detail} (BID)</span>{' '}
      <Link href="#periodos-de-retorno" prefetch={false}>¿Qué significa?</Link>
    </p>
  );
}

function Gauge({ rp, level, date }: { rp: ReturnPeriods; level: number | null; date: string | null }) {
  const bid = bidPoints(rp);
  const own = ownPoints(rp);
  const levels = [...bid.map((p) => p.level), ...own.map((p) => p.level), ...(level === null ? [] : [level])];
  const { min, max } = axisDomain(levels);
  const pos = (v: number) => axisPercent(v, min, max);
  const todayAlign = level === null ? 0 : pos(level) > 82 ? 'right' : pos(level) < 18 ? 'left' : 'center';
  const label =
    `Escala de niveles del río en Asunción de ${m2(min)} a ${m2(max)} metros. ` +
    `Marcas del BID: ${bid.map((p) => `1 en ${p.t} años a ${m2(p.level)} m`).join(', ')}. ` +
    `Marcas de nuestro cálculo: ${own.map((p) => `1 en ${p.t} años a ${m2(p.level)} m`).join(', ')}.` +
    (level !== null && date ? ` Nivel de hoy ${formatDate(date)}: ${m2(level)} m.` : '');
  return (
    <figure className="rp-figure">
      <div className="rp-gauge" role="img" aria-label={label} data-testid="barra-periodos">
        {level !== null && (
          <div className={`rp-today rp-today-${todayAlign}`} style={{ left: `${pos(level)}%` }}>
            <span className="rp-today-label">Hoy {m2(level)} m</span>
            <span className="rp-today-line" />
          </div>
        )}
        <div className="rp-ticks rp-ticks-bid" aria-hidden="true">
          {bid.map((p) => (
            <span key={p.t} className="rp-tick rp-tick-bid" style={{ left: `${pos(p.level)}%` }}>
              <span className="rp-tick-t">{p.t}</span>
              <span className="rp-mark rp-mark-bid" />
            </span>
          ))}
        </div>
        <div className="rp-track" aria-hidden="true" />
        <div className="rp-ticks rp-ticks-own" aria-hidden="true">
          {own.map((p) => (
            <span key={p.t} className="rp-tick rp-tick-own" style={{ left: `${pos(p.level)}%` }}>
              <span className="rp-mark rp-mark-own" />
              <span className="rp-tick-t">{p.t}</span>
            </span>
          ))}
        </div>
        <div className="rp-axis" aria-hidden="true"><span>{m2(min)} m</span><span>{m2(max)} m</span></div>
      </div>
      <figcaption className="rp-legend">
        <span><span className="rp-key rp-mark-bid" aria-hidden="true" /> Arriba: BID (2023)</span>
        <span><span className="rp-key rp-mark-own" aria-hidden="true" /> Abajo: nuestro cálculo</span>
        <span>Cada número = «ese nivel se alcanza o supera 1 vez cada N años» (en promedio).</span>
      </figcaption>
    </figure>
  );
}

function ciText(l: { level_m: number; ci_low_m: number | null; ci_high_m: number | null }) {
  return l.ci_low_m === null || l.ci_high_m === null ? m2(l.level_m) : `${m2(l.level_m)} (${m2(l.ci_low_m)}–${m2(l.ci_high_m)})`;
}

function PlacementLine({ who, p }: { who: string; p: Placement | null }) {
  return <li><strong>{who}:</strong> {placementText(p)}</li>;
}

export function ReturnPeriodSection({ rp, level, date, headingId = 'periodos-de-retorno' }: { rp: Loaded<ReturnPeriods>; level: number | null; date: string | null; headingId?: string }) {
  if (rp.status !== 'ok') {
    return (
      <section id={headingId} aria-labelledby={`${headingId}-title`}>
        <h2 id={`${headingId}-title`}>¿Qué tan seguido llega el río a esta altura?</h2>
        <DataProblem loaded={rp} what="períodos de retorno" />
      </section>
    );
  }
  const d = rp.data;
  const head = headlineFit(d);
  const bidPlace = level === null ? null : placeLevel(bidPoints(d), level);
  const ownPlace = level === null ? null : placeLevel(ownPoints(d), level);
  const diffs = d.comparison_headline_vs_bid.map((c) => c.difference_m).filter((x): x is number => x !== null);
  const allInside = d.comparison_headline_vs_bid.every((c) => c.bid_inside_own_ci === true);
  const bidHref = safeHref(d.bid.source.url);
  const rows = d.return_periods_years;
  return (
    <section id={headingId} aria-labelledby={`${headingId}-title`} className="rp-section">
      <h2 id={`${headingId}-title`}>¿Qué tan seguido llega el río a esta altura?</h2>
      <p className="lead">
        {level !== null && date ? (
          <>El río en Asunción marca <strong>{formatMeters(level)}</strong> ({formatDate(date)}). </>
        ) : null}
        Es estadística del pasado, no un pronóstico.
      </p>
      <Gauge rp={d} level={level} date={date} />
      {level !== null && (
        <ul className="rp-placement">
          <PlacementLine who="Según el BID (2023)" p={bidPlace} />
        </ul>
      )}
      <Disclosure title="Cómo se calcula: números, fuentes y límites" memoryKey="rp-metodo" testId="rp-metodo">
        {level !== null && (
          <ul className="rp-placement">
            <PlacementLine who="Según nuestro cálculo" p={ownPlace} />
          </ul>
        )}
        <p>
          «1 en 100 años» quiere decir <strong>1 % de probabilidad cada año</strong> (no «una vez cada cien años»: puede pasar dos años seguidos).
        </p>
        <p>
          <strong>No dice si el río va a subir o a bajar:</strong> dice qué tan raro es el nivel de hoy comparado con los máximos anuales históricos. Los números son de la escala del puerto de Asunción.
        </p>
        <div className="table-wide" tabIndex={0} role="region" aria-label="Tabla desplazable: niveles por período de retorno">
          <table>
            <caption>Nivel de la escala (m) para cada frecuencia: BID vs. nuestro cálculo ({head?.sample_label}; {head?.distribution === 'gev' ? 'GEV' : 'Gumbel'}; entre paréntesis, intervalo de confianza del {Math.round((head?.bootstrap.level ?? 0.95) * 100)} %)</caption>
            <thead>
              <tr><th scope="col">Frecuencia</th><th scope="col">BID (m)</th><th scope="col">Nuestro cálculo (m)</th><th scope="col">Diferencia (m)</th></tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                const b = d.bid.levels.find((l) => l.return_period_years === t);
                const o = head?.levels.find((l) => l.return_period_years === t);
                const c = d.comparison_headline_vs_bid.find((x) => x.return_period_years === t);
                return (
                  <tr key={t}>
                    <th scope="row">{frequencyPhrase(t)}</th>
                    <td>{b ? m2(b.level_m) : '—'}</td>
                    <td>{o ? ciText(o) : '—'}</td>
                    <td>{c?.difference_m != null ? `${c.difference_m > 0 ? '+' : c.difference_m < 0 ? '−' : ''}${m2(Math.abs(c.difference_m))}` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <h3>BID</h3>
        <p>
          Nota Técnica <strong>{d.bid.source.code}</strong> del {d.bid.source.organization} (abril 2023), «{d.bid.source.title}», {d.bid.source.table}, página {d.bid.source.page_printed} del documento (página {d.bid.source.page_pdf} del PDF).
          Distribución GEV sobre los máximos anuales del puerto de Asunción {d.bid.series.first_date.slice(0, 4)}–{d.bid.series.last_date.slice(0, 4)} ({d.bid.series.years} años). El BID da cotas en m s.n.m. con el cero de la escala en {m2(d.bid.zero_msnm)} m; acá se restó ese cero.{' '}
          {bidHref ? <a href={bidHref} rel="noopener noreferrer" target="_blank">Documento</a> : null}
        </p>
        <h3>Nuestro cálculo</h3>
        <p>
          Máximos anuales (mayor lectura diaria de cada año) de la serie publicada por este proyecto: ANNP 1980–2025 y la serie reconstruida 1910–2025 ({head?.n_years} años con datos suficientes). Ajuste GEV y Gumbel por máxima verosimilitud; intervalos por bootstrap paramétrico.
          Se muestra como titular el ajuste «{head?.sample_label}, {head?.distribution === 'gev' ? 'GEV' : 'Gumbel'}» ({d.headline_rule})
        </p>
        <p>
          {diffs.length > 0 && (
            <>Nuestro cálculo da {m2(Math.min(...diffs.map(Math.abs)))} a {m2(Math.max(...diffs.map(Math.abs)))} m {diffs.every((x) => x < 0) ? 'menos' : 'de diferencia respecto del'} BID; {allInside ? 'el valor del BID queda dentro de nuestro intervalo de confianza en todas las frecuencias' : 'no siempre el valor del BID queda dentro de nuestro intervalo de confianza'}. </>
          )}
          Posibles razones (no demostradas): el BID usa la serie de la DMH desde 1904 y nosotros una reconstrucción que antes de 2021 usa Puerto Pilcomayo más un ajuste; en el máximo de 1983 la reconstrucción da menos que la lectura oficial.
        </p>
        <div className="table-wide" tabIndex={0} role="region" aria-label="Tabla desplazable: todos los ajustes propios">
          <table>
            <caption>Todos los ajustes propios (nivel en m, intervalo de confianza entre paréntesis; menor AICc = mejor ajuste)</caption>
            <thead>
              <tr><th scope="col">Muestra</th><th scope="col">Dist.</th><th scope="col">AICc</th>{rows.map((t) => <th key={t} scope="col">1 en {t}</th>)}</tr>
            </thead>
            <tbody>
              {d.own.map((a) => (
                <tr key={a.id}>
                  <th scope="row">{a.sample_label} ({a.n_years} años)</th>
                  <td>{a.distribution === 'gev' ? 'GEV' : 'Gumbel'}</td>
                  <td>{a.aicc.toFixed(1).replace('.', ',')}</td>
                  {rows.map((t) => {
                    const l = a.levels.find((x) => x.return_period_years === t);
                    return <td key={t}>{l ? ciText(l) : '—'}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3>Límites</h3>
        <ul>{d.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
        <p className="muted">
          Un año equivale a una probabilidad de {formatPercent(annualPercent(100))} para «1 en 100». Método completo: <Link href="/metodologia/#periodos-de-retorno" prefetch={false}>Metodología</Link>.
        </p>
      </Disclosure>
    </section>
  );
}
