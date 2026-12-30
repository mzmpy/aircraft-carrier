# J-36 P2 Airframe Preview Tools

All files here are in-scope for `t5` and use zero external network assets.

## 1. Interactive WebGL preview (manual)

From repo root:

```powershell
npx vite
# open http://127.0.0.1:5173/tests/model/preview.html
# optional: append ?clean=1 to hide bottom buttons
```

Exposes `window.__preview` with camera presets (`front`, `top`, `rear-quarter`, `front-quarter`, `rear`, `side`, `m6-airbrake`, `canopy-closeup`, `nozzle-closeup`, `gear-closeup`, `underside`), `applyState`, `setQuality`, `setFinish`, `setOverlay`, `setWireframe`, `stats`, `gpuMemory` and `runGpuStress(20)`.

## 2. Headless Chrome WebGL screenshot capture

For non-sandbox machines / environments that allow Chrome Mojo named-pipe IPC:

```powershell
node tools/model-preview/capture.mjs
# optional: $env:J36_CHROME_PATH = 'C:\path\to\chrome.exe'
```

- Bundles `tests/model/preview.ts` in-process via the scaffold `esbuild-wasm` adapter (no child esbuild service).
- Serves the bundle over loopback HTTP and drives Chrome headless over CDP (`Page.captureScreenshot`), writing 13 PNGs to `docs/evidence/model/` plus `render-stats.json` (including 20-cycle `renderer.info.memory` mount/dispose delta).
- In the current DSH Windows sandbox Chrome exits immediately because Mojo `platform_channel` named-pipe creation is denied (`0x5`); use the CPU fallback below there.

## 3. Deterministic CPU z-buffer renders (works inside this sandbox)

```powershell
node tools/model-preview/render-software.mjs
# or subset: node tools/model-preview/render-software.mjs front,top,rear-quarter
```

Bundles `software-render.ts` + `src/model` in-process and rasterizes the exact Three.js geometry (CPU perspective clip + z-buffer + 1024² sun shadow map + PCF + ACES-like tonemap, PNG encoding via `node:zlib`) into `docs/evidence/model/*.png` and updates `render-stats.json` / `software-render-manifest.json`.