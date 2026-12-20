'use client';
import { useMemo, useState, type ReactNode } from 'react';
import { createGeocoder, NOMINATIM_ATTRIBUTION, type GeocodeResult } from '@/lib/location/geocode';
import { parseLocationInput, type LatLon } from '@/lib/location/parse';

interface Props {
  getReference: () => LatLon;
  onSelect: (p: LatLon) => void;
  /** Título de la tarjeta; null = sin título (el contenedor ya lo trae). */
  heading?: string | null;
  label?: string;
  submitText?: string;
  help?: ReactNode;
}

interface Msg {
  kind: 'error' | 'warn' | 'info';
  text: string;
}

export function LocationInput({ getReference, onSelect, heading = 'Ubicación', label = 'Coordenadas, enlace de Google Maps, Plus Code o lugar', submitText = 'Consultar', help }: Props) {
  const geocoder = useMemo(() => createGeocoder(), []);
  const [text, setText] = useState('');
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [suggestion, setSuggestion] = useState<LatLon | null>(null);
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsgs([]);
    setSuggestion(null);
    setResults([]);
    const out = parseLocationInput(text, getReference());
    switch (out.status) {
      case 'coords':
        setMsgs(out.notes.map((t) => ({ kind: 'info' as const, text: t })));
        onSelect({ lat: out.lat, lon: out.lon });
        return;
      case 'swapped':
        setMsgs([{ kind: 'warn', text: out.message }]);
        setSuggestion(out.suggestion);
        return;
      case 'error':
        setMsgs([{ kind: 'error', text: out.message }]);
        return;
      case 'search': {
        setBusy(true);
        const res = await geocoder.search(out.query);
        setBusy(false);
        if (res.status === 'error') {
          setMsgs([{ kind: 'error', text: res.message }]);
        } else if (res.results.length === 0) {
          setMsgs([{ kind: 'warn', text: 'No encontré resultados en Paraguay para esa búsqueda.' }]);
        } else {
          setResults(res.results);
          setMsgs([{ kind: 'info', text: `${NOMINATIM_ATTRIBUTION}. Elegí un resultado.` }]);
        }
      }
    }
  }

  return (
    <section aria-labelledby={heading === null ? undefined : 'loc-title'} aria-label={heading === null ? 'Buscar un lugar' : undefined} className="card">
      {heading !== null && <h2 id="loc-title" style={{ marginTop: 0 }}>{heading}</h2>}
      <form onSubmit={(e) => void submit(e)}>
        <label htmlFor="loc">{label}</label>
        <div className="form-row">
          <input id="loc" type="text" value={text} onChange={(e) => setText(e.target.value)} aria-describedby="loc-help" autoComplete="off" />
          <button className="btn" type="submit" disabled={busy}>{busy ? 'Buscando…' : submitText}</button>
        </div>
        {help ? <div id="loc-help" className="help">{help}</div> : <p id="loc-help" className="help">
          Ejemplos: <code>-25.2867, -57.647</code> · <code>25°17&apos;12&quot;S 57°38&apos;49&quot;W</code> · un enlace largo de Google
          Maps (los cortos goo.gl no se pueden resolver) · un Plus Code. El texto libre se envía a Nominatim solo al consultar.
        </p>}
      </form>
      <div aria-live="polite">
        {msgs.map((m) => (
          <div key={m.text} className={`msg msg-${m.kind}`}>{m.text}</div>
        ))}
        {suggestion && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              onSelect(suggestion);
              setSuggestion(null);
              setMsgs([]);
            }}
          >
            Usar {suggestion.lat}, {suggestion.lon}
          </button>
        )}
        {results.length > 0 && (
          <ul className="results">
            {results.map((r) => (
              <li key={`${r.lat},${r.lon},${r.displayName}`}>
                <button type="button" onClick={() => { onSelect({ lat: r.lat, lon: r.lon }); setResults([]); }}>
                  {r.displayName}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
