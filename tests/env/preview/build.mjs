// tests/env/preview/build.mjs — bundle the standalone preview with the in-process esbuild-wasm
// adapter (run with: node --import ./tests/smoke/support/esbuild-wasm-preload.mjs tests/env/preview/build.mjs)
import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const outfile = resolve(root, 'public/env/preview.bundle.js');
mkdirSync(dirname(outfile), { recursive: true });
const result = await build({
  absWorkingDir: root,
  entryPoints: ['./tests/env/preview/main.ts'],
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  legalComments: 'none',
  sourcemap: false,
  outfile,
  logLevel: 'info',
});
if (result.errors.length) process.exit(1);
console.log('preview bundle written:', outfile);
