import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createDataLoader, type ReadText } from './load';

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
