'use client';
import { useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { STORAGE_KEY, parsePlaces, type SavedPlace } from '@/lib/citizen/places';
import { createGeocoder, NOMINATIM_ATTRIBUTION, type GeocodeResult } from '@/lib/location/geocode';
import { GEOLOCATION_UNSUPPORTED, geolocationErrorMessage } from '@/lib/location/geolocation';
import { parseLocationInput, type LatLon } from '@/lib/location/parse';
import { shareLocationUrl } from '@/lib/location/url';
import { IconPin } from './Icons';
import { PoiSuggestions } from './PoiSuggestions';

export type PickSource = 'texto' | 'gps' | 'guardado' | 'busqueda';

interface Props {
  /** Centro actual del mapa (para completar Plus Codes cortos). */
  getReference: () => LatLon;
  onSelect: (p: LatLon, source: PickSource) => void;
  /** Punto elegido ahora: habilita «Copiar enlace de este punto». */
  point?: LatLon | null;
  /** Lugares guardados; si no se pasan, se leen del navegador (localStorage). */
  saved?: readonly SavedPlace[];
  /** Título de la tarjeta; null = sin título (el contenedor ya lo trae). */
  heading?: string | null;
  label?: string;
  submitText?: string;
  help?: ReactNode;
  /** Prefijo de ids (varias instancias en una página). */
  idPrefix?: string;
  /** Texto del recordatorio de mapa (clic o arrastre). */
  mapHint?: string;
}

const subscribeNone = () => () => undefined;
function readStoredPlaces(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

interface Msg {
  kind: 'error' | 'warn' | 'info';
  text: string;
}

/**
 * Selector de ubicación ÚNICO (S20): coordenadas decimales o en grados, enlaces de Google Maps / OpenStreetMap / Apple Maps,
 * Plus Codes, dirección, «Usar mi ubicación», lugares guardados y enlace para compartir; el clic o arrastre en el mapa lo hace cada mapa.
 * Mismo parser (`parseLocationInput`) y mismos parámetros de URL (`?lat=&lon=`) en todas las pantallas.
 */
export function LocationPicker({
  getReference,
  onSelect,
  point = null,
  saved,
  heading = 'Ubicación',
  label = 'Dirección, coordenadas, enlace de Google Maps / OpenStreetMap / Apple Maps o Plus Code',
  submitText = 'Buscar',
  help,
  idPrefix = 'loc',
  mapHint = 'También podés tocar el mapa o arrastrar el punto.',
}: Props) {
  const geocoder = useMemo(() => createGeocoder(), []);
  const [text, setText] = useState('');
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [suggestion, setSuggestion] = useState<LatLon | null>(null);
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [geoBusy, setGeoBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  // Sin `saved`, lee los lugares del navegador (en el servidor y en la hidratación no hay ninguno).
  const raw = useSyncExternalStore(subscribeNone, readStoredPlaces, () => null);
  const ownPlaces = useMemo(() => parsePlaces(raw), [raw]);
  const places = saved ?? ownPlaces;

  function choose(p: LatLon, source: PickSource) {
    setMsgs([]);
    setSuggestion(null);
    setResults([]);
    onSelect(p, source);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsgs([]);
    setSuggestion(null);
    setResults([]);
    const out = parseLocationInput(text, getReference());
    switch (out.status) {
      case 'coords':
        setMsgs(out.notes.map((t) => ({ kind: 'info' as const, text: t })));
        onSelect({ lat: out.lat, lon: out.lon }, 'texto');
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

  const useMyLocation = () => {
    setMsgs([]);
    if (!('geolocation' in navigator)) {
      setMsgs([{ kind: 'warn', text: GEOLOCATION_UNSUPPORTED }]);
      return;
    }
    setGeoBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoBusy(false);
        choose({ lat: pos.coords.latitude, lon: pos.coords.longitude }, 'gps');
      },
      (err) => {
        setGeoBusy(false);
        setMsgs([{ kind: 'warn', text: geolocationErrorMessage(err.code, window.isSecureContext) }]);
      },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 },
    );
  };

  const copyLink = async () => {
    if (!point) return;
    const url = shareLocationUrl(window.location.origin, window.location.pathname, window.location.search, point);
    try {
      await navigator.clipboard.writeText(url);
      setToast('Enlace copiado. Incluye la ubicación: compartilo solo con personas de confianza.');
    } catch {
      setToast(url);
    }
  };

  const labelled = heading === null ? undefined : `${idPrefix}-title`;
  return (
    <section aria-labelledby={labelled} aria-label={heading === null ? 'Elegir un lugar' : undefined} className="card location-picker" data-testid="location-picker">
      {heading !== null && <h2 id={`${idPrefix}-title`} style={{ marginTop: 0 }}>{heading}</h2>}
      <form onSubmit={(e) => void submit(e)}>
        <label htmlFor={idPrefix}>{label}</label>
        <div className="form-row">
          <input id={idPrefix} type="text" value={text} onChange={(e) => setText(e.target.value)} aria-describedby={`${idPrefix}-help`} autoComplete="off" />
          <button className="btn" type="submit" disabled={busy}>{busy ? 'Buscando…' : submitText}</button>
        </div>
        <div id={`${idPrefix}-help`} className="help">
          {help ?? (
            <>
              Ejemplos: <code>-25.2867, -57.647</code> · <code>25°17&apos;12&quot;S 57°38&apos;49&quot;W</code> · un enlace <strong>largo</strong> de Google Maps, OpenStreetMap o Apple Maps · un Plus Code.
              Los enlaces cortos (maps.app.goo.gl, goo.gl) no se pueden abrir desde acá: pegá el largo o las coordenadas. El texto libre se envía a Nominatim solo al buscar.
            </>
          )}
        </div>
      </form>
      <PoiSuggestions query={text} getReference={getReference} onChoose={(p) => choose(p, 'busqueda')} />
      <div className="actions">
        <button type="button" className="btn btn-secondary" onClick={useMyLocation} disabled={geoBusy}>
          <IconPin /> {geoBusy ? 'Buscando tu ubicación…' : 'Usar mi ubicación'}
        </button>
        {point && <button type="button" className="btn btn-secondary" onClick={() => void copyLink()}>Copiar enlace de este punto</button>}
      </div>
      <p className="help">{mapHint} Tu ubicación se usa solo en tu navegador; no se envía a ningún servidor.</p>
      {places.length > 0 && (
        <div className="chips" role="group" aria-label="Mis lugares guardados">
          {places.map((p) => (
            <button key={p.id} type="button" className="place-chip" onClick={() => choose({ lat: p.lat, lon: p.lon }, 'guardado')}>
              <IconPin /> {p.name}
            </button>
          ))}
        </div>
      )}
      <div aria-live="polite">
        {msgs.map((m) => (
          <div key={m.text} className={`msg msg-${m.kind}`}>{m.text}</div>
        ))}
        {toast && <p className="help" role="status">{toast}</p>}
        {suggestion && (
          <button type="button" className="btn btn-secondary" onClick={() => choose(suggestion, 'texto')}>
            Usar {suggestion.lat}, {suggestion.lon}
          </button>
        )}
        {results.length > 0 && (
          <ul className="results">
            {results.map((r) => (
              <li key={`${r.lat},${r.lon},${r.displayName}`}>
                <button type="button" onClick={() => choose({ lat: r.lat, lon: r.lon }, 'busqueda')}>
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
