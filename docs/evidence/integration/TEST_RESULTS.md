# Harness results — t8 integration, t13 repair-round-2, t15 repair-round-3

> Browser rendering/screenshot verification was NOT possible; see CAPTURE_BLOCKED.md. This file contains only CLI/test results that actually ran. Latest observed after t15 attempt 2.

| Command | Exit | Observed result |
|---|---|---|
| `npx vitest run --reporter=dot` | 0 | **40 test files passed / 315 tests passed** (t15 final rerun; 17.51 s) |
| `npx vitest run tests/ui --reporter=dot` | 0 | **16 test files passed / 115 tests passed**; console.error guard active |
| `npm run build` | 0 | tsc --noEmit + vite build passed; built in 4.84 s; JS `index-DJUxiCVB.js` 1,023.93 kB min / 303.77 kB gzip; CSS `index-CdcCrn8l.css` 501.82 kB min / 182.68 kB gzip; only Vite >500 kB chunk advisory |
| `npx playwright test --list` | 0 | **8 tests in 6 files** discovered for chromium-desktop (new mobile header bounding-box test; no browser launched) |
| `npx playwright test` | not run | blocked browser launch/approval; no pass claim |

## t15 repair-round-3 (t14 RV-09 + O-07/O-08/O-09)

- Compact header: glossary trigger moved inside `.status-extra`; decorative R2 brand mark hidden only on compact; budget 85 brand + 176 modes + 92 status = 353 px ≤360/390/414; 44px controls preserved.
- `e2e/mobile.spec.ts`: new test iterates 390×844 and 360×800, checks every visible header control (brand/buttons/select) bounding box is inside viewport and pairwise non-overlapping, checks document scrollWidth, opens status menu, verifies glossary visible and popover opens/closes via Esc.
- Tablet provenance: `tablet-provenance` shows `P2 · 非官方重建` in the always-visible capsule identity row; repair-round2.test asserts text + visibility.
- 44px hit areas: compact strip channel buttons and glossary close now ≥44×44; menu glossary trigger 44px high; static CSS assertions in repair-round2.test.
- Docs sync: `docs/contracts.md` F.1/F.2/F.3/F.4 and `docs/traceability.md` FR-034 row now include `stripThirdChannel` / `SET_STRIP_THIRD_CHANNEL` (action count 36).

## t13 repair-round-2 test coverage (unchanged, restored)

- qualityController.test: 6 tests for 3.0 s time-based window, p75 >24 ms, ≥8 s cooldown, p75-not-p95 and snapshot/reset.
- inputManager.test: 9 tests; Escape aborts running/paused maneuver with recover=true + preventDefault, not when idle or a sheet is open.
- orchestrator.test: 8 tests; boot completion weights [0.05,0.40,0.70,0.95,1.0], selected-part highlight lifecycle, autoLoop=false adaptive exclusion.
- repair-round2.test: 5 tests; layoutForWidth/tablet DOM + provenance, glossary terms + Esc/focus return, strip third-channel state + live values, grouped surface sliders, compact header budget + glossary-in-menu + 44px CSS rules.
- qa-physics updated to §12.2 timing/p75/cooldown; qa-journeys webgl-unavailable expects fixed title, 可恢复是 and reload note; sheets and a11y guards updated.

### Test-count incident during t15 attempt 1

An accidental truncated rewrite of `tests/ui/repair-round2.test.tsx` during t15 attempt 1 left only the new header-budget test (1 test instead of 5), explaining the observed 310-test full run vs t13's 314. The four lost t13 tests were restored verbatim in attempt 2 and all five pass; final counts are 40 files / 315 tests and tests/ui 16 files / 115 tests. No production code/test assertions were removed in the final state.

## Evidence caveats

The orchestrator tests import real createSimEngine/createAircraft/createEnvironment through their barrels, drive a real FlightLoop/stepSimulation, and inject a lightweight renderer stub only because jsdom has no WebGL2. Its fixed fake renderer counters exercise getRenderStats plumbing and are NOT performance evidence. Derived static composition and caveats are in derived-tier-composition.json. No PNG files exist in docs/evidence/integration; browser E2E was not executed.