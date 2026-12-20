import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { Forecast } from '../contracts';
import { forecastSchema } from '../schemas';
import { createDataLoader, validate, type ReadText } from './load';

/** Carpeta con los artefactos publicados, copiados por scripts/copy-data.mjs. */
const DATA_DIR = path.join(process.cwd(), 'public', 'data', 'v1');

const readFromDisk: ReadText = async (relPath) => {
  try {
    return await readFile(path.join(DATA_DIR, relPath), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
};

/** Loader para componentes de servidor (build estático). */
export const serverData = createDataLoader(readFromDisk);

const ARCHIVE_FILE = /^\d{4}-\d{2}-\d{2}\.json$/;

/** Pronósticos archivados (uno por fecha de origen, el más reciente primero). Los inválidos se descartan. */
export async function forecastArchive(stationId: string): Promise<Forecast[]> {
  let names: string[];
  try {
    names = await readdir(path.join(DATA_DIR, 'forecasts', stationId));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const out: Forecast[] = [];
  for (const name of names.filter((n) => ARCHIVE_FILE.test(n)).sort().reverse()) {
    const text = await readFromDisk(`forecasts/${stationId}/${name}`);
    if (text === null) continue;
    const loaded = validate(forecastSchema, text, name);
    if (loaded.status === 'ok') out.push(loaded.data);
  }
  return out;
}
