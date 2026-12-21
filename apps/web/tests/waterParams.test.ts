import { describe, expect, it } from 'vitest';
import type { ScenarioGauge } from '@/lib/contracts';
import { levelsAtPlace, mapWaterParams, paintClassAt } from '@/lib/scenarios/waterParams';
import { waterBand } from '@/lib/scenarios/model';

const gauge: ScenarioGauge = {
  station_id: 'x', zero_msnm: 54.04, zero_datum: 'local', dem_datum: 'EGM2008', datum_uncertainty_m: 1, dem_uncertainty_m: 2,
  vertical_uncertainty_m: 2.5, slope_cm_per_km: { min: 0, max: 3 }, port: { lat: -25.276, lon: -57.64 },
  source_url: 'x', accessed_on: '2026-12-20', verification: {}, distance_assumption: 'x',
};
const level = { central: 8.26, low: 7.9, high: 8.6 };

describe('qué agua se dibuja (azul = nivel central; ámbar = peor caso opcional)', () => {
  const p = (showWorst: boolean) => ({ ...mapWaterParams(gauge, level, { showWorst, showToday: true, todayLevel: 8.26 }) }) as Required<ReturnType<typeof mapWaterParams>>;
  it('el azul usa el nivel central sin restarle ni sumarle la incertidumbre vertical', () => {
    expect(p(false).central0).toBeCloseTo(54.04 + 8.26, 9);
    expect(p(false).worst0).toBeCloseTo(54.04 + 8.6 + 2.5, 9);
    expect(p(false).sMid).toBeCloseTo(0.015, 9);
  });
  it('una celda que se conecta justo al nivel central es azul; apenas arriba no pinta nada si el peor caso está apagado', () => {
    const lat = -25.276;
    expect(paintClassAt(62.3, lat, p(false))).toBe('water');
    expect(paintClassAt(62.31, lat, p(false))).toBe('dry');
    expect(paintClassAt(62.31, lat, p(true))).toBe('worst');
    expect(paintClassAt(66, lat, p(true))).toBe('dry');
  });
  it('la pendiente hace que el agua suba hacia el norte (aguas arriba) con la media; el ámbar usa la máxima', () => {
    const north = -25.176; // ≈ 11,1 km al norte del puerto
    const d = 11.119;
    expect(paintClassAt(62.3 + 0.015 * d - 0.001, north, p(false))).toBe('water');
    expect(paintClassAt(62.3 + 0.015 * d + 0.01, north, p(false))).toBe('dry');
    expect(paintClassAt(54.04 + 8.6 + 2.5 + 0.03 * d - 0.001, north, p(true))).not.toBe('dry');
  });
  it('el mapa y el texto de un lugar usan exactamente las mismas cotas', () => {
    for (const lat of [-25.4, -25.276, -25.1]) {
      const b = waterBand(gauge, level, lat);
      const l = levelsAtPlace(gauge, level, lat);
      expect(l).toEqual({ central: b.central, worst: b.high });
      const params = p(true);
      expect(paintClassAt(b.central, lat, params)).toBe('water');
      expect(paintClassAt(b.central + 0.001, lat, params)).toBe('worst');
      expect(paintClassAt(b.high + 0.001, lat, params)).toBe('dry');
    }
  });
  it('sin nivel de hoy no hay línea', () => {
    expect(mapWaterParams(gauge, level, { showWorst: false, showToday: true, todayLevel: null }).showToday).toBe(false);
  });
});
