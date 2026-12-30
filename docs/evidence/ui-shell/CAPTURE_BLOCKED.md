# RANGE-02 shell screenshots — capture blocked in this DSH session

> **Current status: NOT CAPTURED, NOT VISUALLY INSPECTED.** No PNG file in this folder is claimed as evidence. This note is intentionally kept beside the capture entry so the gap is not silently hidden.

## Expected artifacts

| Artifact | Viewport | State | Status |
|---|---|---|---|
| `shell-desktop-1440x900.png` | 1440 × 900 CSS px, DPR 1 | ready shell, preview session, `?preview=maneuver` | blocked |
| `shell-mobile-390x844.png` | 390 × 844 CSS px, DPR 1, touch | ready shell, half detent, default test tab, `?preview=maneuver` | blocked |

## What blocked capture (observed, not assumed)

- The DSH Windows shell sandbox denies named-pipe/Mojo creation to child browser processes. Direct `msedge.exe --headless=new` attempts exited `-2147483645` (`mojo\public\cpp\platform\platform_channel.cc:187` check failed; `chromium` as a fallback exited `-36863`).
- Playwright's bundled Chromium download was already blocked during t3 (`browserFetcher` forks a child → `spawn EPERM`); Playwright `chromium.launch({channel:'msedge'})` fails with `spawn EPERM` in this shell.
- Computer-use (`cua.getApp('MSEdge')` and `cua.getApp('Chrome')`) returned `APP_APPROVAL_UNAVAILABLE`. The captain attempted the Microsoft Edge approval for this session; the approval timed out (`APP_ACCESS_TIMED_OUT`). Chrome uses the same user approval path. Captain instructed t7 not to keep retrying the browser and to leave a reproducible capture entry for QA.
- Therefore no screenshots were available to inspect at 1440×900 or 390×844. Pixel-level visual inspection remains a pending acceptance item; the structural, semantic, state and CSS-contract checks that could run in jsdom are green (see below).

## Reproducible capture entry

Run from the repository root, outside the restrictive shell (or after the browser permission is granted):

```powershell
npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort   # keep this terminal open
# second terminal:
$env:J36_BROWSER_CHANNEL='msedge'                              # omit if bundled Chromium works
node docs/evidence/ui-shell/capture-shell.mjs
```

The script is `capture-shell.mjs` in this folder. It uses `@playwright/test`, launches `msedge` when `J36_BROWSER_CHANNEL` is set, opens `/?preview=maneuver`, waits for `document.fonts.ready`, checks the root layout marker, logs font families, scroll widths and badge counts, captures both PNG files, and fails if the page emitted console errors. `J36_PREVIEW_URL` may override the preview base URL.

Opening `/?preview=maneuver` is only a preview/screenshot convenience in `src/main.tsx`; the pure default state in `createInitialAppState()` remains `mode: 'attract'`.

## What still needs a human/QA look once captured

- Confirm the wide 1440 layout shows the full clear area (~772×636), the center planform, right telemetry bay, M6 card and bottom strip without clipping or text collisions at 1× DPR.
- Confirm the mobile 390×844 half detent keeps 48 px chips + 34 vh sheet and ≈433 px clear stage, and that selected M6 chip is visible after auto-scroll.
- Confirm the local font families are actually instantiated in the browser: Latin display `Chakra Petch`, numeric `Sometype Mono`, Chinese `Noto Sans SC` (capture script logs computed families; no visual substitution can be confirmed from jsdom).
- Re-check focus rings visually, the SIM hatch, the amber accent restraint and the dark paper texture.

## Checks that did run (evidence for the implemented shell)

- `npm run build` → exit 0 after concurrent lanes cleared their type errors.
- `npx vitest run tests/ui` → 11 files, 77 tests passed, console.error guard enabled.
- jsdom tests cover: all shell surfaces, mode switching, M1–M6 badges, M4 WHAT-IF in card/banner/summary, M3 notice, start/pause/abort/reset, preview `--` honesty, telemetry injection through a mock port, environment/camera/inspection controls, evidence sheets with 15 citations and proportional size-conflict SVG, modal inert/focus trap/Esc/focus restore, compact tabs/detents/touch controls, loading/error/fault recovery, skip link, live regions, accessible names, token/font/focus/reduced-motion CSS guards.
- Screenshot artifact acceptance remains **blocked and pending QA**; nothing in this folder should be read as proof of visual capture.
