import { describe, expect, it } from 'vitest';
import { OpenLocationCode } from 'open-location-code';
import { parseLocationInput } from '@/lib/location/parse';

// Coordenadas genéricas: centro de Asunción y Encarnación.
const ASU = { lat: -25.2867, lon: -57.647 };
const ENC = { lat: -27.33, lon: -55.867 };

function coordsOf(input: string, ref?: { lat: number; lon: number }) {
  const out = parseLocationInput(input, ref);
  if (out.status !== 'coords') throw new Error(`esperaba coords, obtuve ${JSON.stringify(out)}`);
  return out;
}

describe('decimal', () => {
  it('lat, lon', () => {
    const o = coordsOf('-25.2867, -57.647');
    expect(o.kind).toBe('decimal');
    expect(o.lat).toBeCloseTo(ASU.lat, 4);
    expect(o.lon).toBeCloseTo(ASU.lon, 4);
  });
  it('separado por espacio y con coma decimal', () => {
    const o = coordsOf('-27,33 -55,867');
    expect(o.lat).toBeCloseTo(ENC.lat, 4);
    expect(o.lon).toBeCloseTo(ENC.lon, 4);
  });
  it('rechaza rangos inválidos', () => {
    const o = parseLocationInput('95, -57');
    expect(o).toMatchObject({ status: 'error', code: 'out_of_range' });
  });
  it('sugiere invertir, sin invertir en silencio', () => {
    const o = parseLocationInput('-57.647, -25.2867');
    expect(o.status).toBe('swapped');
    if (o.status === 'swapped') {
      expect(o.lat).toBeCloseTo(-57.647, 3);
      expect(o.suggestion.lat).toBeCloseTo(-25.2867, 4);
      expect(o.suggestion.lon).toBeCloseTo(-57.647, 3);
    }
  });
  it('avisa si el punto está fuera de Paraguay', () => {
    expect(coordsOf('40.4, -3.7').notes.join(' ')).toMatch(/fuera de Paraguay/);
  });
});

describe('DMS', () => {
  it('25°08\'40.1"S 57°29\'58.4"W', () => {
    const o = coordsOf('25°08\'40.1"S 57°29\'58.4"W');
    expect(o.kind).toBe('dms');
    expect(o.lat).toBeCloseTo(-(25 + 8 / 60 + 40.1 / 3600), 6);
    expect(o.lon).toBeCloseTo(-(57 + 29 / 60 + 58.4 / 3600), 6);
  });
  it('acepta hemisferio O y orden lon-lat', () => {
    const o = coordsOf('57°30\'O 25°10\'S');
    expect(o.lat).toBeCloseTo(-25.1667, 3);
    expect(o.lon).toBeCloseTo(-57.5, 3);
  });
  it('grados decimales con hemisferio', () => {
    expect(coordsOf('25.5°S 57.5°W').lat).toBeCloseTo(-25.5, 6);
  });
  it('minutos >= 60 es error', () => {
    expect(parseLocationInput('25°75\'S 57°10\'W')).toMatchObject({ status: 'error', code: 'invalid_dms' });
  });
  it('dos latitudes es error', () => {
    expect(parseLocationInput('25°10\'S 27°10\'N')).toMatchObject({ status: 'error', code: 'invalid_dms' });
  });
});

describe('Google Maps', () => {
  it('@lat,lon', () => {
    const o = coordsOf('https://www.google.com/maps/place/Asunci%C3%B3n/@-25.2867,-57.647,12z/data=abc');
    expect(o.kind).toBe('google-maps');
    expect(o.lat).toBeCloseTo(-25.2867, 4);
  });
  it('!3d!4d tiene prioridad sobre @', () => {
    const o = coordsOf('https://www.google.com/maps/place/X/@-25.0,-57.0,15z/data=!3d-27.33!4d-55.867');
    expect(o.lat).toBeCloseTo(-27.33, 4);
    expect(o.lon).toBeCloseTo(-55.867, 4);
  });
  it('?q=lat,lon y ?ll=', () => {
    expect(coordsOf('https://maps.google.com/?q=-25.2867,-57.647').lon).toBeCloseTo(-57.647, 4);
    expect(coordsOf('https://maps.google.com/maps?ll=-27.33,-55.867&z=10').lat).toBeCloseTo(-27.33, 4);
    expect(coordsOf('https://www.google.com/maps?q=-25.2867%2C-57.647').lat).toBeCloseTo(-25.2867, 4);
  });
  it('enlaces cortos no se resuelven y se explica', () => {
    const o = parseLocationInput('https://maps.app.goo.gl/AbCdEf123');
    expect(o).toMatchObject({ status: 'error', code: 'short_link' });
    expect(o.status === 'error' && o.message).toMatch(/no se pueden resolver/);
  });
  it('URL sin coordenadas es error', () => {
    expect(parseLocationInput('https://www.google.com/maps/place/Asuncion')).toMatchObject({ code: 'unrecognized_url' });
  });
  it('URL ajena es error', () => {
    expect(parseLocationInput('https://example.org/x')).toMatchObject({ code: 'unrecognized_url' });
  });
});

describe('Plus Code', () => {
  const olc = new OpenLocationCode();
  const full = olc.encode(ASU.lat, ASU.lon, 10);

  it('completo', () => {
    const o = coordsOf(full);
    expect(o.kind).toBe('plus-code');
    expect(o.lat).toBeCloseTo(ASU.lat, 3);
    expect(o.lon).toBeCloseTo(ASU.lon, 3);
  });
  it('corto con referencia del mapa', () => {
    const short = full.slice(4);
    const o = coordsOf(short, { lat: -25.3, lon: -57.6 });
    expect(o.kind).toBe('plus-code-short');
    expect(o.lat).toBeCloseTo(ASU.lat, 3);
    expect(o.notes.join(' ')).toContain(full);
    expect(o.notes.join(' ')).toMatch(/centro actual del mapa/);
  });
  it('corto con localidad ignora la localidad e informa', () => {
    const o = coordsOf(`${full.slice(4)} Asunción`, { lat: -25.3, lon: -57.6 });
    expect(o.notes.join(' ')).toMatch(/Se ignoró la localidad/);
  });
  it('corto sin referencia pide referencia', () => {
    expect(parseLocationInput(full.slice(4))).toMatchObject({ status: 'error', code: 'needs_reference' });
  });
  it('inválido', () => {
    expect(parseLocationInput('2222+')).toMatchObject({ status: 'error' });
  });
});

describe('texto libre y vacío', () => {
  it('va a búsqueda', () => {
    expect(parseLocationInput('  Encarnación centro ')).toEqual({ status: 'search', query: 'Encarnación centro' });
  });
  it('vacío es error', () => {
    expect(parseLocationInput('   ')).toMatchObject({ status: 'error', code: 'empty' });
  });
});
