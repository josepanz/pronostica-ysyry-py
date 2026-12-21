'use client';
import { useCallback, useMemo } from 'react';
import { estimateLevel, estimateTag, type Estimate, type LevelSource } from '@/lib/scenarios/estimate';
import { UNOFFICIAL_NOTICE } from '@/lib/scenarios/model';
import { OUTLOOK_NOTICE, outlookEnd, usableOutlook } from '@/lib/outlook/shared';
import { addDays } from '@/lib/scenarios/trend';
import { clampRange, type DateRange } from '@/lib/citizen/range';
import { DateRangeControls, useRangePlayer } from './DateRangeControls';
import type { ScenarioState } from '@/lib/scenarios/url';
import type { ScenarioData } from '@/lib/scenarios/useScenarioData';

export const SOURCE_LABEL: Record<LevelSource, string> = {
  ultimo: 'Último nivel observado',
  dmh: 'Pronóstico oficial de la DMH',
  tendencia: 'Tendencia observada (extrapolación)',
  manual: 'Nivel manual',
  preset: 'Nivel histórico de referencia',
  perspectiva: 'Perspectiva estacional (experimental, hasta meses)',
  historico: 'Histórico (medido o reconstruido, fechas pasadas)',
};

export function useEstimate(state: ScenarioState, data: ScenarioData, today: string): Estimate {
  return useMemo(
    () =>
      estimateLevel({
        source: state.source,
        date: state.date ?? today,
        today,
        windowDays: state.windowDays,
        manualLevel: state.manualLevel,
        presetId: state.presetId,
        outlook: data.outlook,
        outlookMode: state.outlookMode,
        observations: data.obs,
        history: data.history,
        presets: data.manifest.presets,
        trend: data.trend,
      }),
    [state.source, state.date, state.windowDays, state.manualLevel, state.presetId, state.outlookMode, data, today],
  );
}

/** Controles de "Proyección estimativa del nivel en Asunción" (compartidos entre /escenarios y la ficha del punto). */
export function ProjectionControls({
  idPrefix,
  state,
  onChange,
  data,
  today,
  estimate,
}: {
  idPrefix: string;
  state: ScenarioState;
  onChange: (patch: Partial<ScenarioState>) => void;
  data: ScenarioData;
  today: string;
  estimate: Estimate;
}) {
  const outlook = usableOutlook(data.outlook, today);
  const needsDate = state.source === 'dmh' || state.source === 'tendencia' || state.source === 'perspectiva' || state.source === 'historico';
  const maxDate = state.source === 'historico' ? today : state.source === 'perspectiva' && outlook ? outlookEnd(outlook) : addDays(today, 14);
  const rangeMax = maxDate;
  /** Retrospectiva (S22): el histórico, la tendencia y la perspectiva dejan elegir fechas pasadas hasta la primera con nivel medido o reconstruido. */
  const hist = data.history;
  const rangeMin = state.source !== 'dmh' && state.source !== 'manual' && hist && hist.start < today ? hist.start : today;
  const hasta = state.date ?? today;
  const range: DateRange = clampRange({ from: state.from ?? today, to: state.to ?? hasta }, rangeMin, rangeMax);
  const shown = state.date ?? range.to;
  const setShown = useCallback((d: string) => onChange({ date: d }), [onChange]);
  const player = useRangePlayer(range, shown, setShown);
  const presets = data.manifest.presets.filter((p) => p.kind === 'observed_peak');
  const dmh = data.manifest.presets.find((p) => p.kind === 'projection');
  const last = data.obs[data.obs.length - 1];
  const setSource = (source: LevelSource) => {
    const patch: Partial<ScenarioState> = { source };
    if (source === 'dmh' && dmh?.target_date) patch.date = dmh.target_date;
    if ((source === 'tendencia' || source === 'perspectiva') && !state.date) patch.date = today;
    if (source === 'historico' && (!state.date || state.date > today)) patch.date = today;
    if (source === 'preset' && !state.presetId) patch.presetId = presets[0]?.id ?? null;
    onChange(patch);
  };
  return (
    <fieldset className="proj">
      <legend>Proyección estimativa del nivel en Asunción</legend>
      <p className="help">
        Nivel en la escala del puerto de Asunción (m). Se convierte en cota del agua con el cero de la escala ({data.manifest.gauge.zero_msnm} m s.n.m.) y una incertidumbre explícita.
      </p>
      <label htmlFor={`${idPrefix}-fuente`}>Fuente del nivel</label>
      <select id={`${idPrefix}-fuente`} value={state.source} onChange={(e) => setSource(e.target.value as LevelSource)}>
        {(Object.keys(SOURCE_LABEL) as LevelSource[]).map((k) => (
          <option key={k} value={k}>
            {SOURCE_LABEL[k]}
            {k === 'ultimo' && last ? ` (${last.value.toFixed(2).replace('.', ',')} m, ${last.date})` : ''}
          </option>
        ))}
      </select>
      {needsDate && state.source === 'dmh' && (
        <>
          <label htmlFor={`${idPrefix}-fecha`}>Fecha objetivo (la del pronóstico oficial cargado)</label>
          <input id={`${idPrefix}-fecha`} type="date" min={today} max={maxDate} value={state.date ?? today} onChange={(e) => e.target.value && onChange({ date: e.target.value })} />
        </>
      )}
      {needsDate && state.source !== 'dmh' && (
        <DateRangeControls
          idPrefix={idPrefix}
          today={today}
          min={rangeMin}
          max={rangeMax}
          history={hist}
          showFuture={state.source !== 'historico'}
          frameTag={`fuente: ${estimateTag(estimate)}`}
          range={range}
          date={shown}
          player={player}
          onRange={(r) => onChange({ from: r.from, to: r.to, date: r.to })}
        />
      )}
      {state.source === 'perspectiva' && (
        <>
          <label htmlFor={`${idPrefix}-caso`}>Caso</label>
          <select id={`${idPrefix}-caso`} value={state.outlookMode} onChange={(e) => onChange({ outlookMode: e.target.value === 'pesimista' ? 'pesimista' : 'probable' })}>
            <option value="probable">Probable (mediana, con banda 10–90 %)</option>
            <option value="pesimista">Pesimista razonable (percentil 90)</option>
          </select>
          <p className="help" role="note">{OUTLOOK_NOTICE}</p>
        </>
      )}
      {state.source === 'tendencia' && (
        <>
          <label htmlFor={`${idPrefix}-ventana`}>Ventana de la regresión</label>
          <select id={`${idPrefix}-ventana`} value={state.windowDays} onChange={(e) => onChange({ windowDays: e.target.value === '3' ? 3 : 7 })}>
            <option value={3}>Últimos 3 días</option>
            <option value={7}>Últimos 7 días</option>
          </select>
        </>
      )}
      {state.source === 'manual' && (
        <>
          <label htmlFor={`${idPrefix}-nivel`}>Nivel en la escala (m)</label>
          <input
            id={`${idPrefix}-nivel`}
            type="number"
            inputMode="decimal"
            step={0.05}
            min={-2}
            max={15}
            value={state.manualLevel ?? ''}
            onChange={(e) => onChange({ manualLevel: e.target.value === '' ? null : Number(e.target.value) })}
          />
        </>
      )}
      {state.source === 'preset' && (
        <>
          <label htmlFor={`${idPrefix}-preset`}>Referencia</label>
          <select id={`${idPrefix}-preset`} value={state.presetId ?? ''} onChange={(e) => onChange({ presetId: e.target.value })}>
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} — {p.level_m.toFixed(2).replace('.', ',')} m
              </option>
            ))}
          </select>
        </>
      )}
      <div className={`est ${estimate.ok ? 'est-ok' : 'est-bad'}`} role="status" aria-live="polite">
        {estimate.ok ? (
          <>
            <strong>{estimate.label}</strong>
            {estimate.notes.map((n) => (
              <p key={n} className="help">
                {n}
              </p>
            ))}
          </>
        ) : (
          <strong>{estimate.reason}</strong>
        )}
      </div>
      <p className="unofficial" role="note">
        {UNOFFICIAL_NOTICE}
      </p>
    </fieldset>
  );
}
