# Environment lane evidence (t6)

## What is here
- `tier-cost-measurements.json` — raw Node-side measurements for high / medium / low tiers:
  analytic triangle & draw-call estimates, cloud billboard / layer counts, airflow streak counts,
  and CPU update timings (`performance.now()`, 120 frames after 6 warm-up frames).
- `../environment-notes.md` (docs root) — full notes: approximations, references, provenance,
  quality tiers, measured cost, limitations.

## What is NOT here (and why)
No browser screenshots or GPU frame timings were obtained. In this Windows DSH sandbox:
- Direct Chrome/Edge headless launches fail at mojo named-pipe creation
  (`platform_channel.cc Check failed: 拒绝访问 (0x5)`, exit −36863), including `--single-process`.
- Playwright / Node child processes with pipes are denied (EPERM).
- CUA access to Microsoft Edge could not be approved (`APP_APPROVAL_UNAVAILABLE`; captain's approval
  attempt timed out with `APP_ACCESS_TIMED_OUT`).

As a substitute, `tests/env/shader-static.test.ts` statically checks every ShaderMaterial used by the
environment: declared uniforms are all provided, vertex attributes exist on the geometry, fragment
varyings are declared by the vertex shader, braces/parens balance, the GLSL is ASCII-only, numeric
`smoothstep` edges are ascending, and tone-mapping/colorspace includes are present.

## How to get visual evidence in a working browser environment
1. `npm run dev` (Vite, port 5173).
2. Open `http://127.0.0.1:5173/env/preview.html?scenario=chase&quality=high&still=1`.
   Other scenarios: `high`, `ground`, `twilight`, `cirrus`, `infloud`, `clear`.
   Add `&quality=low` / `medium`; tune `sun=-4..75`, `alt=`, `cam=fixed|orbit`, `airflow=0|1`,
   `clouds=0|1`, `cloudshadows=0|1`, `turbulence=0..1`, `proxy=0|1`.
3. Check `window.__ENV_PREVIEW__`: `errors` should be empty, `glError` should be 0, and
   `stats` / `info` show the live numbers. The HUD prints fps / draw calls / triangles / env stats.
4. The preview bundle is rebuilt with
   `node --import ./tests/smoke/support/esbuild-wasm-preload.mjs tests/env/preview/build.mjs`.
   The proxy aircraft in the preview is a placeholder for scale/lighting only (not the t5 model).
