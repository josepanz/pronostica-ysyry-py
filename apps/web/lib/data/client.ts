import { dataUrl } from '../config';
import { createDataLoader, type ReadText } from './load';

const readFromHttp: ReadText = async (relPath) => {
  const response = await fetch(dataUrl(relPath));
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
};

/** Loader para componentes de cliente (mapa, ficha del punto). */
export const clientData = createDataLoader(readFromHttp);
