import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createSimEngine } from '../../src/sim';
import {
  DEFAULT_AIRCRAFT_CONFIG,
  DEFAULT_SCENARIO_INIT,
  DEFAULT_SEED,
  DEFAULT_WIND_CONFIG,
  FIXED_DT_S,
  G0_MPS2,
  type AircraftConfig,
  type FlightState,
  type ScenarioInit,
  type SimEngineOptions,
} from '../../src/shared/contracts';
import { diagnostics, stepSeconds } from './helpers';

const windOff = { windConfig: { enabled: false, turbulence: 0 } } as const;
const noFuel: SimEngineOptions = {
  windConfig: { enabled: false, turbulence: 0 },
  config: { mass: { initialFuelKg: 0, fuelCapacityKg: 0 } },
};

function finiteState(s: FlightState): boolean {
  return (
    Number.isFinite(s.positionWorldM.x) && Number.isFinite(s.positionWorldM.y) && Number.isFinite(s.positionWorldM.z) &&
    Number.isFinite(s.velocityWorldMps.x) && Number.isFinite(s.velocityWorldMps.y) && Number.isFinite(s.velocityWorldMps.z) &&
    Number.isFinite(s.orientationWorld.w) && Number.isFinite(s.angularVelocityBodyRadS.x) &&
    Number.isFinite(s.alphaRad) && Number.isFinite(s.betaRad) && Number.isFinite(s.loadFactorG) && Number.isFinite(s.fuelKg)
  );
}

describe('createSimEngine — contracts, config and initial state', () => {
  it('exposes the mandatory barrel exports', async () => {
    const barrel = await import('../../src/sim');
    expect(typeof barrel.createSimEngine).toBe('function');
    expect(typeof barrel.sampleISAAtmosphere).toBe('function');
    const e = createSimEngine();
    expect(typeof e.getState).toBe('function');
    expect(typeof e.step).toBe('function');
    expect(Object.isFrozen(e.config)).toBe(true);
  });

  it('deep-merges, deep-freezes the config and rejects non-P2 variants', () => {
    const e = createSimEngine({ config: { propulsion: { dryThrustPerEngineN: 49000 }, aero: { clMax: 1.2 } } });
    expect(e.config.propulsion.dryThrustPerEngineN).toBe(49000);
    expect(e.config.aero.clMax).toBe(1.2);
    expect(e.config.aero.cd0Subsonic).toBe(DEFAULT_AIRCRAFT_CONFIG.aero.cd0Subsonic);
    expect(e.config.geometry.wingspanM).toBe(DEFAULT_AIRCRAFT_CONFIG.geometry.wingspanM);
    expect(Object.isFrozen(e.config.propulsion)).toBe(true);
    expect(Object.isFrozen(e.config.aero)).toBe(true);
    expect(() => { (e.config.aero as { cl0: number }).cl0 = 99; }).toThrow();
    expect(e.config.aero.cl0).toBe(DEFAULT_AIRCRAFT_CONFIG.aero.cl0);
    expect(() => createSimEngine({ config: { variant: 'P1' } as unknown as SimEngineOptions['config'] })).toThrow();
    // Non-finite patch values are ignored (base value kept).
    const bad = createSimEngine({ config: { aero: { cl0: Number.NaN } } });
    expect(bad.config.aero.cl0).toBe(DEFAULT_AIRCRAFT_CONFIG.aero.cl0);
  });

  it('merges wind config, clamps turbulence and resolves the seed priority', () => {
    const a = createSimEngine({ seed: 7 });
    expect(a.getWindConfig()).toEqual({ ...DEFAULT_WIND_CONFIG, seed: 7 });
    const b = createSimEngine({ seed: 7, windConfig: { seed: 99, turbulence: 5, prevailingEastMps: 3 } });
    expect(b.getWindConfig().seed).toBe(99);
    expect(b.getWindConfig().turbulence).toBe(1);
    expect(b.getWindConfig().prevailingEastMps).toBe(3);
    expect(b.getWindConfig().prevailingNorthMps).toBe(DEFAULT_WIND_CONFIG.prevailingNorthMps);
    b.setWindConfig({ turbulence: -4, enabled: false });
    expect(b.getWindConfig().turbulence).toBe(0);
    expect(b.getWindConfig().enabled).toBe(false);
    expect(b.getWindConfig().seed).toBe(99);
    expect(createSimEngine().getWindConfig().seed).toBe(DEFAULT_SEED);
  });

  it('loads the default scenario (attract mode, idle run) with deep initial overrides', () => {
    const e = createSimEngine();
    const s = e.getState();
    expect(s.mode).toBe('attract');
    expect(s.paused).toBe(false);
    expect(s.timeSimS).toBe(0);
    expect(s.stepIndex).toBe(0);
    expect(s.positionWorldM).toEqual(DEFAULT_SCENARIO_INIT.positionWorldM);
    expect(s.altitudeMSLM).toBe(1200);
    expect(s.airspeedMps).toBeCloseTo(180, 9);
    expect(s.headingRad).toBeCloseTo(0, 9);
    expect(s.pitchRad).toBeCloseTo(DEFAULT_SCENARIO_INIT.pitchRad, 9);
    expect(s.rollRad).toBeCloseTo(0, 9);
    expect(s.fuelKg).toBe(DEFAULT_AIRCRAFT_CONFIG.mass.initialFuelKg);
    expect(s.massKg).toBe(DEFAULT_AIRCRAFT_CONFIG.mass.initialMassKg);
    expect(s.activeAssist).toBe('attract');
    const run = e.getManeuverRun();
    expect(run.maneuverId).toBeNull();
    expect(run.status).toBe('idle');
    expect(run.phaseIndex).toBe(-1);
    expect(run.phaseCount).toBe(0);
    expect(run.progress01).toBe(0);

    const partial = createSimEngine({ initial: { positionWorldM: { y: 2500 } } as unknown as Partial<ScenarioInit>, paused: true });
    const ps = partial.getState();
    expect(ps.positionWorldM).toEqual({ x: 0, y: 2500, z: 0 });
    expect(ps.paused).toBe(true);
    partial.step();
    expect(partial.getState().stepIndex).toBe(0);
    expect(partial.getState().timeSimS).toBe(0);
  });
});

describe('snapshots, stepping and determinism', () => {
  it('returns fresh deep-copied snapshots that callers cannot corrupt', () => {
    const e = createSimEngine(windOff);
    e.startManeuver('M1');
    stepSeconds(e, 0.5);
    const a = e.getState();
    const b = e.getState();
    expect(a).not.toBe(b);
    expect(a).toEqual(b);
    a.positionWorldM.x = 123456;
    a.orientationWorld.w = -99;
    a.angularVelocityBodyRadS.x = 999;
    a.actuators.surfacesDeg['elv-l-1'] = 999;
    a.atmosphere.temperatureK = -1;
    (a.warnings as unknown[]).push({ code: 'fuel-low' });
    a.forcesBodyN.aero.x = 1e12;
    const c = e.getState();
    expect(c.positionWorldM.x).not.toBe(123456);
    expect(c.orientationWorld.w).not.toBe(-99);
    expect(c.angularVelocityBodyRadS.x).not.toBe(999);
    expect(c.actuators.surfacesDeg['elv-l-1']).not.toBe(999);
    expect(c.atmosphere.temperatureK).toBeGreaterThan(100);
    expect(c.forcesBodyN.aero.x).not.toBe(1e12);
    const run = e.getManeuverRun();
    run.metrics.maxNormalG = 999;
    run.progress01 = -5;
    expect(e.getManeuverRun().metrics.maxNormalG).not.toBe(999);
    expect(e.getManeuverRun().progress01).toBeGreaterThanOrEqual(0);
  });

  it('validates dt, supports non-standard dt, and freezes everything while paused', () => {
    const e = createSimEngine(windOff);
    expect(() => e.step(0)).toThrow(RangeError);
    expect(() => e.step(-0.01)).toThrow(RangeError);
    expect(() => e.step(0.06)).toThrow(RangeError);
    expect(() => e.step(Number.NaN)).toThrow(RangeError);
    expect(() => e.step(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    e.step(0.02);
    let s = e.getState();
    expect(s.stepIndex).toBe(1);
    expect(s.timeSimS).toBeCloseTo(0.02, 12);
    expect(Number.isFinite(s.positionWorldM.y)).toBe(true);

    const f = createSimEngine(windOff);
    stepSeconds(f, 0.5);
    f.setPaused(true);
    const frozen = f.getState();
    for (let i = 0; i < 20; i += 1) f.step();
    expect(f.getState()).toEqual(frozen);
    f.setPaused(false);
    f.step();
    s = f.getState();
    expect(s.timeSimS).toBeCloseTo((f.getState().stepIndex) * FIXED_DT_S, 12);
    expect(s.stepIndex).toBe(frozen.stepIndex + 1);
  });

  it('inspect mode never advances physics, even after setPaused(false)', () => {
    const e = createSimEngine(windOff);
    stepSeconds(e, 0.25);
    e.setMode('inspect');
    let s = e.getState();
    expect(s.mode).toBe('inspect');
    expect(s.paused).toBe(true);
    expect(s.activeAssist).toBe('none');
    const snap = e.getState();
    for (let i = 0; i < 30; i += 1) e.step();
    expect(e.getState().timeSimS).toBe(snap.timeSimS);
    expect(e.getState().stepIndex).toBe(snap.stepIndex);
    // Even with the pause flag cleared the inspect branch refuses to integrate physics.
    e.setPaused(false);
    for (let i = 0; i < 30; i += 1) e.step();
    expect(e.getState().stepIndex).toBe(snap.stepIndex);
    e.setMode('manual');
    e.setPaused(false);
    e.step();
    expect(e.getState().stepIndex).toBe(snap.stepIndex + 1);
    expect(e.getState().activeAssist).toBe('manual-sas');

    // Leaving inspect via setMode does not silently clear a pending pause.
    const e2 = createSimEngine(windOff);
    e2.setMode('inspect');
    expect(e2.getState().paused).toBe(true);
    e2.setMode('manual');
    expect(e2.getState().paused).toBe(true);
    e2.step();
    expect(e2.getState().stepIndex).toBe(0);
    e2.setPaused(false);
    e2.step();
    expect(e2.getState().stepIndex).toBe(1);
  });

  it('is bit-for-bit deterministic for 5,000 steps with identical inputs', () => {
    const runOne = (): FlightState => {
      const e = createSimEngine({ seed: 424242, windConfig: { enabled: true, turbulence: 0.3, prevailingEastMps: 8, seed: 424242 } });
      e.setMode('manual');
      for (let i = 0; i < 5000; i += 1) {
        if (i % 240 === 0) {
          const k = i / 240;
          e.setManualInput({ pitch: 0.3 * Math.sin(k * 0.7), roll: 0.4 * Math.sin(k * 0.5), throttle: 0.6 + 0.1 * Math.sin(k) });
        }
        e.step();
      }
      return e.getState();
    };
    const a = runOne();
    const b = runOne();
    expect(a).toEqual(b);
    expect(finiteState(a)).toBe(true);
  });

  it('is independent of how many fixed steps are consumed per render frame', () => {
    const a = createSimEngine(windOff);
    a.setMode('manual');
    const b = createSimEngine(windOff);
    b.setMode('manual');
    const pattern = [1, 3, 2, 5, 1, 4, 8, 2, 6, 1];
    let remaining = 1200;
    let idx = 0;
    while (remaining > 0) {
      const chunk = Math.min(remaining, pattern[idx % pattern.length]);
      for (let k = 0; k < chunk; k += 1) b.step();
      remaining -= chunk;
      idx += 1;
      b.getState(); // rendering/pulling snapshots must not perturb physics
    }
    for (let i = 0; i < 1200; i += 1) a.step();
    expect(a.getState()).toEqual(b.getState());
  });

  it('reset() restores the default scenario deterministically and clears the run', () => {
    const e = createSimEngine(windOff);
    e.startManeuver('M2');
    stepSeconds(e, 4);
    e.setManualInput({ throttle: 0.2 });
    e.reset();
    const r = e.getState();
    expect(r.mode).toBe('attract');
    expect(r.paused).toBe(false);
    expect(r.timeSimS).toBe(0);
    expect(r.stepIndex).toBe(0);
    expect(r.positionWorldM).toEqual(DEFAULT_SCENARIO_INIT.positionWorldM);
    expect(r.airspeedMps).toBeCloseTo(DEFAULT_SCENARIO_INIT.airspeedMps, 9);
    expect(r.fuelKg).toBe(DEFAULT_AIRCRAFT_CONFIG.mass.initialFuelKg);
    expect(r.actuators.gearPosition).toBe(0);
    expect(r.actuators.tvcPitchDeg).toBe(0);
    expect(e.getManeuverRun().maneuverId).toBeNull();
    expect(e.getManeuverRun().status).toBe('idle');
    expect(e.getManeuverRun().phaseCount).toBe(0);
    stepSeconds(e, 3);
    const fresh = createSimEngine(windOff);
    stepSeconds(fresh, 3);
    expect(e.getState()).toEqual(fresh.getState());

    // reset(init) merges its partial position with DEFAULT_SCENARIO_INIT.
    e.reset({ positionWorldM: { y: 3000 } as ScenarioInit['positionWorldM'], airspeedMps: 150 });
    expect(e.getState().positionWorldM).toEqual({ x: 0, y: 3000, z: 0 });
    expect(e.getState().airspeedMps).toBeCloseTo(150, 9);
    expect(e.getState().pitchRad).toBeCloseTo(DEFAULT_SCENARIO_INIT.pitchRad, 9);
  });

  it('never calls Math.random()', () => {
    const spy = vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('Math.random() is forbidden inside the simulation');
    });
    try {
      const e = createSimEngine();
      for (let i = 0; i < 600; i += 1) e.step();
      expect(e.getState().stepIndex).toBe(600);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('energy, ground constraint and flight assistance', () => {
  it('unpowered glide with zero wind never increases specific mechanical energy', () => {
    const e = createSimEngine(noFuel);
    e.reset({ positionWorldM: { x: 0, y: 6000, z: 0 }, pitchRad: 0, airspeedMps: 220, throttle: 0.5 });
    e.setMode('manual');
    const initial = e.getState();
    expect(initial.fuelKg).toBe(0);
    expect(Math.hypot(initial.forcesBodyN.thrust.x, initial.forcesBodyN.thrust.y, initial.forcesBodyN.thrust.z)).toBeLessThan(1);
    let prevE = initial.specificEnergyJPerKg;
    let maxIncrease = 0;
    for (let i = 0; i < 2400; i += 1) {
      e.step();
      const s = e.getState();
      expect(Math.hypot(s.forcesBodyN.thrust.x, s.forcesBodyN.thrust.y, s.forcesBodyN.thrust.z)).toBeLessThan(1);
      if (i % 60 === 59) {
        maxIncrease = Math.max(maxIncrease, s.specificEnergyJPerKg - prevE);
        prevE = s.specificEnergyJPerKg;
      }
    }
    const s = e.getState();
    expect(maxIncrease).toBeLessThanOrEqual(0);
    expect(s.specificEnergyJPerKg).toBeLessThan(initial.specificEnergyJPerKg * 0.995);
    expect(s.altitudeMSLM).toBeLessThan(initial.altitudeMSLM);
    expect(s.timeSimS).toBeCloseTo(20, 6);
  });

  it('soft ground contact prevents penetration and settles at ≈1 g without NaNs', () => {
    const e = createSimEngine(noFuel);
    e.reset({ positionWorldM: { x: 0, y: 150, z: 0 }, pitchRad: 2 / (180 / Math.PI), airspeedMps: 95, throttle: 0.5, gearDown: true });
    e.setMode('manual');
    let minAgl = 1e9;
    for (let i = 0; i < 60 * 120; i += 1) {
      e.step();
      const s = e.getState();
      expect(finiteState(s)).toBe(true);
      minAgl = Math.min(minAgl, s.aglM);
    }
    const s = e.getState();
    expect(s.aglM).toBeLessThanOrEqual(137); // well above the ground after landing
    expect(minAgl).toBeGreaterThan(2.0 - 1e-6);
    expect(minAgl).toBeLessThan(3.5);
    expect(s.aglM).toBeGreaterThan(2.0);
    expect(s.aglM).toBeLessThan(2.7);
    expect(s.actuators.gearPosition).toBe(1);
    expect(s.warnings.some((w) => w.code === 'altitude-floor')).toBe(true);
    expect(Math.abs(s.verticalSpeedMps)).toBeLessThan(0.1);
    expect(s.loadFactorG).toBeGreaterThan(0.9);
    expect(s.loadFactorG).toBeLessThan(1.1);
  });

  it('gear transit is continuous: full extension takes 10 s ± 1.5 s and never decreases', () => {
    const e = createSimEngine(windOff);
    e.setMode('manual');
    expect(e.getState().actuators.gearPosition).toBe(0);
    e.setManualInput({ gearDown: true });
    let last = 0;
    let reachedAt = -1;
    for (let i = 0; i < 1500; i += 1) {
      e.step();
      const g = e.getState().actuators.gearPosition;
      expect(g).toBeGreaterThanOrEqual(last - 1e-12);
      expect(g).toBeLessThanOrEqual(1);
      last = g;
      if (g >= 1 - 1e-9 && reachedAt < 0) reachedAt = e.getState().timeSimS;
    }
    expect(reachedAt).toBeGreaterThan(8.5);
    expect(reachedAt).toBeLessThan(11.5);
    // Retracting reverses continuously.
    e.setManualInput({ gearDown: false });
    e.step();
    expect(e.getState().actuators.gearPosition).toBeLessThan(1);
    expect(e.getState().actuators.gearPosition).toBeGreaterThan(0.98);
  });

  it('manual SAS: stick commands shape closed-loop flight and neutral holds without wild oscillation', () => {
    const e = createSimEngine(windOff);
    e.setMode('manual');
    let minN = 9;
    let maxN = -9;
    for (let i = 0; i < 2400; i += 1) {
      e.step();
      const s = e.getState();
      minN = Math.min(minN, s.loadFactorG);
      maxN = Math.max(maxN, s.loadFactorG);
    }
    expect(maxN).toBeLessThan(1.5);
    expect(minN).toBeGreaterThan(0.7);
    const settled = e.getState();
    expect(settled.airspeedMps).toBeGreaterThan(200);
    expect(settled.activeAssist).toBe('manual-sas');

    const p = createSimEngine(windOff);
    p.setMode('manual');
    stepSeconds(p, 2);
    const p0 = p.getState();
    p.setManualInput({ pitch: 0.6 });
    stepSeconds(p, 2);
    const p1 = p.getState();
    expect(p1.pitchRad).toBeGreaterThan(p0.pitchRad + 0.03);
    expect(p1.alphaRad).toBeGreaterThan(p0.alphaRad);
    expect(p1.loadFactorG).toBeGreaterThan(1.2);
    p.setManualInput({ pitch: 0 });
    stepSeconds(p, 4);
    expect(p.getState().loadFactorG).toBeLessThan(1.6);

    const r = createSimEngine(windOff);
    r.setMode('manual');
    stepSeconds(r, 2);
    r.setManualInput({ roll: 0.6 });
    stepSeconds(r, 1.5);
    const r1 = r.getState();
    expect(r1.rollRad).toBeGreaterThan(0.6);
    r.setManualInput({ roll: 0 });
    stepSeconds(r, 5);
    expect(Math.abs(r.getState().rollRad)).toBeLessThan(r1.rollRad * 0.5);
  });

  it('envelope protection clips only the stick and raises alpha-high / g-pos-limit warnings', () => {
    const D = 180 / Math.PI;
    // Alpha guard: start already above 0.85·alphaStall and keep pulling — the effective pitch
    // stick is clipped to ≤ 0 while the same input with protection disabled passes through.
    const e = createSimEngine(windOff);
    e.reset({ positionWorldM: { x: 0, y: 5000, z: 0 }, pitchRad: 25 / D, airspeedMps: 100, throttle: 0.9 });
    e.setMode('manual');
    e.setManualSettings({ attitudeAssist: false, autoCoordination: false, envelopeProtection: true });
    e.setManualInput({ pitch: 1, throttle: 1, afterburner: 1 });
    e.step();
    const s = e.getState();
    expect(s.alphaRad * D).toBeGreaterThan(0.85 * DEFAULT_AIRCRAFT_CONFIG.aero.alphaStallRad * D);
    expect(s.warnings.some((w) => w.code === 'alpha-high')).toBe(true);
    expect(diagnostics(e).getLastEffectiveControl().pitch).toBeLessThanOrEqual(0);
    const off = createSimEngine(windOff);
    off.reset({ positionWorldM: { x: 0, y: 5000, z: 0 }, pitchRad: 25 / D, airspeedMps: 100, throttle: 0.9 });
    off.setMode('manual');
    off.setManualSettings({ attitudeAssist: false, autoCoordination: false, envelopeProtection: false });
    off.setManualInput({ pitch: 1, throttle: 1, afterburner: 1 });
    off.step();
    expect(diagnostics(off).getLastEffectiveControl().pitch).toBe(1);

    // G guard: a 300 m/s, 10° entry already exceeds 6 g at t=0 (warning is raised from the
    // physics-derived snapshot) and a further pull is clipped.
    const g = createSimEngine(windOff);
    g.reset({ positionWorldM: { x: 0, y: 1200, z: 0 }, pitchRad: 10 / D, airspeedMps: 300, throttle: 0.9 });
    expect(g.getState().loadFactorG).toBeGreaterThan(6);
    expect(g.getState().warnings.some((w) => w.code === 'g-pos-limit')).toBe(true);
    g.setMode('manual');
    g.setManualSettings({ attitudeAssist: false, autoCoordination: false, envelopeProtection: true });
    g.setManualInput({ pitch: 1, throttle: 0.9 });
    g.step();
    expect(diagnostics(g).getLastEffectiveControl().pitch).toBeLessThanOrEqual(0);
    g.setManualSettings({ envelopeProtection: false });
    g.step();
    expect(diagnostics(g).getLastEffectiveControl().pitch).toBe(1);
  });

  it('recovery loop rolls wings level, reduces AoA and hands back to the manual SAS', () => {
    const e = createSimEngine(windOff);
    e.reset({ positionWorldM: { x: 0, y: 4000, z: 0 }, pitchRad: 30 / (180 / Math.PI), rollRad: 75 / (180 / Math.PI), airspeedMps: 160, throttle: 0.8 });
    e.setMode('manual');
    e.abortManeuver({ recover: true });
    let prev = e.getState();
    let maxJump = 0;
    let sawRecovery = prev.activeAssist === 'recovery' && e.getManeuverRun().recoveryActive;
    for (let i = 0; i < 30 * 120; i += 1) {
      e.step();
      const s = e.getState();
      const d = Math.hypot(s.positionWorldM.x - prev.positionWorldM.x, s.positionWorldM.y - prev.positionWorldM.y, s.positionWorldM.z - prev.positionWorldM.z);
      maxJump = Math.max(maxJump, d);
      expect(d).toBeLessThanOrEqual(Math.max(s.airspeedMps, prev.airspeedMps) * FIXED_DT_S * 1.2 + 0.05);
      if (s.activeAssist === 'recovery') sawRecovery = true;
      prev = s;
    }
    const s = e.getState();
    expect(sawRecovery).toBe(true);
    expect(s.mode).toBe('manual');
    expect(Math.abs(s.alphaRad) * (180 / Math.PI)).toBeLessThan(12);
    expect(Math.abs(s.rollRad) * (180 / Math.PI)).toBeLessThan(25);
    expect(e.getManeuverRun().recoveryActive).toBe(false);
    expect(maxJump).toBeLessThan(3);

    const c = createSimEngine(windOff);
    c.reset({ positionWorldM: { x: 0, y: 3500, z: 0 }, pitchRad: 20 / (180 / Math.PI), rollRad: 70 / (180 / Math.PI), airspeedMps: 150, throttle: 0.8 });
    c.setMode('manual');
    c.abortManeuver({ recover: true });
    expect(c.getState().activeAssist).toBe('recovery');
    c.cancelRecovery();
    expect(c.getState().activeAssist).toBe('manual-sas');
    expect(c.getManeuverRun().recoveryActive).toBe(false);
  });
});

describe('lifecycle: start / pause / reset / abort / manual takeover', () => {
  it('resetManeuver loads the M6 entry state as a paused, idle preview', () => {
    const e = createSimEngine(windOff);
    e.resetManeuver('M6');
    const s = e.getState();
    const run = e.getManeuverRun();
    expect(s.mode).toBe('maneuver');
    expect(s.paused).toBe(true);
    expect(s.timeSimS).toBe(0);
    expect(s.stepIndex).toBe(0);
    expect(s.positionWorldM).toEqual({ x: 0, y: 740, z: 6500 });
    expect(s.headingRad).toBeCloseTo(0, 9);
    expect(s.pitchRad).toBeCloseTo(3 / (180 / Math.PI), 9);
    expect(s.airspeedMps).toBeCloseTo(0.27 * s.atmosphere.speedOfSoundMps, 6);
    expect(s.actuators.gearPosition).toBe(1);
    expect(s.activeAssist).toBe('manual-sas');
    expect(run.maneuverId).toBe('M6');
    expect(run.status).toBe('idle');
    expect(run.phaseIndex).toBe(-1);
    expect(run.phaseCount).toBe(3);
    expect(run.progress01).toBe(0);
    expect(run.metrics.entryAirspeedMps).toBeCloseTo(s.airspeedMps, 9);
    e.step();
    expect(e.getState().stepIndex).toBe(0); // preview is paused

    e.startManeuver('M6');
    const s2 = e.getState();
    expect(s2.paused).toBe(false);
    expect(s2.timeSimS).toBe(0);
    expect(s2.positionWorldM).toEqual(s.positionWorldM);
    expect(e.getManeuverRun().status).toBe('running');
    expect(e.getManeuverRun().phaseIndex).toBe(0);
    expect(e.getManeuverRun().phaseId).toBe('approach-setup');
    e.step();
    expect(e.getState().stepIndex).toBe(1);
    expect(e.getManeuverRun().metrics.elapsedS).toBeCloseTo(FIXED_DT_S, 9);
  });

  it('pause/resume maps to the run status and freezes physics', () => {
    const e = createSimEngine(windOff);
    e.startManeuver('M1');
    stepSeconds(e, 0.5);
    e.setPaused(true);
    expect(e.getState().paused).toBe(true);
    expect(e.getManeuverRun().status).toBe('paused');
    const snap = e.getState();
    for (let i = 0; i < 25; i += 1) e.step();
    expect(e.getState()).toEqual(snap);
    e.setPaused(false);
    expect(e.getManeuverRun().status).toBe('running');
    e.step();
    expect(e.getState().stepIndex).toBe(snap.stepIndex + 1);
  });

  it('manual stick input during a maneuver triggers a continuous manual takeover', () => {
    const e = createSimEngine(windOff);
    e.startManeuver('M2');
    stepSeconds(e, 1);
    const before = e.getState();
    e.setManualInput({ throttle: 0.3 });
    expect(e.getState().mode).toBe('maneuver');
    expect(e.getManeuverRun().status).toBe('running');
    e.setManualInput({ pitch: 0.4 });
    const s = e.getState();
    const run = e.getManeuverRun();
    expect(s.mode).toBe('manual');
    expect(s.paused).toBe(false);
    expect(run.status).toBe('aborted');
    expect(run.abortReason).toBe('manual-takeover');
    expect(e.getManualInput().pitch).toBe(0.4);
    expect(e.getManualInput().throttle).toBe(0.3);
    const jump = Math.hypot(s.positionWorldM.x - before.positionWorldM.x, s.positionWorldM.y - before.positionWorldM.y, s.positionWorldM.z - before.positionWorldM.z);
    expect(jump).toBeLessThan(0.01); // no teleport on takeover
    e.step();
    expect(e.getState().activeAssist).toBe('manual-sas');
  });

  it('setMode(manual) aborts an active run with manual-takeover and keeps the state continuous', () => {
    const e = createSimEngine(windOff);
    e.startManeuver('M5');
    stepSeconds(e, 2);
    const before = e.getState();
    e.setMode('manual');
    const s = e.getState();
    expect(e.getManeuverRun().status).toBe('aborted');
    expect(e.getManeuverRun().abortReason).toBe('manual-takeover');
    expect(s.mode).toBe('manual');
    expect(s.positionWorldM).toEqual(before.positionWorldM);
    expect(s.velocityWorldMps).toEqual(before.velocityWorldMps);
    expect(s.orientationWorld).toEqual(before.orientationWorld);
  });

  it('abortManeuver sets aborted/user-abort and optional recovery', () => {
    const e = createSimEngine(windOff);
    e.startManeuver('M4');
    stepSeconds(e, 4);
    e.abortManeuver();
    let run = e.getManeuverRun();
    let s = e.getState();
    expect(run.status).toBe('aborted');
    expect(run.abortReason).toBe('user-abort');
    expect(s.mode).toBe('manual');
    expect(run.recoveryActive).toBe(true);
    expect(s.activeAssist).toBe('recovery');
    e.step();
    e.abortManeuver({ recover: false });
    run = e.getManeuverRun();
    s = e.getState();
    expect(run.recoveryActive).toBe(false);
    expect(s.activeAssist).toBe('manual-sas');
  });

  it('startManeuver(resetToEntry=false) starts from the current state without placement', () => {
    const e = createSimEngine(windOff);
    e.reset({ positionWorldM: { x: 123, y: 9000, z: -456 }, airspeedMps: 210, throttle: 0.7 });
    e.setMode('manual');
    stepSeconds(e, 1);
    const before = e.getState();
    e.startManeuver('M1', { resetToEntry: false });
    const s = e.getState();
    const run = e.getManeuverRun();
    expect(s.positionWorldM).toEqual(before.positionWorldM);
    expect(s.velocityWorldMps).toEqual(before.velocityWorldMps);
    expect(s.orientationWorld).toEqual(before.orientationWorld);
    expect(s.timeSimS).toBe(0);
    expect(s.stepIndex).toBe(0);
    expect(s.mode).toBe('maneuver');
    expect(s.paused).toBe(false);
    expect(run.status).toBe('running');
    expect(run.phaseIndex).toBe(0);
    expect(run.metrics.entryAirspeedMps).toBeCloseTo(before.airspeedMps, 9);
    expect(run.metrics.entryMach).toBeCloseTo(before.mach, 9);
  });

  it('startManeuver resets the clock and progress; each entry state is reproducible', () => {
    const e = createSimEngine(windOff);
    e.startManeuver('M1');
    stepSeconds(e, 2);
    expect(e.getState().timeSimS).toBeCloseTo(2, 6);
    e.startManeuver('M1');
    const a = e.getState();
    expect(a.timeSimS).toBe(0);
    expect(a.stepIndex).toBe(0);
    expect(e.getManeuverRun().progress01).toBe(0);
    expect(e.getManeuverRun().metrics.elapsedS).toBe(0);
    const e2 = createSimEngine(windOff);
    e2.startManeuver('M1');
    expect(a).toEqual(e2.getState());
    expect(e.getManeuverRun()).toEqual(e2.getManeuverRun());
  });
});

describe('static lane guards', () => {
  const simDir = resolve(process.cwd(), 'src/sim');
  const files = [
    'SimEngine.ts', 'aero.ts', 'atmosphere.ts', 'propulsion.ts', 'ground.ts', 'guidance.ts',
    'controlAllocation.ts', 'actuators.ts', 'warnings.ts', 'factory.ts', 'index.ts',
    'maneuvers/controllers.ts', 'maneuvers/runner.ts',
  ];
  const sources = files.map((f) => ({ f, text: readFileSync(resolve(simDir, f), 'utf8') }));

  it('contains no wall-clock, RNG or dynamic-code calls', () => {
    for (const { f, text } of sources) {
      expect(text, f).not.toMatch(/Math\.random\s*\(/);
      expect(text, f).not.toMatch(/Date\.now\s*\(/);
      expect(text, f).not.toMatch(/performance\.now\s*\(/);
      expect(text, f).not.toMatch(/\beval\s*\(/);
      expect(text, f).not.toMatch(/new Function\s*\(/);
    }
  });

  it('controllers and guidance never write flight state and never import the engine', () => {
    const controllerSources = sources.filter((s) => s.f.startsWith('maneuvers/') || s.f === 'guidance.ts');
    for (const { f, text } of controllerSources) {
      expect(text, f).not.toMatch(/\.(positionWorldM|orientationWorld|velocityWorldMps)\s*=[^=]/);
      expect(text, f).not.toMatch(/SimEngine/);
      expect(text, f).not.toMatch(/from '\.\.\/SimEngine'/);
    }
  });

  it('imports only its own lane and shared modules (no Three.js or other lanes)', () => {
    for (const { f, text } of sources) {
      const specs = [...text.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);
      for (const spec of specs) {
        expect(spec.startsWith('.'), `${f}: ${spec}`).toBe(true);
        expect(spec).not.toMatch(/model|environment|\/app\/|\/ui\/|react|three/i);
      }
    }
  });
});
