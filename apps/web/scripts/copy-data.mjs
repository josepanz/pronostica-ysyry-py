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

// Worker de MapLibre 6 (autocontenido): se sirve como archivo estático estable.
const workerSrc = resolve(here, '../node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs');
const workerDir = resolve(here, '../public/maplibre');
mkdirSync(workerDir, { recursive: true });
cpSync(workerSrc, resolve(workerDir, 'maplibre-gl-worker.mjs'));
console.log(`[copy-data] worker de MapLibre -> ${workerDir}`);
