'use client';
import { useState, type ReactNode } from 'react';

/** Selector de estación para la perspectiva (S27): todas las secciones llegan armadas desde el servidor; aquí solo se muestra la elegida. */
export function OutlookStationPicker({ stations, initial, panels }: { stations: { id: string; name: string }[]; initial: string; panels: Record<string, ReactNode> }) {
  const [id, setId] = useState(initial);
  return (
    <div data-testid="perspectiva-selector">
      <div className="form-row" style={{ alignItems: 'end' }}>
        <div>
          <label htmlFor="perspectiva-estacion">Estación del río Paraguay</label>
          <select id="perspectiva-estacion" value={id} onChange={(e) => setId(e.target.value)}>
            {stations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      </div>
      <p className="help">Cada estación tiene su propio historial reconstruido, su propia evaluación y su propia perspectiva; cuando una no le gana a la climatología, lo decimos.</p>
      <div key={id}>{panels[id]}</div>
    </div>
  );
}
