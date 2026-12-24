'use client';
import { useCallback, useEffect, useMemo, type MutableRefObject } from 'react';
import { estimateTag, type Estimate, type LevelSource } from '@/lib/scenarios/estimate';
import { estimateAny } from '@/lib/scenarios/combined';
import { UNOFFICIAL_NOTICE } from '@/lib/scenarios/model';
import { OUTLOOK_NOTICE, outlookEnd, usableOutlook } from '@/lib/outlook/shared';
import { addDays } from '@/lib/scenarios/trend';
import { clampRange, type DateRange } from '@/lib/citizen/range';
import { DateRangeControls, useRangePlayer } from './DateRangeControls';
import { Disclosure } from './Disclosure';
import type { ScenarioState } from '@/lib/scenarios/url';
import type { ScenarioData } from '@/lib/scenarios/useScenarioData';

export const SOURCE_LABEL: Record<LevelSource, string> = {
  combinada: 'Combinada (recomendada): igual que ¿Me llega el agua?',
  ultimo: 'Último nivel observado',
  dmh: 'Pronóstico oficial de la DMH',
  tendencia: 'Tendencia observada (extrapolación)',
  manual: 'Nivel manual',
  preset: 'Nivel histórico de referencia',
  perspectiva: 'Perspectiva estacional (experimental, hasta meses)',
  historico: 'Histórico (medido o reconstruido, fechas pasadas)',
};

/** Una línea, en lenguaje simple, de qué hace cada fuente (todas menos la combinada son «avanzadas»). */
export const SOURCE_HELP: Record<LevelSource, string> = {
  combinada: 'Usa la misma regla que ¿Me llega el agua?: medido o reconstruido si la fecha ya pasó; lo observado hoy; el pronóstico oficial de la DMH hasta 2 semanas; y la perspectiva estacional después.',
  ultimo: 'Siempre el último nivel medido por la DMH, sin importar la fecha.',
  dmh: 'Solo el pronóstico oficial de la DMH cargado, para su fecha objetivo.',
  tendencia: 'Prolonga en línea recta lo que subió o bajó el río en los últimos 3 o 7 días (hasta 14 días).',
  manual: 'Un nivel que escribís vos, para probar «¿y si el río llegara a…?».',
  preset: 'Un nivel histórico de referencia (por ejemplo, el pico de 1983).',
  perspectiva: 'Solo la perspectiva estacional (estadística, muy incierta), hasta meses adelante.',
  historico: 'Solo el nivel de una fecha pasada: medido por la DMH o reconstruido.',
};

export function useEstimate(state: ScenarioState, data: ScenarioData, today: string): Estimate {
  return useMemo(
    () =>
      estimateAny({
        source: state.source,
        date: state.date ?? today,
        today,
        windowDays: state.windowDays,
        manualLevel: state.manualLevel,
        presetId: state.presetId,
        outlook: data.outlook,
        outlookMode: state.outlookMode,
        stationOutlooks: data.stationOutlooks,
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
  stopRef,
}: {
  idPrefix: string;
  state: ScenarioState;
  onChange: (patch: Partial<ScenarioState>) => void;
  data: ScenarioData;
  today: string;
  estimate: Estimate;
  /** Si se pasa, recibe la función que corta ▶ (la exportación de imagen/video la usa para tomar el control de la fecha). */
  stopRef?: MutableRefObject<(() => void) | null>;
}) {
  const outlook = usableOutlook(data.outlook, today);
  const needsDate = state.source === 'combinada' || state.source === 'dmh' || state.source === 'tendencia' || state.source === 'perspectiva' || state.source === 'historico';
  const maxDate = state.source === 'historico' ? today : (state.source === 'perspectiva' || state.source === 'combinada') && outlook ? outlookEnd(outlook) : addDays(today, 14);
  const rangeMax = maxDate;
  /** Retrospectiva (S22): el histórico, la tendencia y la perspectiva dejan elegir fechas pasadas hasta la primera con nivel medido o reconstruido. */
  const hist = data.history;
  const rangeMin = state.source !== 'dmh' && state.source !== 'manual' && hist && hist.start < today ? hist.start : today;
  const hasta = state.date ?? today;
  const range: DateRange = clampRange({ from: state.from ?? today, to: state.to ?? hasta }, rangeMin, rangeMax);
  const shown = state.date ?? range.to;
  const setShown = useCallback((d: string) => onChange({ date: d }), [onChange]);
  const basePlayer = useRangePlayer(range, shown, setShown);
  const baseStop = basePlayer.stop;
  useEffect(() => {
    if (stopRef) stopRef.current = baseStop;
  });
  // Con solo `fecha` en el enlace, «hasta» se deducía de la fecha mostrada y cambiaba en cada cuadro: se fija el rango antes de ▶.
  const player = {
    ...basePlayer,
    toggle: () => {
      if (!state.from || !state.to) onChange({ from: range.from, to: range.to });
      basePlayer.toggle();
    },
  };
  const presets = data.manifest.presets.filter((p) => p.kind === 'observed_peak');
  const dmh = data.manifest.presets.find((p) => p.kind === 'projection');
  const last = data.obs[data.obs.length - 1];
  const setSource = (source: LevelSource) => {
    const patch: Partial<ScenarioState> = { source };
    if (source === 'dmh' && dmh?.target_date) patch.date = dmh.target_date;
    if ((source === 'tendencia' || source === 'perspectiva' || source === 'combinada') && !state.date) patch.date = today;
    if (source === 'historico' && (!state.date || state.date > today)) patch.date = today;
    if (source === 'preset' && !state.presetId) patch.presetId = presets[0]?.id ?? null;
    onChange(patch);
  };
  return (
    <fieldset className="proj">
      <legend>Proyección estimativa del nivel en Asunción</legend>
      <Disclosure title="Cómo se convierte el nivel en agua en el mapa" memoryKey={`${idPrefix}-convierte`}>
        <p className="help">
          Nivel en la escala del puerto de Asunción (m). Se convierte en cota del agua con el cero de la escala ({data.manifest.gauge.zero_msnm} m s.n.m.) y una incertidumbre explícita.
        </p>
      </Disclosure>
      <label htmlFor={`${idPrefix}-fuente`}>Fuente del nivel</label>
      <select id={`${idPrefix}-fuente`} value={state.source} onChange={(e) => setSource(e.target.value as LevelSource)}>
        <option value="combinada">{SOURCE_LABEL.combinada}</option>
        <optgroup label="Avanzado (puede diferir de ¿Me llega el agua?)">
          {(Object.keys(SOURCE_LABEL) as LevelSource[]).filter((k) => k !== 'combinada').map((k) => (
            <option key={k} value={k}>
              {SOURCE_LABEL[k]}
              {k === 'ultimo' && last ? ` (${last.value.toFixed(2).replace('.', ',')} m, ${last.date})` : ''}
            </option>
          ))}
        </optgroup>
      </select>
      <p className="help" data-testid="ayuda-fuente">{SOURCE_HELP[state.source]}</p>
      {state.source !== 'combinada' && <p className="msg msg-info" role="note" data-testid="aviso-fuente">Esta fuente puede diferir de ¿Me llega el agua?: allá se usa la fuente combinada.</p>}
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
      {(state.source === 'perspectiva' || state.source === 'combinada') && (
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
            {estimate.notes.length > 0 && (
              <Disclosure title="Más sobre esta estimación" memoryKey={`${idPrefix}-notas`}>
                {estimate.notes.map((n) => (
                  <p key={n} className="help">
                    {n}
                  </p>
                ))}
              </Disclosure>
            )}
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
