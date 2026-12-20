import { describe, expect, it } from 'vitest';
import type { Station } from '@/lib/contracts';
import {
  anuarioYears,
  countByQuality,
  countWithoutLocation,
  formatYearRanges,
  nearestLocated,
  sortStations,
} from '@/lib/stations';

function st(id: string, name: string, river: string | null, loc: [number, number] | null): Station {
  return {
    id,
    source_id: 'test',
    source_station_code: id,
    name,
    river,
    location: loc ? { lat: loc[0], lon: loc[1], precision: 'source', note: 'sintética' } : null,
    unit: 'm',
    gauge_zero_elevation: null,
    vertical_datum: null,
    latest: null,
    freshness: { status: 'never', last_success_at: null, last_attempt_at: null },
  };
}

const A = st('a', 'Estación A', 'Río Z', [-25.3, -57.6]);
const B = st('b', 'Estación B', 'Río Z', [-27.3, -55.9]);
// sin ubicación pero geográficamente "encima" del punto consultado: no debe ganar
const NOLOC = st('n', 'Sin ubicación', 'Río Z', null);

describe('estaciones sin ubicación', () => {
  it('no participan de «estación más cercana»', () => {
    const r = nearestLocated([NOLOC, A, B], -27.3, -55.9);
    expect(r?.station.id).toBe('b');
    expect(r?.meters).toBeLessThan(1);
    expect(nearestLocated([NOLOC], -25, -57)).toBeNull();
    expect(nearestLocated([], -25, -57)).toBeNull();
  });
  it('se cuentan para la nota del mapa', () => {
    expect(countWithoutLocation([A, B, NOLOC, st('m', 'M', null, null)])).toBe(2);
    expect(countWithoutLocation([A])).toBe(0);
  });
});

describe('orden de la tabla de estaciones', () => {
  it('por río y nombre (español), río sin dato al final', () => {
    const rows = sortStations([
      st('4', 'Zeta', null, null),
      st('3', 'Ñandú', 'Paraná', null),
      st('2', 'Álamo', 'Paraná', null),
      st('1', 'Pilar', 'Paraguay', null),
    ]);
    expect(rows.map((r) => r.id)).toEqual(['1', '2', '3', '4']);
  });
  it('no muta la lista original', () => {
    const input = [B, A];
    sortStations(input);
    expect(input[0]).toBe(B);
  });
});

describe('años de anuario y calidad', () => {
  const obs = (source_dataset: string, quality: 'raw' | 'suspect' | 'estimated' = 'raw') => ({
    date: '2023-01-01',
    value: 1,
    quality,
    source_dataset,
    raw_value: '1',
    first_seen_at: '2026-12-20T00:00:00Z',
  });
  it('detecta los años por source_dataset y los colapsa en rangos', () => {
    const years = anuarioYears({
      observations: [
        obs('dmh-anuario-hidrologico-2025'),
        obs('dmh-anuario-hidrologico-2021'),
        obs('dmh-anuario-hidrologico-2022'),
        obs('dmh-nivel-rio-convencional'),
        obs('dmh-anuario-hidrologico-2021'),
      ],
    });
    expect(years).toEqual([2021, 2022, 2025]);
    expect(formatYearRanges(years)).toBe('2021–2022, 2025');
    expect(formatYearRanges([])).toBe('');
    expect(formatYearRanges([2024])).toBe('2024');
  });
  it('cuenta observaciones por calidad', () => {
    expect(countByQuality({ observations: [obs('x'), obs('x', 'suspect'), obs('x', 'estimated'), obs('x', 'suspect')] })).toEqual({
      raw: 1,
      suspect: 2,
      estimated: 1,
    });
  });
});
