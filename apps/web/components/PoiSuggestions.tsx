'use client';
import { useMemo, useState } from 'react';
import { parseLocationInput, type LatLon } from '@/lib/location/parse';
import { MIN_QUERY, searchPoi } from '@/lib/poi/search';
import { usePoi } from '@/lib/poi/usePoi';

/** Lugares de referencia que coinciden con lo que se va escribiendo (S28). No envía nada a ningún servidor. */
export function PoiSuggestions({ query, getReference, onChoose }: { query: string; getReference: () => LatLon; onChoose: (p: LatLon, name: string) => void }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const isText = query.trim().length >= MIN_QUERY && parseLocationInput(query, getReference()).status === 'search';
  const data = usePoi(isText);
  const results = useMemo(() => (data && isText ? searchPoi(data, query) : []), [data, isText, query]);
  if (!results.length || chosen === query) return null;
  return (
    <div className="poi-results" data-testid="lugares-referencia">
      <p className="help"><strong>Lugares de referencia</strong> (OpenStreetMap; puede faltar o estar mal)</p>
      <ul className="results">
        {results.map((r) => (
          <li key={`${r.lat},${r.lon},${r.name}`}>
            <button
              type="button"
              onClick={() => {
                setChosen(query);
                onChoose({ lat: r.lat, lon: r.lon }, r.name);
              }}
            >
              {r.name} <span className="muted">· {r.category}{r.locality && ` · cerca de ${r.locality}`}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
