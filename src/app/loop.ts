import type { FlightLoop, FlightLoopOptions } from '../shared/contracts';
import { FIXED_DT_S, MAX_FRAME_DELTA_S, MAX_SUBSTEPS_PER_FRAME } from '../shared/contracts';
import { clamp } from '../shared/math';

const DROP_THRESHOLD_S = 0.25;

/**
 * Fixed-step accumulator with Gaffer-style prev/curr render interpolation.
 * Does not depend on DOM, React or Three; tests inject clock and frame schedulers.
 */
export function createFlightLoop(options: FlightLoopOptions): FlightLoop {
  const { engine, onFrame } = options;
  const clock = options.clock ?? (() => performance.now());
  const requestFrame = options.requestFrame ?? ((cb: (nowMs: number) => void) => requestAnimationFrame(cb));
  const cancelFrame = options.cancelFrame ?? ((handle: number) => cancelAnimationFrame(handle));
  const maxSubsteps = Math.max(0, Math.floor(options.maxSubsteps ?? MAX_SUBSTEPS_PER_FRAME));
  const maxFrameDeltaS = Math.max(0, options.maxFrameDeltaS ?? MAX_FRAME_DELTA_S);

  let running = false;
  let handle: number | null = null;
  let lastNowMs: number | null = null;
  let autoLoop = true;
  let acc = 0;
  let droppedSimTimeS = 0;
  let curr = engine.getState();
  let prev = curr;

  function scheduleFrame(): void {
    handle = requestFrame((nowMs: number) => {
      handle = null;
      if (!running) return;
      tickOnce(nowMs);
      if (running) scheduleFrame();
    });
  }

  function tickOnce(nowMs?: number): void {
    const now = nowMs ?? clock();
    const rawDt = lastNowMs === null ? 0 : (now - lastNowMs) / 1000;
    lastNowMs = now;
    const realDeltaS = clamp(Number.isFinite(rawDt) ? rawDt : 0, 0, maxFrameDeltaS);
    const snapshot = engine.getState();
    const pausedNow = Boolean(options.getPaused ? options.getPaused() : false) || snapshot.paused || snapshot.mode === 'inspect';
    let simStepsThisFrame = 0;
    if (autoLoop && !pausedNow) {
      const scaleRaw = options.getTimeScale ? options.getTimeScale() : 1;
      const scale = Number.isFinite(scaleRaw) ? Math.max(0, scaleRaw) : 1;
      acc += realDeltaS * scale;
      while (acc >= FIXED_DT_S && simStepsThisFrame < maxSubsteps) {
        prev = curr;
        engine.step(FIXED_DT_S);
        curr = engine.getState();
        acc -= FIXED_DT_S;
        simStepsThisFrame += 1;
      }
      if (simStepsThisFrame >= maxSubsteps && acc > DROP_THRESHOLD_S) {
        droppedSimTimeS += acc;
        acc = 0;
      }
    }
    const alpha = pausedNow ? 1 : clamp(acc / FIXED_DT_S, 0, 1);
    onFrame({ prev, curr, alpha, realDeltaS, simStepsThisFrame, droppedSimTimeS });
  }

  return {
    start(): void {
      if (running) return;
      running = true;
      lastNowMs = clock();
      scheduleFrame();
    },
    stop(): void {
      running = false;
      if (handle !== null) {
        cancelFrame(handle);
        handle = null;
      }
    },
    tickOnce,
    setAutoLoop(enabled: boolean): void { autoLoop = enabled; },
    isAutoLoop(): boolean { return autoLoop; },
    notifyStateDiscontinuity(): void {
      acc = 0;
      const snapshot = engine.getState();
      prev = snapshot;
      curr = snapshot;
    },
  };
}
