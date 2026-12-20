import type { DemFile } from '../contracts';

/** Lector de ventanas de un raster de una banda, abstracto para poder testear con datos en memoria. */
export interface RasterReader {
  width: number;
  height: number;
  /** [minLon, minLat, maxLon, maxLat] — bordes del raster (PixelIsArea). */
  bbox: readonly [number, number, number, number];
  /** Valor nodata, si lo hay. */
  nodata: number | null;
  /** Lee la ventana [x0, y0, x1, y1) (x1/y1 exclusivos); devuelve valores fila a fila. */
  readWindow(x0: number, y0: number, x1: number, y1: number): Promise<ArrayLike<number>>;
}

export type DemSample =
  | { status: 'outside' }
  | { status: 'nodata' }
  | {
      status: 'ok';
      /** Elevación DSM redondeada a 1 m. */
      elevationM: number;
      /** Pendiente aproximada en grados enteros, o null si no se puede calcular. */
      slopeDeg: number | null;
      slopeNote: string | null;
      pixel: { col: number; row: number };
    };

export function bboxContains(
  bbox: readonly [number, number, number, number],
  lat: number,
  lon: number,
): boolean {
  return lon >= bbox[0] && lon <= bbox[2] && lat >= bbox[1] && lat <= bbox[3];
}

/** Archivo del manifest cuyo bbox contiene el punto, o undefined. */
export function findDemFile(files: readonly DemFile[], lat: number, lon: number): DemFile | undefined {
  return files.find((f) => bboxContains(f.bbox, lat, lon));
}

/** Metros por grado de latitud y de longitud (elipsoide WGS84, series estándar). */
export function metersPerDegree(latDeg: number): { lat: number; lon: number } {
  const phi = (latDeg * Math.PI) / 180;
  return {
    lat: 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi),
    lon: 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi) + 0.118 * Math.cos(5 * phi),
  };
}

/** Tamaño de celda (m) de un raster geográfico en una latitud dada. */
export function cellSizeMeters(
  bbox: readonly [number, number, number, number],
  width: number,
  height: number,
  latDeg: number,
): { dx: number; dy: number } {
  const m = metersPerDegree(latDeg);
  return {
    dx: ((bbox[2] - bbox[0]) / width) * m.lon,
    dy: ((bbox[3] - bbox[1]) / height) * m.lat,
  };
}

/**
 * Pendiente de Horn sobre una ventana 3×3 (fila a fila, norte arriba), en grados.
 * Devuelve null si algún valor es nodata/NaN.
 */
export function hornSlopeDegrees(
  w: ArrayLike<number>,
  dx: number,
  dy: number,
  nodata: number | null,
): number | null {
  if (w.length !== 9) return null;
  const v: number[] = [];
  for (let i = 0; i < 9; i++) {
    const x = w[i];
    if (x === undefined || Number.isNaN(x) || (nodata !== null && x === nodata)) return null;
    v.push(x);
  }
  const [a, b, c, d, , f, g, h, i] = v as [number, number, number, number, number, number, number, number, number];
  const dzdx = (c + 2 * f + i - (a + 2 * d + g)) / (8 * dx);
  const dzdy = (a + 2 * b + c - (g + 2 * h + i)) / (8 * dy);
  return (Math.atan(Math.hypot(dzdx, dzdy)) * 180) / Math.PI;
}

/** Muestrea elevación (píxel que contiene el punto) y pendiente (Horn 3×3) en un punto. */
export async function sampleDem(reader: RasterReader, lat: number, lon: number): Promise<DemSample> {
  const [minLon, minLat, maxLon, maxLat] = reader.bbox;
  if (!bboxContains(reader.bbox, lat, lon)) return { status: 'outside' };

  const col = Math.min(reader.width - 1, Math.floor(((lon - minLon) / (maxLon - minLon)) * reader.width));
  const row = Math.min(reader.height - 1, Math.floor(((maxLat - lat) / (maxLat - minLat)) * reader.height));

  const center = (await reader.readWindow(col, row, col + 1, row + 1))[0];
  if (center === undefined || Number.isNaN(center) || (reader.nodata !== null && center === reader.nodata)) {
    return { status: 'nodata' };
  }
  const elevationM = Math.round(center);

  const onEdge = col === 0 || row === 0 || col === reader.width - 1 || row === reader.height - 1;
  if (onEdge) {
    return {
      status: 'ok',
      elevationM,
      slopeDeg: null,
      slopeNote: 'Pendiente no calculable en el borde del recorte.',
      pixel: { col, row },
    };
  }
  const win = await reader.readWindow(col - 1, row - 1, col + 2, row + 2);
  const { dx, dy } = cellSizeMeters(reader.bbox, reader.width, reader.height, lat);
  const slope = hornSlopeDegrees(win, dx, dy, reader.nodata);
  return {
    status: 'ok',
    elevationM,
    slopeDeg: slope === null ? null : Math.round(slope),
    slopeNote: slope === null ? 'Pendiente no calculable: hay celdas sin dato alrededor.' : null,
    pixel: { col, row },
  };
}
