import { fromUrl } from 'geotiff';
import type { DemFile } from '../contracts';
import { dataUrl } from '../config';
import type { RasterReader } from './dem';

/** Abre un GeoTIFF publicado y lo expone como RasterReader (lectura por ventana, solo en el navegador). */
export async function openDemReader(file: DemFile, nodata: number | null): Promise<RasterReader> {
  const tiff = await fromUrl(dataUrl(file.path), { allowFullFile: true });
  const image = await tiff.getImage();
  if (image.getWidth() !== file.width || image.getHeight() !== file.height) {
    throw new Error(
      `El GeoTIFF (${image.getWidth()}×${image.getHeight()}) no coincide con el manifest (${file.width}×${file.height}).`,
    );
  }
  return {
    width: file.width,
    height: file.height,
    bbox: file.bbox,
    nodata,
    async readWindow(x0, y0, x1, y1) {
      const raster = await image.readRasters({ window: [x0, y0, x1, y1], samples: [0], interleave: true });
      return raster as unknown as ArrayLike<number>;
    },
  };
}
