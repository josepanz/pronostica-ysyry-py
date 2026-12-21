import { OpenLocationCode } from 'open-location-code';

export interface LatLon {
  lat: number;
  lon: number;
}

export type ParsedKind = 'decimal' | 'dms' | 'google-maps' | 'osm' | 'apple-maps' | 'geo-uri' | 'plus-code' | 'plus-code-short';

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

/** Enlaces cortos: llevan a otra URL y resolverlos exige pedirle la página a Google/OSM/Apple, algo que una página estática no puede hacer (CORS). */
const SHORT_HOSTS = ['goo.gl', 'maps.app.goo.gl', 'g.co', 'app.goo.gl'];

export const SHORT_LINK_MESSAGE =
  'Ese es un enlace corto (como maps.app.goo.gl o goo.gl): no se pueden resolver desde esta página (el navegador no deja abrirlos). Abrilo en tu navegador, copiá la dirección larga de la barra (la que contiene «@» y números) y pegala acá, o pegá las coordenadas.';

function isShortLink(host: string, path: string): boolean {
  if (host === 'osm.org') return path.startsWith('/go/');
  if (host === 'maps.apple') return path.startsWith('/p/');
  return SHORT_HOSTS.includes(host);
}

const isGoogleHost = (h: string) => /(^|\.)google\.[a-z.]+$/.test(h);
const isOsmHost = (h: string) => h === 'openstreetmap.org' || h.endsWith('.openstreetmap.org') || h === 'osm.org';
const isAppleHost = (h: string) => h === 'maps.apple.com' || h === 'maps.apple';

const PAIR = String.raw`(${NUM})\s*,\s*\+?(${NUM})`;

function firstPair(text: string, res: RegExp[]): [number, number] | null {
  for (const re of res) {
    const m = re.exec(text);
    if (m) return [Number(m[1]), Number(m[2])];
  }
  return null;
}

function parseMapUrl(input: string): ParseOutcome | null {
  const looksUrl = /^https?:\/\//i.test(input) || /^(www\.)?(google\.[a-z.]+\/maps|maps\.google\.|goo\.gl|maps\.app\.goo\.gl|openstreetmap\.org|osm\.org|maps\.apple)/i.test(input);
  if (!looksUrl) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    return { status: 'error', code: 'unrecognized_url', message: 'No pude interpretar ese enlace.' };
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (isShortLink(host, url.pathname)) return { status: 'error', code: 'short_link', message: SHORT_LINK_MESSAGE };
  let decoded: string;
  try {
    decoded = decodeURIComponent(url.href.replace(/%2C/gi, ','));
  } catch {
    decoded = url.href;
  }
  const q = url.searchParams;

  if (isGoogleHost(host)) {
    const hit = firstPair(decoded, [
      new RegExp(`!3d(${NUM})!4d(${NUM})`),
      new RegExp(`@(${NUM}),(${NUM})`),
      new RegExp(`[?&](?:q|ll|query|center|destination|daddr|saddr|sll|viewpoint)=(?:loc:)?\\s*${PAIR}`),
      new RegExp(`/maps/(?:place|search|dir)/(?:[^/@]*/)*?${PAIR}(?:[/?&@]|$)`),
    ]);
    if (hit) return coords('google-maps', hit[0], hit[1]);
    return { status: 'error', code: 'unrecognized_url', message: 'El enlace de Google Maps no contiene coordenadas que pueda leer sin consultar a Google. Pegá las coordenadas o un enlace que tenga «@» y números.' };
  }

  if (isOsmHost(host)) {
    const mlat = q.get('mlat');
    const mlon = q.get('mlon');
    if (mlat !== null && mlon !== null && Number.isFinite(Number(mlat)) && Number.isFinite(Number(mlon))) return coords('osm', Number(mlat), Number(mlon));
    const m = new RegExp(`map=\\d+(?:\\.\\d+)?/(${NUM})/(${NUM})`).exec(decoded);
    if (m) return coords('osm', Number(m[1]), Number(m[2]));
    const route = firstPair(decoded, [new RegExp(`[?&](?:lat|y)=(${NUM}).*?[?&](?:lon|lng|x)=(${NUM})`)]);
    if (route) return coords('osm', route[0], route[1]);
    return { status: 'error', code: 'unrecognized_url', message: 'El enlace de OpenStreetMap no trae coordenadas (busco «#map=zoom/lat/lon» o «mlat/mlon»). Pegá las coordenadas.' };
  }

  if (isAppleHost(host)) {
    for (const key of ['ll', 'coordinate', 'sll', 'q', 'daddr']) {
      const v = q.get(key);
      const m = v ? new RegExp(`^\\s*${PAIR}\\s*$`).exec(v) : null;
      if (m) return coords('apple-maps', Number(m[1]), Number(m[2]));
    }
    return { status: 'error', code: 'unrecognized_url', message: 'El enlace de Apple Maps no trae coordenadas (busco «ll=», «coordinate=» o «q=» con números). Pegá las coordenadas.' };
  }

  return { status: 'error', code: 'unrecognized_url', message: 'Solo reconozco enlaces de Google Maps, OpenStreetMap y Apple Maps.' };
}

/** `geo:-25.28,-57.63` (URI que comparten las apps de Android). */
function parseGeoUri(input: string): ParseOutcome | null {
  const m = new RegExp(`^geo:\\s*(${NUM})\\s*,\\s*(${NUM})(?:[,;?].*)?$`, 'i').exec(input);
  return m ? coords('geo-uri', Number(m[1]), Number(m[2])) : null;
}

/** «lat: -25.28, lon: -57.63», «latitud -25.28 longitud -57.63», «-25.28°, -57.63°», «(-25.28, -57.63)». */
function parseLabelledDecimal(input: string): ParseOutcome | null {
  const cleaned = input.replace(/[()[\]]/g, ' ').replace(/[°º˚]/g, ' ').trim();
  const lab = new RegExp(String.raw`^(?:lat(?:itud)?|latitude)\s*[:=]?\s*(-?\d+(?:[.,]\d+)?)\s*[,;]?\s*(?:lon(?:g|gitud|gitude)?|lng)\s*[:=]?\s*(-?\d+(?:[.,]\d+)?)$`, 'i').exec(cleaned);
  if (lab) return coords('decimal', Number((lab[1] ?? '').replace(',', '.')), Number((lab[2] ?? '').replace(',', '.')));
  if (cleaned !== input.trim() || /[()[\]]/.test(input)) {
    const plain = parseDecimal(cleaned.replace(/\s+/g, ' '));
    if (plain) return plain;
  }
  return null;
}

/**
 * Hemisferios en cualquier posición, con o sin símbolos: «25 17 12 S, 57 38 49 W», «S 25° 17.2' W 57° 38.8'»,
 * «25.28 S 57.63 W», «S25.28 W57.63». Grados-minutos-segundos o grados-minutos decimales.
 */
function parseHemisphereCoords(input: string): ParseOutcome | null {
  const text = input.replace(/[º˚]/g, '°').replace(/[′’‘´]/g, "'").replace(/[″”“]/g, '"').replace(/''/g, '"');
  const letters = [...text.matchAll(/(?<![A-Za-zÀ-ÿ])([NSEWOnsewo])(?![A-Za-zÀ-ÿ])/g)];
  if (letters.length !== 2) return null;
  const [l1, l2] = letters as [RegExpMatchArray, RegExpMatchArray];
  const prefix = (l1.index ?? 0) < (text.search(/\d/) === -1 ? Infinity : text.search(/\d/));
  const segs: { hemi: string; nums: number[] }[] = [];
  const numsIn = (t: string) => [...t.matchAll(/\d+(?:[.,]\d+)?/g)].map((x) => Number((x[0] ?? '').replace(',', '.')));
  if (prefix) {
    segs.push({ hemi: (l1[1] ?? '').toUpperCase(), nums: numsIn(text.slice((l1.index ?? 0) + 1, l2.index ?? 0)) });
    segs.push({ hemi: (l2[1] ?? '').toUpperCase(), nums: numsIn(text.slice((l2.index ?? 0) + 1)) });
  } else {
    segs.push({ hemi: (l1[1] ?? '').toUpperCase(), nums: numsIn(text.slice(0, l1.index ?? 0)) });
    segs.push({ hemi: (l2[1] ?? '').toUpperCase(), nums: numsIn(text.slice((l1.index ?? 0) + 1, l2.index ?? 0)) });
  }
  if (segs.some((g) => g.nums.length < 1 || g.nums.length > 3)) return null;
  const conv = (g: { hemi: string; nums: number[] }) => {
    const [d = 0, mi = 0, se = 0] = g.nums;
    if (mi >= 60 || se >= 60) return null;
    const sign = g.hemi === 'S' || g.hemi === 'W' || g.hemi === 'O' ? -1 : 1;
    return { value: sign * (d + mi / 60 + se / 3600), axis: g.hemi === 'N' || g.hemi === 'S' ? ('lat' as const) : ('lon' as const) };
  };
  const a = conv(segs[0] as { hemi: string; nums: number[] });
  const b = conv(segs[1] as { hemi: string; nums: number[] });
  if (!a || !b) return { status: 'error', code: 'invalid_dms', message: 'En grados-minutos-segundos, los minutos y segundos deben ser menores a 60.' };
  if (a.axis === b.axis) return { status: 'error', code: 'invalid_dms', message: 'Hace falta un hemisferio de latitud (N/S) y uno de longitud (E/O/W).' };
  const lat = a.axis === 'lat' ? a.value : b.value;
  const lon = a.axis === 'lon' ? a.value : b.value;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return { status: 'error', code: 'out_of_range', message: 'Coordenadas fuera de rango: la latitud va hasta 90° y la longitud hasta 180°.' };
  return { status: 'coords', kind: 'dms', lat, lon, notes: isInParaguayBox(lat, lon) ? [] : ['El punto queda fuera de Paraguay.'] };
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
    parseGeoUri(input) ??
    parseMapUrl(input) ??
    parseDms(input) ??
    parseHemisphereCoords(input) ??
    parseDecimal(input) ??
    parseLabelledDecimal(input) ??
    parsePlusCode(input, reference) ?? { status: 'search', query: input }
  );
}
