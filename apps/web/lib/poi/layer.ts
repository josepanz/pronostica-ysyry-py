/** Capa de lugares de referencia del mapa (S28): íconos dibujados acá (sin sprites externos), legibles en claro y oscuro. */
import type { PoiData } from '../contracts';

export const POI_SRC = 'poi';
export const POI_LAYER = 'poi-icons';
export const POI_LABELS = 'poi-labels';
export const POI_MIN_ZOOM = 13;

/** Letra y color por categoría (id del contrato); borde blanco + aro oscuro = contraste sobre cualquier fondo. */
export const POI_STYLE: Record<string, { letter: string; color: string }> = {
  supermercado: { letter: 'S', color: '#0f6b3c' },
  estacion: { letter: 'E', color: '#8a4b08' },
  salud: { letter: '+', color: '#b42318' },
  farmacia: { letter: 'F', color: '#0e7490' },
  escuela: { letter: 'A', color: '#1d4ed8' },
  iglesia: { letter: '†', color: '#6b21a8' },
  policia: { letter: 'P', color: '#1e293b' },
  bomberos: { letter: 'B', color: '#c2410c' },
  shopping: { letter: 'M', color: '#9d174d' },
  plaza: { letter: '♣', color: '#3f6212' },
  publico: { letter: 'O', color: '#475569' },
  transporte: { letter: 'T', color: '#334155' },
  hito: { letter: '★', color: '#7c5e00' },
};

export function poiFeatures(data: PoiData) {
  return {
    type: 'FeatureCollection' as const,
    features: data.points.map((p) => {
      const cat = data.categories[p[1]];
      return {
        type: 'Feature' as const,
        properties: { name: p[0], cat: cat?.id ?? 'hito', label: cat?.label ?? '' },
        geometry: { type: 'Point' as const, coordinates: [p[2], p[3]] },
      };
    }),
  };
}

export function drawPoiIcon(letter: string, color: string, size = 44): ImageData | null {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (!g) return null;
  const r = size / 2;
  g.beginPath();
  g.arc(r, r, r - 1, 0, Math.PI * 2);
  g.fillStyle = '#111827';
  g.fill();
  g.beginPath();
  g.arc(r, r, r - 3, 0, Math.PI * 2);
  g.fillStyle = '#ffffff';
  g.fill();
  g.beginPath();
  g.arc(r, r, r - 6, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill();
  g.fillStyle = '#ffffff';
  g.font = `bold ${Math.round(size * 0.5)}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(letter, r, r + 1);
  return g.getImageData(0, 0, size, size);
}

/** ¿El clic cayó sobre un lugar de referencia? El mapa no debe tomarlo además como «punto elegido». */
export function clickedPoi(map: { getLayer(id: string): unknown; queryRenderedFeatures(p: never, o: never): unknown[] }, point: unknown): boolean {
  return !!map.getLayer(POI_LAYER) && map.queryRenderedFeatures(point as never, { layers: [POI_LAYER] } as never).length > 0;
}
