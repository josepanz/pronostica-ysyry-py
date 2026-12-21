import type { SarManifest, SarMaskEntry } from '../contracts';
import type { SarPointResult } from './mask';

export const SAR_LABEL = 'observado por satélite (radar), estimación automática, puede fallar';

export const SAR_REASON: Record<SarMaskEntry['reason'], string> = {
  evento: 'evento 2026',
  'pico-nivel': 'pico histórico de nivel',
  'pico-area-sar': 'pico histórico de área',
};

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export function sarDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} de ${MONTHS[(m ?? 1) - 1]} de ${y}`;
}

export const SAR_ATTRIBUTION_SHORT = (m: SarManifest) =>
  `${m.source.attribution.split(';')[0]}. Radar Sentinel-1 RTC (Planetary Computer, CC-BY-4.0).`;

/** Frase simple para «¿Me llega el agua?»: solo evidencia de apoyo, no cambia el 🟢🟡🔴. `when` = cómo se nombra la pasada («ese día (…)» en retrospectiva). */
export function sarSentence(r: SarPointResult, date: string, when: string = `la última pasada del satélite (${sarDate(date)})`): string {
  switch (r.kind) {
    case 'outside':
      return `Este lugar queda fuera del área que mira el satélite en este sitio (solo cubrimos Gran Asunción y Limpio).`;
    case 'nodata':
      return `En ${when} este punto quedó sin dato (sombra del radar o fuera de la franja): no sabemos.`;
    case 'water-here':
      return r.permanent
        ? `En ${when} el radar vio agua en este punto, que ya es parte del cauce o de un espejo de agua permanente.`
        : `En ${when} el radar vio agua en este punto. Es una pista a favor de que el agua ya llegó, no una confirmación.`;
    case 'water-near':
      return `En ${when} el radar no vio agua justo en este punto, pero sí en ${r.cells === 1 ? 'una celda vecina' : `${r.cells} celdas vecinas`} (a menos de ~90 m).`;
    case 'dry':
      return `En ${when} el radar no vio agua en este punto ni a su alrededor. Ojo: entre edificios y bajo árboles el radar suele no ver el agua.`;
  }
}
