import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  DEFAULT_AIRCRAFT_CONFIG, FIXED_DT_S, G0_MPS2, MANEUVER_CATALOG, MANEUVER_IDS,
  QUALITY_TIER_SPECS,
} from '../../src/shared/contracts';
import { createSimEngine } from '../../src/sim';
import { createFlightLoop } from '../../src/app/loop';
import { createAdaptiveQualityController } from '../../src/app/qualityController';
import { createAircraft } from '../../src/model';
import { createEnvironment } from '../../src/environment';
import { sampleTerrainHeightM } from '../../src/shared/terrain';
import { DEFAULT_SEED } from '../../src/shared/contracts';
import type { FlightState, SimEngine } from '../../src/shared/contracts';

const NO_WIND = { enabled: false, turbulence: 0 };
const DEG = 180 / Math.PI;

function advance(engine: SimEngine, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / FIXED_DT_S); i += 1) engine.step();
}
function qNorm(q: FlightState['orientationWorld']): number {
  return Math.hypot(q.x, q.y, q.z, q.w);
}
function energy(s: FlightState): number {
  return G0_MPS2 * s.altitudeMSLM + 0.5 * s.airspeedMps * s.airspeedMps;
}
function makeEngine(opts: Parameters<typeof createSimEngine>[0] = {}) {
  return createSimEngine({ windConfig: NO_WIND, ...opts });
}

describe('QA independent physics invariants', () => {
  it('keeps quaternion unit norm and finite states across 10,000 steps of aggressive manual input', () => {
    const engine = makeEngine({
      initial: { positionWorldM: { x: 0, y: 9000, z: 0 }, airspeedMps: 280, throttle: 1 },
    });
    engine.setMode('manual');
    let maxNormErr = 0;
    for (let i = 0; i < 10000; i += 1) {
      const phase = Math.floor(i / 400) % 4;
      engine.setManualInput({
        pitch: phase === 0 ? 1 : phase === 1 ? -1 : 0,
        roll: phase === 2 ? 1 : phase === 3 ? -1 : 0,
        yaw: phase === 1 ? 0.6 : 0,
        throttle: 0.9,
      });
      engine.step();
      const s = engine.getState();
      maxNormErr = Math.max(maxNormErr, Math.abs(qNorm(s.orientationWorld) - 1));
      expect(Number.isFinite(s.positionWorldM.y)).toBe(true);
      expect(Number.isFinite(s.airspeedMps)).toBe(true);
      expect(Number.isFinite(s.loadFactorG)).toBe(true);
    }
    expect(maxNormErr).toBeLessThan(1e-6);
  });

  it('does not increase specific mechanical energy during an unpowered glide (wind off)', () => {
    const engine = makeEngine({
      initial: { positionWorldM: { x: 0, y: 11000, z: 0 }, airspeedMps: 240, throttle: 0 },
    });
    engine.setMode('manual');
    engine.setManualInput({ throttle: 0, afterburner: 0, pitch: 0, roll: 0, yaw: 0 });
    const e0 = energy(engine.getState());
    let maxE = e0;
    for (let i = 0; i < 20 / FIXED_DT_S; i += 1) {
      engine.step();
      maxE = Math.max(maxE, energy(engine.getState()));
    }
    // Thrust idle fraction is 0.06, so allow only a small idle-energy allowance; never free energy gain.
    expect(maxE - e0).toBeLessThan(0.02 * e0);
    expect(engine.getState().altitudeMSLM).toBeLessThan(11000);
  });

  it('dissipates substantially more kinetic energy with split-ruddervon airbrake open (FR-014 / FR-024)', () => {
    function trial(airbrake: number) {
      const engine = makeEngine({
        initial: {
          positionWorldM: { x: 0, y: 740, z: 6500 }, pitchRad: 0, rollRad: 0,
          airspeedMps: 91, throttle: 0.5, gearDown: true,
        },
      });
      engine.setMode('manual');
      engine.setManualInput({ throttle: 0.5, airbrake, gearDown: true });
      // Hold level-ish pitch by cancelling SAS pitch drift; airbrake comparison is about drag.
      for (let i = 0; i < 15 / FIXED_DT_S; i += 1) engine.step();
      const s = engine.getState();
      return { speed: s.airspeedMps, ke: 0.5 * s.airspeedMps * s.airspeedMps, sbr: s.actuators.surfacesDeg['sbr-l-up'] };
    }
    const off = trial(0);
    const on = trial(1);
    expect(on.sbr).toBeGreaterThan(25);
    expect(off.ke - on.ke).toBeGreaterThan(400);
    expect(off.speed - on.speed).toBeGreaterThan(3);
  });

  it('couples P2 TVC sign and magnitude without exceeding SIM actuator limits (FR-013)', () => {
    const engine = makeEngine({
      initial: { positionWorldM: { x: 0, y: 6000, z: 0 }, airspeedMps: 190, throttle: 0.9 },
    });
    engine.setMode('manual');
    engine.setManualInput({ pitch: 1, throttle: 0.9 });
    advance(engine, 3);
    const s = engine.getState();
    expect(s.actuators.tvcPitchDeg).toBeLessThan(0);
    expect(Math.abs(s.actuators.tvcPitchDeg)).toBeLessThanOrEqual(DEFAULT_AIRCRAFT_CONFIG.propulsion.tvcMaxPitchDeg + 1e-6);
    expect(Math.abs(s.actuators.tvcYawDeg)).toBeLessThanOrEqual(DEFAULT_AIRCRAFT_CONFIG.propulsion.tvcMaxYawDeg + 1e-6);
    // cos loss: resultant thrust magnitude <= nominal non-vector thrust magnitude
    expect(s.actuators.thrustN).toBeGreaterThan(0);
    const tv = s.actuators.thrustVectorBodyN;
    const scale = s.actuators.thrustN / Math.hypot(tv.x, tv.y, tv.z);
    expect(Math.abs(scale - 1)).toBeLessThan(1e-6);
  });

  it('enforces G / AoA envelope protection limits in assisted manual flight', () => {
    const engine = makeEngine({
      initial: { positionWorldM: { x: 0, y: 9000, z: 0 }, airspeedMps: 250, throttle: 1 },
    });
    engine.setMode('manual');
    engine.setManualInput({ pitch: 1, roll: 1, throttle: 1 });
    let maxAbsAoA = 0;
    let maxG = -Infinity;
    let minG = Infinity;
    for (let i = 0; i < 30 / FIXED_DT_S; i += 1) {
      engine.step();
      const s = engine.getState();
      maxAbsAoA = Math.max(maxAbsAoA, Math.abs(s.alphaRad) * DEG);
      maxG = Math.max(maxG, s.loadFactorG);
      minG = Math.min(minG, s.loadFactorG);
    }
    expect(maxG).toBeLessThan(9);
    expect(maxAbsAoA).toBeLessThan(35);
    expect(Number.isFinite(minG)).toBe(true);
  });

  it('has deterministic reset/replay, exact pause freeze and no teleport in running maneuvers', () => {
    const a = makeEngine();
    const b = makeEngine();
    a.startManeuver('M4');
    b.startManeuver('M4');
    let prev = a.getState();
    let maxDispRatio = 0;
    for (let i = 0; i < 3600; i += 1) {
      a.step();
      b.step();
      const s = a.getState();
      const disp = Math.hypot(
        s.positionWorldM.x - prev.positionWorldM.x,
        s.positionWorldM.y - prev.positionWorldM.y,
        s.positionWorldM.z - prev.positionWorldM.z,
      );
      maxDispRatio = Math.max(maxDispRatio, disp / Math.max(s.airspeedMps * FIXED_DT_S * 1.2, 0.05));
      prev = s;
      if (a.getManeuverRun().status !== 'running') break;
    }
    expect(maxDispRatio).toBeLessThanOrEqual(1.0);
    expect(a.getState()).toEqual(b.getState());
    expect(a.getManeuverRun()).toEqual(b.getManeuverRun());

    a.setPaused(true);
    const pausedState = a.getState();
    advance(a, 1);
    expect(a.getState()).toEqual(pausedState);
    a.setPaused(false);
    a.reset();
    expect(a.getState().timeSimS).toBe(0);
    expect(a.getState().stepIndex).toBe(0);
    const fresh = makeEngine();
    advance(a, 10);
    advance(fresh, 10);
    expect(a.getState()).toEqual(fresh.getState());
  });

  it('produces frame-rate-independent trajectories under fixed-step loop + interpolation (NFR-001)', () => {
    const results: FlightState[] = [];
    for (const fps of [30, 60, 144]) {
      const engine = makeEngine();
      const loop = createFlightLoop({
        engine,
        clock: () => 0,
        requestFrame: () => 0,
        cancelFrame: () => {},
        onFrame: () => {},
      });
      loop.setAutoLoop(true);
      loop.start();
      const frames = Math.round(10 * fps);
      for (let i = 0; i <= frames; i += 1) {
        loop.tickOnce((i / fps) * 1000);
      }
      loop.stop();
      results.push(engine.getState());
    }
    for (let i = 1; i < results.length; i += 1) {
      expect(Math.abs(results[i].timeSimS - results[0].timeSimS)).toBeLessThan(0.017);
      const dp = Math.hypot(
        results[i].positionWorldM.x - results[0].positionWorldM.x,
        results[i].positionWorldM.y - results[0].positionWorldM.y,
        results[i].positionWorldM.z - results[0].positionWorldM.z,
      );
      expect(dp).toBeLessThan(0.05);
    }
  });

  it('keeps AGL consistent with the shared terrain sampler and gear transit near 10 s (FR-015)', () => {
    const engine = makeEngine({
      initial: { positionWorldM: { x: 0, y: 740, z: 3000 }, airspeedMps: 80, gearDown: false },
    });
    engine.setMode('manual');
    engine.setManualInput({ throttle: 0.5, gearDown: true });
    const s0 = engine.getState();
    expect(Math.abs(s0.aglM - (s0.positionWorldM.y - Math.max(0, sampleTerrainHeightM(s0.positionWorldM.x, s0.positionWorldM.z, DEFAULT_SEED))))).toBeLessThan(0.05);
    let deployS = -1;
    for (let i = 0; i < 15 / FIXED_DT_S; i += 1) {
      engine.step();
      if (deployS < 0 && engine.getState().actuators.gearPosition >= 0.999) deployS = engine.getState().timeSimS;
    }
    expect(deployS).toBeGreaterThan(8.5);
    expect(deployS).toBeLessThan(11.5);
    expect(engine.getState().aglM).toBeGreaterThan(0);
  });

  it('reproduces the key physics expectations of M1–M6 from the frozen catalogue', () => {
    const run = (id: (typeof MANEUVER_IDS)[number], config?: Parameters<typeof createSimEngine>[0]['config']) => {
      const engine = makeEngine({ config });
      engine.startManeuver(id);
      const meta = MANEUVER_CATALOG.find((m) => m.id === id)!;
      let maxPitch = -1e9; let maxAoA = 0; let maxG = -1e9; let maxTvc = 0;
      let maxRoll = -1e9; let minRoll = 1e9; let sbrSum = 0; let aoaSum = 0; let nDecel = 0; let minGear = 1;
      const phases = new Set<string>();
      for (let i = 0; i < (meta.durationLimitS + 3) / FIXED_DT_S; i += 1) {
        engine.step();
        const s = engine.getState();
        const r = engine.getManeuverRun();
        phases.add(r.phaseId ?? '');
        maxPitch = Math.max(maxPitch, s.pitchRad * DEG);
        maxAoA = Math.max(maxAoA, Math.abs(s.alphaRad) * DEG);
        maxG = Math.max(maxG, s.loadFactorG);
        maxTvc = Math.max(maxTvc, Math.abs(s.actuators.tvcPitchDeg));
        maxRoll = Math.max(maxRoll, s.rollRad * DEG);
        minRoll = Math.min(minRoll, s.rollRad * DEG);
        if (id === 'M6' && r.phaseId === 'stabilized-decel') {
          sbrSum += (s.actuators.surfacesDeg['sbr-l-up'] + s.actuators.surfacesDeg['sbr-l-lo'] +
            s.actuators.surfacesDeg['sbr-r-up'] + s.actuators.surfacesDeg['sbr-r-lo']) / 4;
          aoaSum += Math.abs(s.alphaRad) * DEG;
          minGear = Math.min(minGear, s.actuators.gearPosition);
          nDecel += 1;
        }
        if (r.status !== 'running') break;
      }
      return { engine, final: engine.getState(), maxPitch, maxAoA, maxG, maxTvc, maxRoll, minRoll,
        meanSbr: nDecel ? sbrSum / nDecel : 0, meanAoA: nDecel ? aoaSum / nDecel : 0, minGear, nDecel, phases };
    };
    const m1 = run('M1');
    const m1HalfThrust = run('M1', { propulsion: { dryThrustPerEngineN: DEFAULT_AIRCRAFT_CONFIG.propulsion.dryThrustPerEngineN / 2 } });
    expect(m1.final.airspeedMps - m1HalfThrust.final.airspeedMps).toBeGreaterThan(10);
    expect(m1.maxG).toBeLessThan(7.2);

    const m2 = run('M2');
    expect(m2.maxPitch).toBeGreaterThanOrEqual(32);
    expect(m2.maxG).toBeLessThan(4.8);
    expect(m2.final.altitudeMSLM).toBeGreaterThan(8000);

    const m3 = run('M3');
    expect(m3.maxG).toBeLessThanOrEqual(7.2);
    expect(m3.final.airspeedMps).toBeLessThan(270 * 0.92);

    const m4 = run('M4');
    expect(m4.maxAoA).toBeGreaterThanOrEqual(20);
    expect(m4.maxTvc).toBeGreaterThanOrEqual(3);

    const m5 = run('M5');
    expect(m5.maxRoll).toBeGreaterThanOrEqual(35);
    expect(m5.minRoll).toBeLessThanOrEqual(-35);
    expect(m5.phases.size).toBeGreaterThanOrEqual(3);

    const m6 = run('M6');
    expect(m6.nDecel).toBeGreaterThan(0);
    expect(m6.meanSbr).toBeGreaterThanOrEqual(25);
    expect(m6.meanSbr).toBeLessThanOrEqual(55);
    expect(m6.meanAoA).toBeGreaterThanOrEqual(5);
    expect(m6.meanAoA).toBeLessThanOrEqual(16);
    expect(m6.minGear).toBeGreaterThanOrEqual(0.99);
  });

  it('downgrades adaptive quality on a full 3 s p75 slow window, honours the 8 s cooldown and ignores a single spike (NFR-002 / §12.2)', () => {
    const q = createAdaptiveQualityController('high');
    expect(q.injectFrameDurations(Array(220).fill(0.032))).toBe('medium'); // ≥3 s window, <8 s cooldown
    expect(q.getSnapshot().tier).toBe('medium');
    expect(q.injectFrameDurations(Array(200).fill(0.032))).toBe('low'); // cooldown has now elapsed
    expect(q.getSnapshot().tier).toBe('low');
    const q2 = createAdaptiveQualityController('high');
    expect(q2.sample(120)).toBeNull();
    expect(q2.injectFrameDurations(Array(40).fill(0.016))).toBeNull();
    expect(q2.getSnapshot().tier).toBe('high');
  });

  it('keeps airframe and environment triangle/draw budgets monotonic across tiers (NFR-003/004)', () => {
    const aircraft: Record<string, { tris: number; draws: number }> = {};
    const environment: Record<string, { tris: number; draws: number; streaks: number }> = {};
    for (const tier of ['high', 'medium', 'low'] as const) {
      const a = createAircraft({ quality: tier });
      const e = createEnvironment({ scene: new THREE.Scene(), quality: tier });
      aircraft[tier] = { tris: a.getStats().triangles, draws: a.getStats().drawCallEstimate };
      const es = e.getStats();
      environment[tier] = { tris: es.triangles, draws: es.drawCallEstimate, streaks: es.airflowStreaks };
      a.dispose();
      e.dispose();
      expect(aircraft[tier].tris).toBeLessThanOrEqual(QUALITY_TIER_SPECS[tier].modelMaxTriangles);
      expect(aircraft[tier].draws).toBeLessThanOrEqual(QUALITY_TIER_SPECS[tier].modelMaxDrawCalls);
      expect(environment[tier].tris).toBeLessThanOrEqual(QUALITY_TIER_SPECS[tier].envMaxTriangles);
      expect(environment[tier].draws).toBeLessThanOrEqual(QUALITY_TIER_SPECS[tier].envMaxDrawCalls);
      expect(environment[tier].streaks).toBeLessThanOrEqual(QUALITY_TIER_SPECS[tier].airflowStreaks);
    }
    expect(aircraft.high.tris).toBeGreaterThan(aircraft.medium.tris);
    expect(aircraft.medium.tris).toBeGreaterThan(aircraft.low.tris);
    expect(environment.high.tris).toBeGreaterThan(environment.medium.tris);
    expect(environment.medium.tris).toBeGreaterThan(environment.low.tris);
    expect(environment.high.streaks).toBeGreaterThan(environment.medium.streaks);
    expect(environment.medium.streaks).toBeGreaterThan(environment.low.streaks);
  });
});
