import { describe, expect, it } from 'vitest';
import { OpenLocationCode } from 'open-location-code';
import { geolocationErrorMessage } from '@/lib/location/geolocation';
import { parseLocationInput, SHORT_LINK_MESSAGE } from '@/lib/location/parse';
import { parseLocationQuery, shareLocationUrl } from '@/lib/location/url';

// Punto genérico del centro de Asunción (no es una vivienda).
const LAT = -25.2867;
const LON = -57.647;

function ok(input: string, ref?: { lat: number; lon: number }) {
  const o = parseLocationInput(input, ref);
  if (o.status !== 'coords') throw new Error(`«${input}» → ${JSON.stringify(o)}`);
  return o;
}
const near = (input: string, lat = LAT, lon = LON, d = 3) => {
  const o = ok(input);
  expect(o.lat).toBeCloseTo(lat, d);
  expect(o.lon).toBeCloseTo(lon, d);
  return o;
};

describe('coordenadas decimales en formatos comunes', () => {
  it.each([
    '-25.2867, -57.647',
    '-25.2867,-57.647',
    '-25.2867 -57.647',
    '-25,2867 -57,647',
    '-25,2867; -57,647',
    '(-25.2867, -57.647)',
    '[-25.2867, -57.647]',
    '  -25.2867 ,  -57.647  ',
    'lat: -25.2867, lon: -57.647',
    'Latitud -25.2867 Longitud -57.647',
    'lat=-25.2867 lng=-57.647',
    '-25.2867°, -57.647°',
    '25.2867 S, 57.647 W',
    '25,2867 S 57,647 O',
    'S 25.2867 W 57.647',
    'S25.2867 W57.647',
    '57.647 W 25.2867 S',
    'geo:-25.2867,-57.647',
    'geo:-25.2867,-57.647?z=17',
  ])('%s', (s) => void near(s, LAT, LON, 4));
});

describe('grados, minutos y segundos', () => {
  const lat = -(25 + 17 / 60 + 12 / 3600);
  const lon = -(57 + 38 / 60 + 49 / 3600);
  it.each([
    `25°17'12"S 57°38'49"W`,
    `25° 17' 12" S, 57° 38' 49" W`,
    `25°17′12″S 57°38′49″O`,
    `25º17'12''S 57º38'49''W`,
    `S 25° 17' 12" W 57° 38' 49"`,
    `25 17 12 S, 57 38 49 W`,
    `25 17 12 S 57 38 49 O`,
    `57°38'49"W 25°17'12"S`,
  ])('%s', (s) => void near(s, lat, lon, 5));
  it('grados y minutos decimales', () => void near(`25°17.2'S 57°38.82'W`, -(25 + 17.2 / 60), -(57 + 38.82 / 60), 5));
  it('minutos ≥ 60 y dos latitudes son error', () => {
    expect(parseLocationInput('25 75 12 S 57 38 49 W')).toMatchObject({ status: 'error', code: 'invalid_dms' });
    expect(parseLocationInput('25 10 S 27 10 N')).toMatchObject({ status: 'error', code: 'invalid_dms' });
  });
});

describe('enlaces de Google Maps', () => {
  it.each([
    'https://www.google.com/maps/place/Asunci%C3%B3n/@-25.2867,-57.647,17z/data=!3m1!4b1',
    'https://www.google.com/maps/@-25.2867,-57.647,15z',
    'https://www.google.com/maps/place/-25.2867,-57.647',
    'https://www.google.com/maps/place/-25.2867,+-57.647/@-25.2867,-57.647,17z',
    'https://www.google.com/maps/search/-25.2867,+-57.647',
    'https://www.google.com/maps/search/?api=1&query=-25.2867%2C-57.647',
    'https://www.google.com/maps?q=-25.2867,-57.647',
    'https://www.google.com/maps?q=loc:-25.2867,-57.647',
    'https://maps.google.com/?q=-25.2867,-57.647&z=17',
    'https://maps.google.com/?ll=-25.2867,-57.647',
    'https://www.google.com.py/maps/@-25.2867,-57.647,13z',
    'https://www.google.com/maps/dir/?api=1&destination=-25.2867,-57.647',
    'https://www.google.com/maps/place/X/data=!4m6!3m5!1s0x0:0x1!8m2!3d-25.2867!4d-57.647',
    'google.com/maps/@-25.2867,-57.647,15z',
  ])('%s', (u) => {
    const o = near(u, LAT, LON, 4);
    expect(o.kind).toBe('google-maps');
  });
  it('!3d!4d (el pin) gana sobre @ (el centro de la vista)', () => {
    const o = ok('https://www.google.com/maps/place/X/@-25.0,-57.0,15z/data=!3d-27.33!4d-55.867');
    expect(o.lat).toBeCloseTo(-27.33, 4);
  });
});

describe('OpenStreetMap y Apple Maps', () => {
  it.each([
    'https://www.openstreetmap.org/#map=17/-25.2867/-57.647',
    'https://www.openstreetmap.org/?mlat=-25.2867&mlon=-57.647#map=15/-25.2867/-57.647',
    'https://openstreetmap.org/?mlat=-25.2867&mlon=-57.647',
    'https://osm.org/#map=16/-25.2867/-57.647',
  ])('OSM %s', (u) => expect(near(u, LAT, LON, 4).kind).toBe('osm'));
  it.each([
    'https://maps.apple.com/?ll=-25.2867,-57.647',
    'https://maps.apple.com/?ll=-25.2867%2C-57.647&q=Casa',
    'https://maps.apple.com/?coordinate=-25.2867,-57.647&name=X',
    'https://maps.apple.com/?q=-25.2867,-57.647',
    'https://maps.apple.com/?sll=-25.2867,-57.647&z=10',
  ])('Apple %s', (u) => expect(near(u, LAT, LON, 4).kind).toBe('apple-maps'));
  it('sin coordenadas: explica qué falta', () => {
    expect(parseLocationInput('https://www.openstreetmap.org/node/123')).toMatchObject({ status: 'error', code: 'unrecognized_url' });
    expect(parseLocationInput('https://maps.apple.com/?q=Asuncion')).toMatchObject({ status: 'error', code: 'unrecognized_url' });
  });
});

describe('enlaces cortos: se detectan y se explica qué hacer', () => {
  it.each([
    'https://maps.app.goo.gl/AbCdEf123',
    'https://goo.gl/maps/AbCdEf123',
    'maps.app.goo.gl/AbCdEf123',
    'https://g.co/kgs/abc',
    'https://osm.org/go/Xyz123--',
    'https://maps.apple/p/AbCdEf',
  ])('%s', (u) => {
    const o = parseLocationInput(u);
    expect(o).toMatchObject({ status: 'error', code: 'short_link' });
    if (o.status === 'error') expect(o.message).toBe(SHORT_LINK_MESSAGE);
  });
  it('el mensaje pide pegar el enlace largo o las coordenadas', () => {
    expect(SHORT_LINK_MESSAGE).toMatch(/enlace corto/);
    expect(SHORT_LINK_MESSAGE).toMatch(/dirección larga/);
    expect(SHORT_LINK_MESSAGE).toMatch(/coordenadas/);
  });
});

describe('Plus Codes', () => {
  const olc = new OpenLocationCode();
  const full = olc.encode(LAT, LON, 10);
  it('completo (también en minúsculas)', () => {
    near(full, LAT, LON, 3);
    near(full.toLowerCase(), LAT, LON, 3);
  });
  it('corto + referencia del mapa', () => {
    const o = ok(full.slice(4), { lat: -25.3, lon: -57.6 });
    expect(o.kind).toBe('plus-code-short');
    expect(o.lat).toBeCloseTo(LAT, 3);
  });
  it('corto con localidad: se avisa que se usa la referencia del mapa', () => {
    expect(ok(`${full.slice(4)} Asunción, Paraguay`, { lat: -25.3, lon: -57.6 }).notes.join(' ')).toMatch(/Se ignoró la localidad/);
  });
});

describe('orden invertido, rangos y texto libre', () => {
  it('sugiere (nunca invierte en silencio)', () => {
    expect(parseLocationInput('-57.647, -25.2867').status).toBe('swapped');
  });
  it('fuera de rango', () => {
    expect(parseLocationInput('95, -57')).toMatchObject({ status: 'error', code: 'out_of_range' });
    expect(parseLocationInput('25 17 12 N 200 38 49 W')).toMatchObject({ status: 'error', code: 'out_of_range' });
  });
  it('una dirección va a búsqueda; una calle con N/S no se confunde con grados', () => {
    expect(parseLocationInput('Avenida Mariscal López 1234')).toMatchObject({ status: 'search' });
    expect(parseLocationInput('Ruta 2 km 15 Capiatá')).toMatchObject({ status: 'search' });
  });
  it('fuera de Paraguay avisa', () => {
    expect(ok('40.4168, -3.7038').notes.join(' ')).toMatch(/fuera de Paraguay/);
  });
});

describe('mismos parámetros de URL en todas las pantallas', () => {
  it('lee ?lat=&lon= y descarta lo inválido', () => {
    expect(parseLocationQuery('?lat=-25.28&lon=-57.63&x=1')).toEqual({ lat: -25.28, lon: -57.63 });
    expect(parseLocationQuery('?lat=-25,28&lon=-57,63')).toEqual({ lat: -25.28, lon: -57.63 });
    expect(parseLocationQuery('?lat=100&lon=1')).toBeNull();
    expect(parseLocationQuery('?lat=-25')).toBeNull();
  });
  it('arma el enlace para compartir conservando los demás parámetros', () => {
    expect(shareLocationUrl('https://x.test', '/pf/escenarios/', '?fuente=ultimo&lat=1&lon=2', { lat: -25.28, lon: -57.63 })).toBe(
      'https://x.test/pf/escenarios/?fuente=ultimo&lat=-25.28000&lon=-57.63000',
    );
  });
});

describe('«Usar mi ubicación»: errores claros', () => {
  it('permiso denegado, sin señal, tiempo agotado y página no segura', () => {
    expect(geolocationErrorMessage(1, true)).toMatch(/No diste permiso/);
    expect(geolocationErrorMessage(2, true)).toMatch(/no pudo determinar/);
    expect(geolocationErrorMessage(3, true)).toMatch(/demasiado/);
    expect(geolocationErrorMessage(1, false)).toMatch(/https/);
    expect(geolocationErrorMessage(99, true)).toMatch(/No pudimos/);
  });
});
