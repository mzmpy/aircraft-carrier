// Headless render capture for J-36 P2 model preview via Chrome DevTools Protocol (CDP).
// Bundles preview harness in-process via esbuild-wasm (no child esbuild service), serves over local
// loopback HTTP (zero external network), drives Chrome launched with stdio:'ignore' (sandbox-safe).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const esbuild = require(path.join(ROOT, 'tests/smoke/support/esbuild-wasm-api.cjs'));

const OUT_DIR = path.join(ROOT, 'docs/evidence/model');
fs.mkdirSync(OUT_DIR, { recursive: true });

const bundle = await esbuild.build({
  entryPoints: [path.join(ROOT, 'tests/model/preview.ts')],
  bundle: true, format: 'esm', platform: 'browser', target: 'es2022',
  write: false, minify: false, sourcemap: false,
});
const jsText = bundle.outputFiles[0].text;
const htmlText = fs.readFileSync(path.join(ROOT, 'tests/model/preview.html'), 'utf8');

const server = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (url === '/preview.ts') {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(jsText);
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(htmlText);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const httpPort = server.address().port;

const chromeCandidates = [
  process.env.J36_CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  path.join(process.env.USERPROFILE || '', 'AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe'),
].filter(Boolean).filter((p) => fs.existsSync(p));
const chromePath = chromeCandidates[0];
if (!chromePath) throw new Error('No Chrome/Edge executable found');

const debugPort = 9345 + Math.floor(Math.random() * 400);
const userDataDir = path.join(ROOT, 'tools/model-preview', `.chrome-profile-${process.pid}`);
const chrome = spawn(chromePath, [
  '--headless=new',
  '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--no-sandbox', '--disable-dev-shm-usage',
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  `--remote-debugging-port=${debugPort}`,
  `--user-data-dir=${userDataDir}`,
  `--window-size=1440,960`,
  'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let wsUrl = null;
for (let i = 0; i < 120; i++) {
  try {
    const res = await fetch(`http://127.0.0.1:${debugPort}/json`);
    const targets = await res.json();
    const page = targets.find((t) => t.type === 'page');
    if (page && page.webSocketDebuggerUrl) { wsUrl = page.webSocketDebuggerUrl; break; }
  } catch { /* chrome still starting */ }
  await sleep(250);
}
if (!wsUrl) {
  chrome.kill('SIGKILL');
  server.close();
  throw new Error('Timed out waiting for Chrome DevTools endpoint');
}

const ws = new WebSocket(wsUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let nextId = 1;
const pending = new Map();
const consoleErrors = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(JSON.stringify(msg.error))); else resolve(msg.result);
  } else if (msg.method === 'Runtime.exceptionThrown') {
    consoleErrors.push(JSON.stringify(msg.params.exceptionDetails).slice(0, 400));
  }
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = nextId++;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('Eval exception: ' + JSON.stringify(r.exceptionDetails).slice(0, 400));
  return r.result.value;
};

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `http://127.0.0.1:${httpPort}/?clean=1` });
  let ready = false;
  for (let i = 0; i < 150; i++) {
    try { ready = await evaluate('Boolean(window.__preview && window.__preview.ready)'); } catch { ready = false; }
    if (ready) break;
    await sleep(200);
  }
  if (!ready) throw new Error('Preview page failed to become ready; consoleErrors=' + consoleErrors.join(' | '));
  await sleep(800);

  const neutral = { throttle01: 0, afterburner01: 0, gearPosition01: 1, canopyOpen01: 0, tvcPitchDeg: 0, tvcYawDeg: 0 };
  const shots = [
    { name: 'front', view: 'front', ground: true, patch: { ...neutral } },
    { name: 'top', view: 'top', ground: false, patch: { ...neutral, gearPosition01: 0 } },
    { name: 'rear-quarter', view: 'rear-quarter', ground: false, patch: { ...neutral } },
    { name: 'front-quarter', view: 'front-quarter', ground: false, patch: { ...neutral } },
    { name: 'rear', view: 'rear', ground: false, patch: { ...neutral } },
    { name: 'side', view: 'side', ground: true, patch: { ...neutral } },
    { name: 'm6-airbrake', view: 'm6-airbrake', ground: false, patch: { ...neutral } },
    { name: 'canopy-closeup', view: 'canopy-closeup', ground: false, patch: { ...neutral } },
    { name: 'canopy-open', view: 'canopy-closeup', ground: false, patch: { ...neutral, canopyOpen01: 1 } },
    { name: 'nozzle-closeup', view: 'nozzle-closeup', ground: false, patch: { ...neutral } },
    { name: 'gear-closeup', view: 'gear-closeup', ground: true, patch: { ...neutral } },
    { name: 'underside', view: 'underside', ground: false, patch: { ...neutral } },
    { name: 'evidence-lens', view: 'front-quarter', ground: false, overlay: 'grade', patch: { ...neutral } },
  ];
  const airbrakeSurfaces = {
    'elv-l-1': 0, 'elv-l-2': 0, 'elv-l-3': 0, 'elv-l-4': 0,
    'elv-r-1': 0, 'elv-r-2': 0, 'elv-r-3': 0, 'elv-r-4': 0,
    'sbr-l-up': 45, 'sbr-l-lo': 45, 'sbr-r-up': 45, 'sbr-r-lo': 45,
    'ctr-1': 0, 'ctr-2': 0, 'ctr-3': 0, 'ctr-4': 0, 'ctr-5': 0,
  };
  shots[6].patch = { ...neutral, throttle01: 0.45, gearPosition01: 1, surfacesDeg: airbrakeSurfaces };

  const statsLog = {};
  for (const shot of shots) {
    await evaluate(`(() => {
      const p = window.__preview;
      p.setOverlay('${shot.overlay ?? 'off'}');
      p.setQuality('high');
      p.setView('${shot.view}');
      p.hideGround(${shot.ground === false ? 'true' : 'false'});
      p.applyState(${JSON.stringify(shot.patch)});
      p.hideGround(${shot.ground === false ? 'true' : 'false'});
      return p.stats();
    })()`)
      .then(async (st) => {
        await evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
        const png = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
        fs.writeFileSync(path.join(OUT_DIR, `${shot.name}.png`), Buffer.from(png.data, 'base64'));
        statsLog[shot.name] = { quality: st.quality, triangles: st.triangles, drawCallEstimate: st.drawCallEstimate, visibleMeshCount: st.visibleMeshCount, materialCount: st.materialCount };
        console.log('Captured', shot.name, statsLog[shot.name]);
      });
  }

  // GPU memory 20x create/dispose stress (NFR-003).
  await evaluate('window.__preview.setOverlay(\'off\')');
  const stress = await evaluate('window.__preview.runGpuStress(20)');
  console.log('GPU stress result:', JSON.stringify(stress));
  statsLog.gpuMountStress20 = stress;
  statsLog.consoleErrors = consoleErrors;
  fs.writeFileSync(path.join(OUT_DIR, 'render-stats.json'), JSON.stringify(statsLog, null, 2));
} finally {
  try { ws.close(); } catch {}
  chrome.kill('SIGKILL');
  server.close();
  try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
}
