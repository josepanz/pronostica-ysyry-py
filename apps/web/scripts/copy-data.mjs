// Copia data/published/v1 (artefactos publicados por los pipelines) a public/data/v1.
// Si todavía no hay datos publicados, deja la carpeta vacía: la web muestra estados vacíos.
import { cpSync, existsSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const source = resolve(here, '../../../data/published/v1');
const target = resolve(here, '../public/data/v1');

rmSync(target, { recursive: true, force: true });

if (!existsSync(source) || readdirSync(source).length === 0) {
  console.log(`[copy-data] Sin datos publicados todavía en ${source}; la web mostrará estados vacíos.`);
} else {
  mkdirSync(dirname(target), { recursive: true });
  cpSync(source, target, { recursive: true });
  console.log(`[copy-data] ${source} -> ${target}`);
}
