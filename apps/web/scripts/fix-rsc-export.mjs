// Postbuild: normaliza los archivos de prefetch RSC del export estático.
// Next 16 (export) escribe `__next.<ruta>.__PAGE__.txt` (con puntos) en Linux, que es lo que el cliente pide.
// En Windows el nombre sale con subcarpetas (`__next.<ruta>\__PAGE__.txt`) por un separador sin normalizar, y el
// cliente recibe 404. En Linux/CI este script no hace nada; en Windows deja el export igual al de CI.
import { existsSync, readdirSync, renameSync, rmdirSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'out');
if (!existsSync(out)) process.exit(0);
let moved = 0;

function flatten(dir, prefix, target) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) flatten(p, `${prefix}.${name}`, target);
    else { renameSync(p, join(target, `${prefix}.${name}`)); moved++; }
  }
  rmdirSync(dir);
}

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (!statSync(p).isDirectory()) continue;
    if (name.startsWith('__next.')) flatten(p, name, dir);
    else walk(p);
  }
}
walk(out);
if (moved) console.log(`[fix-rsc-export] ${moved} archivos de segmento RSC aplanados (build en Windows)`);
