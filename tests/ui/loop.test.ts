import { describe, expect, it, vi } from 'vitest';
import type { FlightState, SimEngine } from '../../src/shared/contracts';
import { FIXED_DT_S, MAX_FRAME_DELTA_S, MAX_SUBSTEPS_PER_FRAME } from '../../src/shared/contracts';
import { createFlightLoop } from '../../src/app/loop';
import { makeFlightState } from './fixtures';

type FakeEngine = SimEngine & { resetAt(x: number, t?: number): void; peek(): FlightState };

function makeEngine(): FakeEngine {
  let state = makeFlightState({
    timeSimS: 0, stepIndex: 0, paused: false, mode: 'attract', airspeedMps: 100, mach: 0.1,
    altitudeMSLM: 1000, aglM: 960, positionWorldM: { x: 0, y: 1000, z: 0 },
    velocityWorldMps: { x: 100, y: 0, z: 0 }, orientationWorld: { x: 0, y: 0, z: 0, w: 1 },
  });
  const engine = {
    config: {} as never,
    getState: () => structuredClone(state),
    peek: () => state,
    step(dtS: number = FIXED_DT_S) {
      if (state.paused || state.mode === 'inspect') return;
      state.timeSimS += dtS;
      state.stepIndex += 1;
      state.positionWorldM = { x: state.positionWorldM.x + 100 * dtS, y: 1000, z: 0 };
      state.altitudeMSLM = 1000;
      state.aglM = 960;
    },
    setPaused(paused: boolean) { state.paused = paused; },
    setMode(mode: FlightState['mode']) { state.mode = mode; if (mode === 'inspect') state.paused = true; },
    setManualInput() {},
    getManualInput() { return {} as never; },
    setManualSettings() {},
    cancelRecovery() {},
    setWindConfig() {},
    getWindConfig() { return {} as never; },
    startManeuver() {},
    resetManeuver() {},
    abortManeuver() {},
    reset() {},
    getManeuverRun() { return null as never; },
    resetAt(x: number, t: number = state.timeSimS) {
      state = { ...state, timeSimS: t, positionWorldM: { x, y: 1000, z: 0 }, stepIndex: state.stepIndex + 1 };
    },
  };
  return engine as unknown as FakeEngine;
}

function harness(maxSubsteps?: number) {
  const engine = makeEngine();
  const frames: Array<Parameters<NonNullable<unknown>>[0]> = [];
  return { engine, frames };
}

describe('FlightLoop fixed-step accumulator (contracts F.5)', () => {
  it('produces equivalent trajectories at 30, 60 and 144 Hz over ten seconds', () => {
    const results: Array<{ hz: number; finalTime: number; finalX: number; frames: Array<{ prev: FlightState; curr: FlightState; alpha: number; realDeltaS: number; simStepsThisFrame: number; droppedSimTimeS: number }> }> = [];
    for (const hz of [30, 60, 144]) {
      const engine = makeEngine();
      const frames: any[] = [];
      const loop = createFlightLoop({ engine, onFrame: (info) => frames.push(info), clock: () => 0 });
      const count = Math.round(10 * hz);
      for (let i = 0; i <= count; i += 1) loop.tickOnce((i / hz) * 1000);
      const final = engine.getState();
      results.push({ hz, finalTime: final.timeSimS, finalX: final.positionWorldM.x, frames });
      expect(frames).toHaveLength(count + 1);
      expect(frames[0].realDeltaS).toBe(0);
      expect(frames.every((f: any) => f.alpha >= 0 && f.alpha <= 1)).toBe(true);
      let lastInterpolated = -Infinity;
      let totalSteps = 0;
      for (const f of frames) {
        const x = f.prev.positionWorldM.x + f.alpha * (f.curr.positionWorldM.x - f.prev.positionWorldM.x);
        expect(x).toBeGreaterThanOrEqual(lastInterpolated - 1e-9);
        lastInterpolated = x;
        totalSteps += f.simStepsThisFrame;
        expect(f.simStepsThisFrame).toBeLessThanOrEqual(MAX_SUBSTEPS_PER_FRAME);
        expect(f.realDeltaS).toBeLessThanOrEqual(MAX_FRAME_DELTA_S + 1e-12);
      }
      expect(totalSteps).toBe(final.stepIndex);
      // Gaffer interpolation intentionally renders one fixed step behind 'curr'.
      expect(lastInterpolated).toBeGreaterThanOrEqual(final.positionWorldM.x - 100 * FIXED_DT_S - 1e-6);
      expect(lastInterpolated).toBeLessThanOrEqual(final.positionWorldM.x + 1e-6);
    }
    const times = results.map((r) => r.finalTime);
    expect(Math.max(...times) - Math.min(...times)).toBeLessThanOrEqual(FIXED_DT_S + 1e-9);
    expect(Math.abs(results[0].finalTime - 10)).toBeLessThanOrEqual(FIXED_DT_S + 1e-9);
    expect(Math.abs(results[1].finalTime - 10)).toBeLessThanOrEqual(FIXED_DT_S + 1e-9);
    expect(Math.abs(results[2].finalTime - 10)).toBeLessThanOrEqual(FIXED_DT_S + 1e-9);
  });

  it('sets alpha to 1 and freezes physics while engine-paused, external-paused or inspect', () => {
    const engine = makeEngine();
    const frames: any[] = [];
    const loop = createFlightLoop({ engine, onFrame: (info) => frames.push(info), clock: () => 0 });
    for (let i = 0; i <= 12; i += 1) loop.tickOnce(i * 1000 / 60);
    expect(engine.getState().stepIndex).toBeGreaterThan(0);
    engine.setPaused(true);
    const before = engine.getState().stepIndex;
    loop.tickOnce(300);
    expect(frames.at(-1).simStepsThisFrame).toBe(0);
    expect(frames.at(-1).alpha).toBe(1);
    expect(engine.getState().stepIndex).toBe(before);
    engine.setPaused(false);
    loop.tickOnce(316.67);
    expect(engine.getState().stepIndex).toBeGreaterThan(before);

    let externalPause = true;
    let gateSteps = 0;
    const e2 = makeEngine();
    const loop2 = createFlightLoop({ engine: e2, onFrame: (i) => { gateSteps += i.simStepsThisFrame; }, clock: () => 0, getPaused: () => externalPause });
    loop2.tickOnce(0); loop2.tickOnce(100); loop2.tickOnce(200);
    expect(gateSteps).toBe(0);
    externalPause = false;
    loop2.tickOnce(216.67);
    expect(gateSteps).toBeGreaterThan(0);

    const e3 = makeEngine();
    e3.setMode('inspect');
    let inspectFrames: any[] = [];
    const loop3 = createFlightLoop({ engine: e3, onFrame: (i) => inspectFrames.push(i), clock: () => 0 });
    loop3.tickOnce(0); loop3.tickOnce(100); loop3.tickOnce(200);
    expect(inspectFrames.every((f) => f.simStepsThisFrame === 0 && f.alpha === 1)).toBe(true);
  });

  it('applies the time scale to accumulation without being restarted', () => {
    const run = (scale: number) => {
      const engine = makeEngine();
      const loop = createFlightLoop({ engine, onFrame: () => {}, clock: () => 0, getTimeScale: () => scale });
      for (let i = 0; i <= 60; i += 1) loop.tickOnce(i * 1000 / 60);
      return engine.getState().timeSimS;
    };
    const normal = run(1);
    const half = run(0.5);
    const double = run(2);
    expect(half).toBeLessThan(normal);
    expect(double).toBeGreaterThan(normal);
    expect(Math.abs(normal - 1)).toBeLessThanOrEqual(2 * FIXED_DT_S);
    expect(Math.abs(half - 0.5)).toBeLessThanOrEqual(2 * FIXED_DT_S);
    expect(Math.abs(double - 2)).toBeLessThanOrEqual(3 * FIXED_DT_S);
  });

  it('clamps long frame deltas and caps substeps; only large leftovers are dropped', () => {
    const engine = makeEngine();
    const frames: any[] = [];
    const loop = createFlightLoop({ engine, onFrame: (info) => frames.push(info), clock: () => 0 });
    loop.tickOnce(0);
    loop.tickOnce(10_000);
    expect(frames.at(-1).realDeltaS).toBe(MAX_FRAME_DELTA_S);
    expect(frames.at(-1).simStepsThisFrame).toBe(MAX_SUBSTEPS_PER_FRAME);
    expect(frames.at(-1).droppedSimTimeS).toBe(0);

    const engine2 = makeEngine();
    const frames2: any[] = [];
    const loop2 = createFlightLoop({ engine: engine2, onFrame: (info) => frames2.push(info), clock: () => 0, maxSubsteps: 2, maxFrameDeltaS: 0.1 });
    loop2.tickOnce(0);
    for (let i = 1; i <= 8; i += 1) loop2.tickOnce(i * 100);
    expect(frames2.every((f) => f.simStepsThisFrame <= 2)).toBe(true);
    expect(frames2.at(-1).droppedSimTimeS).toBeGreaterThan(0);
    expect(frames2.at(-1).simStepsThisFrame).toBeLessThanOrEqual(2);
  });

  it('setAutoLoop(false) still emits frames but does not step, and re-enabling resumes', () => {
    const engine = makeEngine();
    const onFrame = vi.fn();
    const loop = createFlightLoop({ engine, onFrame, clock: () => 0 });
    expect(loop.isAutoLoop()).toBe(true);
    loop.setAutoLoop(false);
    expect(loop.isAutoLoop()).toBe(false);
    loop.tickOnce(0); loop.tickOnce(100); loop.tickOnce(200);
    expect(engine.getState().stepIndex).toBe(0);
    expect(onFrame).toHaveBeenCalledTimes(3);
    loop.setAutoLoop(true);
    loop.tickOnce(300);
    expect(engine.getState().stepIndex).toBeGreaterThan(0);
  });

  it('notifyStateDiscontinuity snaps prev=curr, clears accumulator and never interpolates across a jump', () => {
    const engine = makeEngine();
    const frames: any[] = [];
    const loop = createFlightLoop({ engine, onFrame: (i) => frames.push(i), clock: () => 0 });
    for (let i = 0; i <= 10; i += 1) loop.tickOnce(i * 1000 / 60);
    const beforeJump = engine.getState().positionWorldM.x;
    expect(beforeJump).toBeGreaterThan(0);
    engine.resetAt(0, 0);
    loop.notifyStateDiscontinuity();
    loop.tickOnce(10 * 1000 / 60); // same timestamp as previous tick -> zero delta
    let latest = frames.at(-1);
    expect(latest.prev).toBe(latest.curr);
    expect(latest.prev.positionWorldM.x).toBe(0);
    expect(latest.alpha).toBe(0);
    loop.tickOnce(10 * 1000 / 60 + 100);
    latest = frames.at(-1);
    expect(latest.prev.positionWorldM.x).toBeLessThan(10);
    expect(latest.curr.positionWorldM.x).toBeLessThan(10);
    expect(latest.alpha).toBeGreaterThan(0);
  });

  it('starts/stops idempotently with injected frame scheduler and first-frame zero delta', () => {
    const engine = makeEngine();
    let now = 0;
    const pending = new Map<number, (ms: number) => void>();
    let nextHandle = 1;
    const requestFrame = vi.fn((cb: (ms: number) => void) => { const id = nextHandle++; pending.set(id, cb); return id; });
    const cancelFrame = vi.fn((id: number) => { pending.delete(id); });
    const onFrame = vi.fn();
    const loop = createFlightLoop({ engine, onFrame, clock: () => now, requestFrame, cancelFrame });
    loop.start();
    expect(requestFrame).toHaveBeenCalledTimes(1);
    expect(pending.size).toBe(1);
    loop.start();
    expect(requestFrame).toHaveBeenCalledTimes(1);
    expect(pending.size).toBe(1);
    now = 20;
    const [id, callback] = [...pending.entries()][0];
    pending.delete(id);
    callback(now);
    expect(onFrame).toHaveBeenCalledTimes(1);
    // start() seeds lastNowMs from clock()=0, so the 20 ms callback reports 0.02 s.
    expect(onFrame.mock.calls[0][0].realDeltaS).toBeCloseTo(0.02, 12);
    expect(pending.size).toBe(1);
    const secondHandle = [...pending.keys()][0];
    loop.stop();
    expect(cancelFrame).toHaveBeenCalledWith(secondHandle);
    expect(pending.size).toBe(0);
    loop.stop();
    expect(cancelFrame).toHaveBeenCalledTimes(1);
    expect(onFrame).toHaveBeenCalledTimes(1);
  });

  it('does not step after stop even if a stale frame callback fires', () => {
    const engine = makeEngine();
    let cb: ((ms: number) => void) | null = null;
    const loop = createFlightLoop({ engine, onFrame: () => {}, clock: () => 0, requestFrame: (callback) => { cb = callback; return 1; }, cancelFrame: () => { cb = null; } });
    loop.start();
    loop.stop();
    // Simulate a callback that was already queued before cancel.
    const stale = (ms: number) => { if (cb) cb(ms); };
    // Our stored callback becomes null on cancel; use captured reference through a second loop.
    let captured: ((ms: number) => void) | null = null;
    const engine2 = makeEngine();
    const loop2 = createFlightLoop({ engine: engine2, onFrame: () => {}, clock: () => 0, requestFrame: (callback) => { captured = callback; return 7; }, cancelFrame: () => {} });
    loop2.start(); loop2.stop();
    captured?.(16.67);
    expect(engine2.getState().stepIndex).toBe(0);
    expect(loop.isAutoLoop()).toBe(true);
  });
});
