import { describe, expect, it } from 'vitest';
import type { FloodCorridor, FloodZones, ScenarioManifest } from '@/lib/contracts';
import { floodZonesSchema, scenarioManifestSchema } from '@/lib/schemas';
import { classifyPlain, riverSourceTag } from '@/lib/citizen/simple';
import { lutAt } from '@/lib/scenarios/waterParams';
import { buildAreas, cityWarning, corridorWarning, coveredText, resolveArea, shareWarning, zoneWarning, zonesShown } from '@/lib/zones/areas';
import { paranaAsRiver, paranaBand, paranaRiverFor, paranaZ, type ParanaSeries } from '@/lib/zones/parana';
import { areaWaterParams } from '@/lib/zones/water';
import { roadsInView, zonesInView } from '@/lib/zones/waterZones';
import { readFileSync } from 'node:fs';

const published = (p: string) => JSON.parse(readFileSync(new URL(`../../../data/published/v1/${p}`, import.meta.url), 'utf8')) as unknown;
const manifest = scenarioManifestSchema.parse(published('scenarios/manifest.json')) as ScenarioManifest;
const zones = floodZonesSchema.parse(published('scenarios/zones.json')) as FloodZones;

const tramo = (id: string, name: string, river: 'paraguay' | 'parana', bbox: [number, number, number, number], reservoir = false) => ({
  id, name, river, axis: river === 'parana' ? ('lon' as const) : ('lat' as const), reservoir, bbox, width: 10, height: 10, nodata: -9999,
  file: { path: `scenarios/corridor-${id}.tif`, sha256: 'x', bytes: 1 }, dem_source: { path: `dem/corridor-${id}.tif`, sha256: 'x', bytes: 1 },
  calibration_bias_m: river === 'parana' ? 0 : -1, calibration_fitted: false, passes: [],
});
/** Corredor sintético: dos escalas del Paraná y el embalse. */
const corridor: FloodCorridor = {
  dataset: 'flood-corridor', version: '1', generated_at: '2026-12-24T00:00:00Z', notice: '', license: '', attribution: '', resolution_m: 90, split_lon: -56.72,
  confluence: { lat: -27.3, lon: -58.6 },
  tramos: [
    tramo('py-vallemi', 'Vallemí – Concepción', 'paraguay', [-58.2, -23.4, -57.4, -22.1]),
    tramo('py-pilar', 'Pilar – confluencia', 'paraguay', [-58.7, -27.33, -58.1, -26.9]),
    tramo('pr-confluencia', 'Confluencia – Itá Pirú', 'parana', [-58.65, -27.5, -57.9, -27.1]),
    tramo('pr-embalse', 'Embalse de Yacyretá – Encarnación', 'parana', [-56.72, -27.5, -55.55, -27.1], true),
  ],
  parana: {
    stations: [
      { id: 'ina-19', name: 'Corrientes', lon: -58.8, lat: -27.46, zero_msnm: 42, zero_sigma_m: 0.6, source: '', source_url: 'https://x' },
      { id: 'ina-15', name: 'Ituzaingó', lon: -56.7, lat: -27.58, zero_msnm: 57, zero_sigma_m: 0.8, source: '', source_url: 'https://x' },
    ],
    reservoir: { station_id: 'ina-14', name: 'Posadas', official_level_m: 83, official_source_url: 'https://x', water_dem_m: 80, median_level_m: 10, zero_msnm: 70, zero_sigma_m: 1 },
    rise_quantiles: { 'ina-19': { '2': [-0.2, 0.5] }, 'ina-15': { '2': [-0.3, 0.6] }, 'ina-14': { '2': [-0.1, 0.1] } },
  },
  sin_mapa: [],
};
const series: ParanaSeries = {
  'ina-19': new Map([['2026-12-15', 7], ['2026-12-22', 8]]),
  'ina-15': new Map([['2026-12-15', 4], ['2026-12-22', 4.7]]),
  'ina-14': new Map([['2026-12-15', 10], ['2026-12-22', 10]]),
};
const TODAY = '2026-12-22';

describe('río Paraná del corredor (S31)', () => {
  it('hoy usa la lectura y en el futuro la sostiene con la banda de cambios', () => {
    const now = paranaRiverFor(corridor, series, TODAY, TODAY);
    const later = paranaRiverFor(corridor, series, '2026-12-24', TODAY);
    if (!now.ok || !later.ok) throw new Error('sin río');
    expect(now.kind).toBe('medido');
    expect(later.kind).toBe('sostenido');
    expect(later.levels['ina-19']).toEqual({ central: 8, low: 7.8, high: 8.5 });
    const pess = paranaRiverFor(corridor, series, '2026-12-24', TODAY, 'pesimista');
    const ritmo = paranaRiverFor(corridor, series, '2026-12-24', TODAY, 'ritmo');
    if (!pess.ok || !ritmo.ok) throw new Error('sin río');
    expect(pess.levels['ina-19']?.central).toBe(8.5);
    expect(ritmo.levels['ina-19']?.central).toBeCloseTo(8 + (2 * 1) / 7);
  });
  it('más allá de 2 semanas no inventa', () => {
    expect(paranaRiverFor(corridor, series, '2027-02-01', TODAY).ok).toBe(false);
  });
  it('la cota sale del cero oficial, por longitud; el embalse es plano', () => {
    const r = paranaRiverFor(corridor, series, TODAY, TODAY);
    if (!r.ok) throw new Error('sin río');
    expect(paranaZ(corridor, r, -59, 'central', false)).toBe(50);
    expect(paranaZ(corridor, r, -57.75, 'central', false)).toBeCloseTo((50 + 61.7) / 2);
    expect(paranaZ(corridor, r, -55.9, 'central', true)).toBe(80);
    const b = paranaBand(corridor, r, -59, -1, 2.5, false);
    expect(b).toEqual({ central: 50, low: 47.5, high: 52.5 }); // S33: el desvío −1 no se aplica
    // Verde solo si el terreno supera el ámbar en más de 1 m
    expect(classifyPlain(53.4, b)).toBe('near');
    expect(classifyPlain(53.6, b)).toBe('safe');
  });
  it('se presenta como río propio, sin pronóstico', () => {
    const rv = paranaAsRiver(corridor, paranaRiverFor(corridor, series, '2026-12-24', TODAY), -58.5, false);
    if (!rv.ok) throw new Error('sin río');
    expect(rv.sentence).toContain('Corrientes');
    expect(rv.sourceText).toContain('no hay pronóstico');
    expect(riverSourceTag(rv)).toContain('sin pronóstico');
  });
});

describe('áreas del corredor (S31)', () => {
  const areas = buildAreas(manifest, zones, true, corridor);
  it('el texto de cobertura sale de lo publicado', () => {
    expect(coveredText(areas)).toBe('Gran Asunción, Limpio, Villeta, Concepción, Alberdi y Pilar, y una franja gruesa a lo largo del río Paraguay (Vallemí – confluencia) y del río Paraná (Confluencia – Encarnación)');
  });
  it('un punto del corredor toma el tramo que tiene dato; si ninguno lo tiene, es «sin mapa»', async () => {
    const hit = await resolveArea(areas, -27.2, -58.62, async (a) => (a.id === 'pr-confluencia' ? 50 : null));
    expect(hit?.area.id).toBe('pr-confluencia');
    expect(await resolveArea(areas, -27.2, -58.62, async () => null)).toBeNull();
    expect((await resolveArea(areas, -25.28, -57.63, async () => null))?.area.id).toBe('piloto');
  });
  it('cada área lleva su aclaración', () => {
    const city = areas.filter((a) => a.zone?.very_uncertain);
    expect(cityWarning(city)).toContain('es probable que el mapa pinte agua de más');
    expect(cityWarning(city)).toContain('cota baja');
    const dam = areas.filter((a) => a.reservoir);
    expect(corridorWarning(dam)).toContain('Yacyretá');
    expect(zoneWarning(zonesShown(areas, null, [{ lat: -27.33, lon: -55.9 }]))).toContain('gruesa e incierta');
    expect(shareWarning(city)).toContain('muy incierta');
    expect(shareWarning([])).toBeNull();
  });
  it('centrado y acercado en el piloto no descarga tramos; al alejarse sí', () => {
    const pilot = areas[0]!.manifest.bbox;
    const view = (zoom: number) => ({ west: -58.0, south: -25.6, east: -57.1, north: -24.9, zoom });
    const big = buildAreas(manifest, zones, true, { ...corridor, tramos: [tramo('py-asuncion', 'a – b', 'paraguay', [-58.0, -26.0, -57.0, -25.0])] });
    expect(zonesInView(big.slice(1), view(9.5), pilot)).not.toContain('py-asuncion');
    expect(zonesInView(big.slice(1), view(8.5), pilot)).toContain('py-asuncion');
  });
  it('la leyenda de calles solo va donde hay calles', () => {
    const pilot = manifest.bbox;
    expect(roadsInView(pilot, { west: -57.6, south: -25.3, east: -57.5, north: -25.2, zoom: 13 })).toEqual({ hasRoads: true, mixed: false });
    expect(roadsInView(pilot, { west: -57.62, south: -25.55, east: -57.52, north: -25.46, zoom: 13 }).hasRoads).toBe(false);
    expect(roadsInView(pilot, { west: -58, south: -25.6, east: -57, north: -25, zoom: 9 })).toEqual({ hasRoads: true, mixed: true });
  });
  it('el Paraná pinta por longitud', () => {
    const area = areas.find((a) => a.id === 'pr-confluencia')!;
    const ctx = { corridor, river: paranaRiverFor(corridor, series, TODAY, TODAY) };
    const p = areaWaterParams(area, null, null, ctx, null, { showWorst: true, showToday: false, depth: false });
    expect(p.axis).toBe('lon');
    const at = lutAt(p as Parameters<typeof lutAt>[0], -58.0);
    expect(at.central).toBeGreaterThan(50);
    expect(at.worst - at.central).toBeCloseTo(2.5, 1);
  });
});
