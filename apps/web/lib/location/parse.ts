import { OpenLocationCode } from 'open-location-code';

export interface LatLon {
  lat: number;
  lon: number;
}

export type ParsedKind = 'decimal' | 'dms' | 'google-maps' | 'plus-code' | 'plus-code-short';

export type ParseErrorCode =
  | 'out_of_range'
  | 'short_link'
  | 'needs_reference'
  | 'invalid_plus_code'
  | 'invalid_dms'
  | 'unrecognized_url'
  | 'empty';

export type ParseOutcome =
  | {
      status: 'coords';
      kind: ParsedKind;
      lat: number;
      lon: number;
      /** Aviso no bloqueante (p. ej. punto fuera de Paraguay, referencia usada). */
      notes: string[];
    }
  | {
      /** Valores válidos pero con orden probablemente invertido: se sugiere, nunca se invierte en silencio. */
      status: 'swapped';
      lat: number;
      lon: number;
      suggestion: LatLon;
      message: string;
    }
  | { status: 'error'; code: ParseErrorCode; message: string }
  | { status: 'search'; query: string };

/** Caja aproximada de Paraguay, solo para avisos (no es un límite oficial). */
const PY = { minLat: -27.6, maxLat: -19.3, minLon: -62.7, maxLon: -54.2 };

export function isInParaguayBox(lat: number, lon: number): boolean {
  return lat >= PY.minLat && lat <= PY.maxLat && lon >= PY.minLon && lon <= PY.maxLon;
}

function inRange(lat: number, lon: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
}

/** Heurística del pedido: lat ∈ [-63,-54] y lon ∈ [-28,-19] ⇒ probablemente "lon, lat". */
function looksSwapped(lat: number, lon: number): boolean {
  return lat >= -63 && lat <= -54 && lon >= -28 && lon <= -19;
}

function coords(kind: ParsedKind, lat: number, lon: number, notes: string[] = []): ParseOutcome {
  if (!inRange(lat, lon)) {
    return {
      status: 'error',
      code: 'out_of_range',
      message: 'Coordenadas fuera de rango: la latitud va de -90 a 90 y la longitud de -180 a 180.',
    };
  }
  if (looksSwapped(lat, lon)) {
    return {
      status: 'swapped',
      lat,
      lon,
      suggestion: { lat: lon, lon: lat },
      message: `Esos valores parecen estar en orden invertido (longitud, latitud). ¿Quisiste decir ${lon}, ${lat}?`,
    };
  }
  const all = [...notes];
  if (!isInParaguayBox(lat, lon)) {
    all.push('El punto queda fuera de Paraguay; los datos publicados cubren solo el país y áreas piloto.');
  }
  return { status: 'coords', kind, lat, lon, notes: all };
}

const NUM = String.raw`-?\d+(?:\.\d+)?`;
const DECIMAL_COMMA = new RegExp(String.raw`^(${NUM})\s*,\s*(${NUM})$`);
const DECIMAL_SPACE = new RegExp(String.raw`^(-?\d+(?:[.,]\d+)?)\s*[;\s]\s*(-?\d+(?:[.,]\d+)?)$`);

function parseDecimal(input: string): ParseOutcome | null {
  const m = DECIMAL_COMMA.exec(input) ?? DECIMAL_SPACE.exec(input);
  if (!m) return null;
  const lat = Number((m[1] ?? '').replace(',', '.'));
  const lon = Number((m[2] ?? '').replace(',', '.'));
  return coords('decimal', lat, lon);
}

const DMS_PART = String.raw`(\d+(?:[.,]\d+)?)\s*°\s*(?:(\d+(?:[.,]\d+)?)\s*['′’]\s*)?(?:(\d+(?:[.,]\d+)?)\s*(?:"|″|”|''|’’)\s*)?([NSEWOnsewo])`;
const DMS = new RegExp(String.raw`^${DMS_PART}[\s,;]*${DMS_PART}$`);

function parseDms(input: string): ParseOutcome | null {
  const m = DMS.exec(input);
  if (!m) return null;
  const num = (s: string | undefined): number => (s === undefined ? 0 : Number(s.replace(',', '.')));
  const part = (d?: string, mi?: string, s?: string, h?: string): { value: number; axis: 'lat' | 'lon' } | null => {
    const deg = num(d);
    const min = num(mi);
    const sec = num(s);
    if (min >= 60 || sec >= 60) return null;
    const hemi = (h ?? '').toUpperCase();
    const sign = hemi === 'S' || hemi === 'W' || hemi === 'O' ? -1 : 1;
    return { value: sign * (deg + min / 60 + sec / 3600), axis: hemi === 'N' || hemi === 'S' ? 'lat' : 'lon' };
  };
  const a = part(m[1], m[2], m[3], m[4]);
  const b = part(m[5], m[6], m[7], m[8]);
  if (!a || !b) {
    return { status: 'error', code: 'invalid_dms', message: 'En DMS, los minutos y segundos deben ser menores a 60.' };
  }
  if (a.axis === b.axis) {
    return {
      status: 'error',
      code: 'invalid_dms',
      message: 'En DMS hace falta un hemisferio de latitud (N/S) y uno de longitud (E/O/W).',
    };
  }
  const lat = a.axis === 'lat' ? a.value : b.value;
  const lon = a.axis === 'lon' ? a.value : b.value;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return {
      status: 'error',
      code: 'out_of_range',
      message: 'Coordenadas fuera de rango: la latitud va hasta 90° y la longitud hasta 180°.',
    };
  }
  return { status: 'coords', kind: 'dms', lat, lon, notes: isInParaguayBox(lat, lon) ? [] : ['El punto queda fuera de Paraguay.'] };
}

const SHORT_HOSTS = ['goo.gl', 'maps.app.goo.gl', 'g.co'];

function parseGoogleUrl(input: string): ParseOutcome | null {
  if (!/^https?:\/\//i.test(input) && !/^(www\.)?(google\.[a-z.]+\/maps|goo\.gl|maps\.app\.goo\.gl)/i.test(input)) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    return { status: 'error', code: 'unrecognized_url', message: 'No pude interpretar ese enlace.' };
  }
  const host = url.hostname.toLowerCase();
  if (SHORT_HOSTS.includes(host)) {
    return {
      status: 'error',
      code: 'short_link',
      message:
        'Los enlaces cortos de Google Maps (goo.gl, maps.app.goo.gl) no se pueden resolver desde acá: hacerlo requeriría contactar a Google. Abrí el enlace en tu navegador y pegá la dirección larga (la que contiene "@lat,lon"), o copiá las coordenadas.',
    };
  }
  if (!/(^|\.)google\.[a-z.]+$/.test(host)) {
    return { status: 'error', code: 'unrecognized_url', message: 'Solo reconozco enlaces de Google Maps.' };
  }
  const decoded = decodeURIComponent(url.href.replace(/%2C/gi, ','));
  const patterns: RegExp[] = [
    new RegExp(`!3d(${NUM})!4d(${NUM})`),
    new RegExp(`@(${NUM}),(${NUM})`),
    new RegExp(`[?&](?:q|ll|query|center|destination)=\\s*(${NUM})\\s*,\\s*(${NUM})`),
  ];
  for (const re of patterns) {
    const m = re.exec(decoded);
    if (m) return coords('google-maps', Number(m[1]), Number(m[2]));
  }
  return {
    status: 'error',
    code: 'unrecognized_url',
    message: 'El enlace de Google Maps no contiene coordenadas que pueda leer sin consultar a Google.',
  };
}

const olc = new OpenLocationCode();
const PLUS_TOKEN = /^([23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]*)(?:\s+(.+))?$/i;

function parsePlusCode(input: string, reference?: LatLon): ParseOutcome | null {
  const m = PLUS_TOKEN.exec(input);
  if (!m) return null;
  const code = (m[1] ?? '').toUpperCase();
  const locality = m[2];
  if (!olc.isValid(code)) {
    return { status: 'error', code: 'invalid_plus_code', message: 'Ese Plus Code no es válido.' };
  }
  if (olc.isFull(code)) {
    const area = olc.decode(code);
    return coords('plus-code', area.latitudeCenter, area.longitudeCenter);
  }
  if (!reference) {
    return {
      status: 'error',
      code: 'needs_reference',
      message: 'Un Plus Code corto necesita una referencia: mové el mapa cerca del lugar o usá el código completo.',
    };
  }
  const full = olc.recoverNearest(code, reference.lat, reference.lon);
  const area = olc.decode(full);
  const notes = [
    `Plus Code corto completado como ${full} usando como referencia el centro actual del mapa (${reference.lat.toFixed(4)}, ${reference.lon.toFixed(4)}).`,
  ];
  if (locality) {
    notes.push(`Se ignoró la localidad "${locality}": solo se usa la referencia del mapa. Verificá que el punto sea el esperado.`);
  }
  const out = coords('plus-code-short', area.latitudeCenter, area.longitudeCenter, notes);
  return out;
}

/**
 * Interpreta lo que escribió la persona. Es puro y no hace red.
 * `reference` = centro actual del mapa (para Plus Codes cortos).
 */
export function parseLocationInput(raw: string, reference?: LatLon): ParseOutcome {
  const input = raw.trim();
  if (input === '') return { status: 'error', code: 'empty', message: 'Escribí una ubicación.' };

  return (
    parseGoogleUrl(input) ??
    parseDms(input) ??
    parseDecimal(input) ??
    parsePlusCode(input, reference) ?? { status: 'search', query: input }
  );
}
