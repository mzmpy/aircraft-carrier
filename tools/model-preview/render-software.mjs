// Bundles the pure-CPU software renderer in-process (esbuild-wasm) and writes model evidence PNGs.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const esbuild = require(path.join(ROOT, 'tests/smoke/support/esbuild-wasm-api.cjs'));
const OUT = path.join(ROOT, 'docs/evidence/model');
fs.mkdirSync(OUT, { recursive: true });

const entry = `
export { renderSoftwareShots } from ${JSON.stringify(path.join(ROOT, 'tools/model-preview/software-render.ts').split('\\').join('/'))};
`;
const built = await esbuild.build({
  stdin: { contents: entry, resolveDir: ROOT, loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node', target: 'node22',
  external: ['node:zlib'],
});
const code = built.outputFiles[0].text;
const mod = await import('data:text/javascript;base64,' + Buffer.from(code, 'utf8').toString('base64'));
const only = process.argv[2] ? process.argv[2].split(',') : undefined;
const t0 = Date.now();
const { shots, metadata } = mod.renderSoftwareShots({ width: 1280, height: 860, includeNames: only });
const manifestPath = path.join(OUT, 'software-render-manifest.json');
const prev = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
for (const s of shots) {
  fs.writeFileSync(path.join(OUT, `${s.name}.png`), Buffer.from(s.png));
  prev[s.name] = { triangles: s.stats.triangles, drawCallEstimate: s.stats.drawCallEstimate, visibleMeshCount: s.stats.visibleMeshCount, boundsLocalM: s.stats.boundsLocalM, renderMs: s.ms };
  console.log(`Wrote ${s.name}.png (${s.ms} ms, tri=${s.stats.triangles})`);
  console.log('=== silhouette ' + s.name + ' ===\n' + s.ascii);
}
fs.writeFileSync(manifestPath, JSON.stringify({ metadata, views: prev }, null, 2));
fs.writeFileSync(path.join(OUT, 'render-stats.json'), JSON.stringify({
  provenance: metadata.renderer,
  note: metadata.note,
  browserCaptureBlocker: 'Chrome headless exits 1: mojo/public/cpp/platform/platform_channel.cc Check failed (0x5 access denied) creating named-pipe IPC channel inside DSH Windows sandbox; external Temp profile lock also 0x5. Node unit tests and CPU geometry renders run cleanly.',
  qualityTiersDefaultVisual: metadata.tierStats,
  renderedViews: Object.fromEntries(shots.map(s => [s.name, { quality: s.stats.quality, triangles: s.stats.triangles, drawCallEstimate: s.stats.drawCallEstimate, materialCount: s.stats.materialCount, renderMs: s.ms }])),
}, null, 2));
console.log(`All software renders finished in ${Date.now() - t0} ms`);
