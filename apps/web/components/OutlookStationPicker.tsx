'use client';
import { useState, type ReactNode } from 'react';

/** Selector de estación para la perspectiva (S27): todas las secciones llegan armadas desde el servidor; aquí solo se muestra la elegida. */
export function OutlookStationPicker({ stations, initial, panels, river = 'Paraguay' }: { stations: { id: string; name: string }[]; initial: string; panels: Record<string, ReactNode>; river?: 'Paraguay' | 'Paraná' }) {
  const selectId = river === 'Paraguay' ? 'perspectiva-estacion' : 'perspectiva-estacion-parana';
  const [id, setId] = useState(initial);
  return (
    <div data-testid={river === 'Paraguay' ? 'perspectiva-selector' : 'perspectiva-selector-parana'}>
      <div className="form-row" style={{ alignItems: 'end' }}>
        <div>
          <label htmlFor={selectId}>Estación del río {river}</label>
          <select id={selectId} value={id} onChange={(e) => setId(e.target.value)}>
            {stations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      </div>
      <p className="help">Cada estación tiene su propio historial reconstruido, su propia evaluación y su propia perspectiva; cuando una no le gana a la climatología, lo decimos.</p>
      <div key={id}>{panels[id]}</div>
    </div>
  );
}
