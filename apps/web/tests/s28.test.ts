import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { FloodZone, FloodZones, PoiData, ScenarioManifest } from '@/lib/contracts';
import { clickedPoi, poiFeatures } from '@/lib/poi/layer';
import { normalize, searchPoi } from '@/lib/poi/search';
import { floodZonesSchema, poiSchema, scenarioManifestSchema } from '@/lib/schemas';
import { areaAtPoint, buildAreas, coveredText, lastStationLevel, protectionSentences, zoneWarning, zonesShown } from '@/lib/zones/areas';
import { zonesInView } from '@/lib/zones/waterZones';

const published = (p: string) => JSON.parse(readFileSync(new URL(`../../../data/published/v1/${p}`, import.meta.url), 'utf8')) as unknown;
const manifest = scenarioManifestSchema.parse(published('scenarios/manifest.json')) as ScenarioManifest;
const zones = floodZonesSchema.parse(published('scenarios/zones.json')) as FloodZones;
/** Zona sintética: prueba el mecanismo sin depender de lo publicado. */
const zone: FloodZone = {
  id: 'concepcion', name: 'Concepción', station_id: 'dmh-2000086134', station_name: 'Concepción', station_zero_msnm: 65.35, station_zero_sigma_m: 1.2,
  bbox: [-57.5, -23.46, -57.38, -23.35], width: 432, height: 396, nodata: -9999,
  file: { path: 'scenarios/connect-level-concepcion.tif', sha256: 'x', bytes: 1 }, dem_source: { path: 'dem/fabdem-concepcion.tif', sha256: 'x' },
  calibration_bias_m: -1.62, note: '', protection: null, defenses: [],
};
const poi = poiSchema.parse(published('poi/places.json')) as PoiData;

const sample: PoiData = {
  ...poi,
  categories: [{ id: 'supermercado', label: 'Supermercado o despensa' }, { id: 'salud', label: 'Hospital o centro de salud' }],
  localities: ['Centro, Limpio', 'Sajonia, Asunción'],
  points: [
    ['Biggie Express', 0, -57.49, -25.16, 0, ''],
    ['Biggie', 0, -57.64, -25.29, 1, ''],
    ['Hospital de Clínicas', 1, -57.5, -25.33, -1, ''],
  ],
};

describe('búsqueda de lugares de referencia', () => {
  it('ignora acentos y mayúsculas', () => {
    expect(normalize('  Clínicas, ÑANDUTÍ ')).toBe('clinicas nanduti');
    expect(searchPoi(sample, 'hospital de clinicas')[0]?.name).toBe('Hospital de Clínicas');
  });
  it('combina nombre y localidad, y pone primero el nombre más corto', () => {
    expect(searchPoi(sample, 'Biggie Limpio').map((r) => r.name)).toEqual(['Biggie Express']);
    expect(searchPoi(sample, 'biggie').map((r) => r.name)).toEqual(['Biggie', 'Biggie Express']);
  });
  it('no responde con menos de 3 letras ni inventa coincidencias', () => {
    expect(searchPoi(sample, 'bi')).toEqual([]);
    expect(searchPoi(sample, 'zzzzz')).toEqual([]);
  });
  it('encuentra cadenas en los datos publicados', () => {
    expect(searchPoi(poi, 'biggie').length).toBeGreaterThan(0);
    expect(poiFeatures(poi).features).toHaveLength(poi.points.length);
  });
  it('el clic sobre un lugar no se toma como punto del mapa', () => {
    expect(clickedPoi({ getLayer: () => undefined, queryRenderedFeatures: () => [1] }, {})).toBe(false);
    expect(clickedPoi({ getLayer: () => ({}), queryRenderedFeatures: () => [1] }, {})).toBe(true);
  });
});

describe('zonas del corredor', () => {
  const areas = buildAreas(manifest, { ...zones, zones: [zone] });
  it('publica Villeta, Concepción, Alberdi y Pilar y el texto de cobertura sale de ahí', () => {
    expect(zones.zones.map((z) => z.id)).toEqual(['villeta', 'concepcion', 'alberdi', 'pilar']);
    const live = buildAreas(manifest, zones);
    expect(coveredText(live)).toBe('Gran Asunción, Limpio, Villeta, Concepción, Alberdi y Pilar');
    expect(areaAtPoint(live, -25.5096, -57.561)?.id).toBe('villeta');
    expect(zoneWarning(zonesShown(live, null, [{ lat: -25.5096, lon: -57.561 }]))).toContain('Estimación más incierta en Villeta');
    expect(zoneWarning(zonesShown(live, null, [{ lat: -25.28, lon: -57.63 }]))).toBeNull();
    for (const [lat, lon, id] of [[-23.4, -57.44, 'concepcion'], [-26.18, -58.14, 'alberdi'], [-26.86, -58.3, 'pilar']] as const) {
      expect(areaAtPoint(live, lat, lon)?.id).toBe(id);
      expect(zoneWarning(zonesShown(live, null, [{ lat, lon }]))).toContain('es probable que el mapa pinte agua de más');
    }
    expect(areaAtPoint(live, -25.28, -57.63)?.zone).toBeNull();
  });
  it('una zona con mapa se elige según dónde está el lugar; afuera no hay mapa', () => {
    expect(areaAtPoint(areas, -25.28, -57.63)?.zone).toBeNull();
    expect(areaAtPoint(areas, -23.4, -57.44)?.id).toBe('concepcion');
    expect(areaAtPoint(areas, -25.5, -54.6)).toBeNull();
  });
  it('sin perfil del río o sin zonas publicadas solo queda el piloto', () => {
    expect(buildAreas(manifest, { ...zones, zones: [zone] }, false)).toHaveLength(1);
    expect(buildAreas(manifest, null)).toHaveLength(1);
  });
  it('cada zona tiene su grilla y su raster', () => {
    for (const a of areas.slice(1)) {
      expect(a.manifest.file.path).toContain(a.id);
      expect(a.manifest.width).toBe(a.zone?.width);
    }
  });
  it('solo descarga zonas visibles y desde cierto zoom', () => {
    const view = { west: -57.6, south: -23.5, east: -57.3, north: -23.3 };
    expect(zonesInView(areas.slice(1), { ...view, zoom: 11 })).toEqual(['concepcion']);
    expect(zonesInView(areas.slice(1), { ...view, zoom: 5 })).toEqual([]);
  });
  it('avisa cuando la última lectura ya supera la defensa', () => {
    expect(protectionSentences(6.1, 'Pilar', { value: 8.8 }).warning).toContain('ya supera');
    expect(protectionSentences(6.1, 'Pilar', { value: 4 }).warning).toBeNull();
    expect(protectionSentences(6.1, 'Pilar', null).main).toContain('~6,1 m');
  });
  it('toma la última lectura no vacía de una estación', () => {
    const profile = { recent: { from: '2026-01-01', dates: ['2026-01-01', '2026-01-02'], levels: { a: [3, null] } } };
    expect(lastStationLevel(profile as never, 'a')).toEqual({ date: '2026-01-01', value: 3 });
    expect(lastStationLevel(profile as never, 'b')).toBeNull();
  });
});
