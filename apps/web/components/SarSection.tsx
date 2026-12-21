'use client';
import dynamic from 'next/dynamic';
import { useMemo } from 'react';
import { SAR_LABEL, sarDate } from '@/lib/sar/text';
import { useSar } from '@/lib/sar/useSar';
import type { LevelObs } from './SarChart';

const SarChart = dynamic(() => import('./SarChart'), { ssr: false, loading: () => <p role="status">Cargando gráfico…</p> });
const f1 = (n: number) => n.toFixed(1).replace('.', ',');
const f2 = (n: number) => n.toFixed(2).replace('.', ',');
const pct = (n: number | null) => (n === null ? '—' : `${Math.round(n * 100)} %`);

/** Serie de agua observada por radar vs nivel de Asunción, con validación y límites visibles. */
export function SarSection({ levels }: { levels: LevelObs[] }) {
  const st = useSar();
  const passes = useMemo(() => (st.status === 'ready' ? st.data.series.passes : []), [st]);
  const event = useMemo(() => {
    if (st.status !== 'ready') return [];
    return passes.filter((p) => p.date >= st.data.series.event_window_start && p.status !== 'low_coverage').reverse();
  }, [st, passes]);
  if (st.status === 'loading') return <p role="status">Cargando agua observada por satélite…</p>;
  if (st.status === 'missing') {
    return <div className="msg msg-warn" role="status">La serie de agua observada por satélite todavía no está publicada (<code>python -m pronostica_pipelines ingest sentinel1</code>).</div>;
  }
  if (st.status === 'error') return <div className="msg msg-error" role="alert">No se pudo cargar el agua observada por satélite: {st.message}</div>;
  const { manifest: m, series } = st.data;
  const v = m.validation;
  return (
    <section className="card" aria-labelledby="sar-h">
      <h2 id="sar-h">Agua observada por satélite (radar Sentinel-1)</h2>
      <p className="notice-strong" role="note"><strong>{SAR_LABEL.charAt(0).toUpperCase() + SAR_LABEL.slice(1)}.</strong> {m.notice}</p>
      <p>
        Complementa los niveles del río (que cubren pocos años) con lo que el radar vio desde el espacio: {m.counts.passes_ok} pasadas con cobertura completa y {m.counts.passes_partial} parciales
        entre {m.counts.first_date ? sarDate(m.counts.first_date) : '—'} y {m.counts.last_date ? sarDate(m.counts.last_date) : '—'} sobre Gran Asunción–Limpio ({f1(series.area_aoi_km2)} km²). El inicio del monitoreo del evento
        ({sarDate(series.event_window_start)}) es el comienzo de la ventana de observación, no la fecha en que empezó la crecida.
      </p>
      <SarChart passes={passes} levels={levels} />
      <p className="help">Puntos verdes: área de agua fuera del cauce permanente en cada pasada. Línea azul: nivel diario en Asunción (DMH; solo hay serie diaria 2021–2025 y los últimos días de 2026). No es una serie diaria: hay una pasada cada 6–12 días y el archivo RTC tiene huecos.</p>
      <details>
        <summary>Tabla alternativa: pasadas del evento 2026</summary>
        <table className="data-table">
          <caption>Pasadas desde {sarDate(series.event_window_start)} (de la más reciente a la más antigua)</caption>
          <thead>
            <tr><th scope="col">Fecha</th><th scope="col">Área fuera del cauce (km²)</th><th scope="col">Nivel Asunción (m)</th><th scope="col">Cobertura</th></tr>
          </thead>
          <tbody>
            {event.map((p) => (
              <tr key={p.id}>
                <th scope="row">{p.date}</th>
                <td>{p.flooded_km2 === null ? '—' : f1(p.flooded_km2)}{p.status === 'partial' ? ' (franja parcial)' : ''}</td>
                <td>{p.level_m === null ? '—' : f2(p.level_m)}</td>
                <td>{pct(p.coverage)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <h3>Cómo se verificó</h3>
      <ul>
        <li>
          Cauce permanente (referencia JRC Global Surface Water, ocurrencia ≥ 50 %): con el río bajo (≤ {v.low_water_level_max_m === null ? '—' : f2(v.low_water_level_max_m)} m en Asunción) el radar clasificó como agua una mediana de {pct(v.channel_recall_low_water.median)} del cauce
          ({v.channel_recall_low_water.n} pasadas).
        </li>
        <li>
          Concordancia con JRC en esas pasadas: precisión mediana {pct(v.jrc_precision_low_water.median)}; F1 mediana {pct(v.jrc_f1_low_water.median)}. La orilla de 30 m mezcla agua y tierra y JRC es un compuesto histórico, no el estado del día.
        </li>
        <li>
          Área anegada vs nivel en Asunción (mismo día, {v.level_vs_flooded_km2.n} pasadas): correlación de Spearman {v.level_vs_flooded_km2.spearman === null ? '—' : f2(v.level_vs_flooded_km2.spearman)}, Pearson {v.level_vs_flooded_km2.pearson === null ? '—' : f2(v.level_vs_flooded_km2.pearson)}.
        </li>
        {v.upper_quartile_level_min_m !== null && (
          <li>
            Solo con el río alto (nivel ≥ {f2(v.upper_quartile_level_min_m)} m, el cuarto superior; {v.level_vs_flooded_km2_upper_quartile.n} pasadas): Spearman{' '}
            {v.level_vs_flooded_km2_upper_quartile.spearman === null ? '—' : f2(v.level_vs_flooded_km2_upper_quartile.spearman)}, Pearson {v.level_vs_flooded_km2_upper_quartile.pearson === null ? '—' : f2(v.level_vs_flooded_km2_upper_quartile.pearson)}. Una correlación cercana a cero significa que el área observada no sigue de forma monótona al nivel del río en Asunción: no se afirma una relación general (influyen la lluvia local, los humedales y los falsos positivos; el pico de diciembre de 2026 sí coincide con el nivel más alto de la serie).
          </li>
        )}
      </ul>
      <h3>Límites</h3>
      <ul>{m.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
      <p className="help">
        {m.source.attribution} Licencia: {m.source.license} <a href={m.source.terms_url} target="_blank" rel="noopener noreferrer">Términos</a>. Método: <a href="../metodologia/">Metodología</a>.
      </p>
    </section>
  );
}
