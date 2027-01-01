import { describe, expect, it } from 'vitest';
import { createSimEngine } from '../../src/sim';
import { sampleISAAtmosphere } from '../../src/sim/atmosphere';
import { computeThrustTarget, fuelFlowKgPerS, highMachBoostFactor } from '../../src/sim/propulsion';
import { computeWarnings, WARNING_THRESHOLDS } from '../../src/sim/warnings';
import { DEFAULT_AIRCRAFT_CONFIG } from '../../src/shared/contracts';

const RAD_TO_DEG = 180 / Math.PI;
const config = DEFAULT_AIRCRAFT_CONFIG;

/** Mach 7 WHAT-IF envelope: the combined-cycle augmentation is a SIM assumption (not a J-36 claim),
 *  it must leave all subsonic/transonic behaviour untouched, deliver a sustained M7-class top speed
 *  around 14-16 km with a soft fade-out above M7, and leave the manual SAS calm at M7. */
describe('Mach 7 WHAT-IF high-Mach envelope', () => {
  it('applies thrust augmentation only above the configured Mach window and fades by M7.45', () => {
    for (const m of [0, 0.3, 0.9, 1.4, 1.9]) expect(highMachBoostFactor(m, config)).toBe(1);
    expect(highMachBoostFactor(2.25, config)).toBeGreaterThan(1);
    expect(highMachBoostFactor(2.25, config)).toBeLessThan(config.propulsion.highMachThrustMultiplier);
    expect(highMachBoostFactor(3.0, config)).toBeCloseTo(config.propulsion.highMachThrustMultiplier, 9);
    expect(highMachBoostFactor(6.85, config)).toBeCloseTo(config.propulsion.highMachThrustMultiplier, 9);
    expect(highMachBoostFactor(7.45, config)).toBe(1);
    expect(highMachBoostFactor(8.0, config)).toBe(1);
    expect(highMachBoostFactor(7.15, config)).toBeLessThan(config.propulsion.highMachThrustMultiplier);
    expect(highMachBoostFactor(Number.NaN, config)).toBe(1);

    const a16 = sampleISAAtmosphere(16000);
    const low = computeThrustTarget(1, 1, a16, 1.4, 5000, config);
    expect(low.highMachBoostFactor).toBe(1);
    expect(low.tTargetN).toBeCloseTo(low.tCommandN * low.lapseFactor, 6);
    const m7 = computeThrustTarget(1, 1, a16, 7.0, 5000, config);
    // Above fade-start (M6.85) the augmentation is already tapering toward the soft M7+ ceiling.
    expect(m7.highMachBoostFactor).toBeCloseTo(highMachBoostFactor(7.0, config), 9);
    expect(m7.highMachBoostFactor).toBeGreaterThan(5);
    expect(m7.highMachBoostFactor).toBeLessThan(8);
    expect(m7.tTargetN).toBeCloseTo(m7.tCommandN * m7.lapseFactor * m7.highMachBoostFactor, 4);
    // The augmented mode is assumed to be far more fuel-efficient than dry/AB turbojet flow.
    const dryAb = fuelFlowKgPerS(1e6, 1, config, 1.4);
    const atM7 = fuelFlowKgPerS(1e6, 1, config, 7.0);
    // At M6.0 the augmentation is at full strength, so the fuel-flow ratio equals the TSFC scale.
    const atM6 = fuelFlowKgPerS(1e6, 1, config, 6.0);
    expect(atM6 / dryAb).toBeCloseTo(config.propulsion.highMachTsfcScale, 6);
    expect(atM7 / dryAb).toBeLessThan(0.5);
    expect(fuelFlowKgPerS(1e6, 1, config)).toBe(dryAb);
  });

  it('accelerates from 16 km to a sustained Mach 7-class top speed and stays level and calm', () => {
    const a16 = sampleISAAtmosphere(16000);
    const engine = createSimEngine({
      windConfig: { enabled: false, turbulence: 0 },
      initial: {
        positionWorldM: { x: 0, y: 16000, z: 0 }, headingRad: 0, pitchRad: 1 / RAD_TO_DEG, rollRad: 0,
        airspeedMps: 0.85 * a16.speedOfSoundMps, throttle: 1, gearDown: false,
      },
    });
    engine.setMode('manual');
    engine.setManualInput({ throttle: 1, afterburner: 1 });
    let maxMach = 0;
    let fuelAtM7 = -1;
    let maxAlt = -Infinity;
    let minAlt = Infinity;
    let minN = Infinity;
    let maxN = -Infinity;
    let lateMaxQ = 0;
    let lateSignChanges = 0;
    let lastQ = 0;
    let paused = false;
    let reached = false;
    for (let i = 0; i < 460 * 120; i += 1) {
      engine.step();
      const s = engine.getState();
      if (s.paused) { paused = true; break; }
      maxMach = Math.max(maxMach, s.mach);
      maxAlt = Math.max(maxAlt, s.altitudeMSLM);
      minAlt = Math.min(minAlt, s.altitudeMSLM);
      minN = Math.min(minN, s.loadFactorG);
      maxN = Math.max(maxN, s.loadFactorG);
      if (s.mach >= 7.0 && !reached) { reached = true; fuelAtM7 = s.fuelKg; }
      if (s.timeSimS > 400) {
        const wx = s.angularVelocityBodyRadS.x;
        lateMaxQ = Math.max(lateMaxQ, Math.abs(wx));
        if (Math.sign(wx) !== Math.sign(lastQ) && Math.abs(wx) > 0.01) lateSignChanges += 1;
        lastQ = wx;
      }
      if (s.timeSimS >= 430) break;
    }
    const end = engine.getState();
    expect(paused).toBe(false);
    expect(reached, 'first reach M7.0').toBe(true);
    expect(maxMach).toBeGreaterThanOrEqual(7.0);
    expect(maxMach).toBeLessThan(7.4);
    expect(fuelAtM7).toBeGreaterThan(500);
    expect(end.airspeedMps).toBeGreaterThan(2000);
    // Holds altitude in the 16 km band (transient climb/dip only) and never leaves the manual mode.
    expect(minAlt).toBeGreaterThan(15300);
    expect(maxAlt).toBeLessThan(16800);
    expect(end.mode).toBe('manual');
    expect(end.activeAssist).toBe('manual-sas');
    expect(maxN).toBeLessThan(2.5);
    expect(minN).toBeGreaterThan(-1.0);
    // No pitch limit cycle at Mach 7: tiny pitch rate and (at most) tiny reversals.
    expect(lateMaxQ * RAD_TO_DEG).toBeLessThan(0.6);
    expect(lateSignChanges).toBeLessThanOrEqual(2);
  });

  it('holds injected M7 flight across altitudes without pitch/roll/yaw vibration', () => {
    for (const alt of [16000, 22000, 26000, 30000]) {
      const atm = sampleISAAtmosphere(alt);
      const speed = 7.0 * atm.speedOfSoundMps;
      const qbar = 0.5 * atm.densityKgM3 * speed * speed;
      const clNeeded = (45000 * 9.80665) / (qbar * 219);
      const alpha = Math.max(-0.02, (clNeeded - 0.05) / 2.8);
      const engine = createSimEngine({
        windConfig: { enabled: false, turbulence: 0 },
        initial: {
          positionWorldM: { x: 0, y: alt, z: 0 }, headingRad: 0, pitchRad: alpha, rollRad: 0,
          airspeedMps: speed, throttle: 1, gearDown: false,
        },
      });
      engine.setMode('manual');
      engine.setManualInput({ throttle: 1, afterburner: 1 });
      let lateMaxQ = 0;
      let maxLateral = 0;
      let paused = false;
      for (let i = 0; i < 30 * 120; i += 1) {
        engine.step();
        const s = engine.getState();
        if (s.paused) { paused = true; break; }
        maxLateral = Math.max(maxLateral, Math.abs(s.angularVelocityBodyRadS.y), Math.abs(s.angularVelocityBodyRadS.z));
        if (s.timeSimS > 10) lateMaxQ = Math.max(lateMaxQ, Math.abs(s.angularVelocityBodyRadS.x));
      }
      const end = engine.getState();
      expect(paused, 'alt ' + alt).toBe(false);
      expect(end.mach, 'alt ' + alt).toBeGreaterThan(6.9);
      expect(lateMaxQ * RAD_TO_DEG, 'late pitch rate at ' + alt + ' m').toBeLessThan(1.0);
      expect(maxLateral * RAD_TO_DEG, 'late lateral rate at ' + alt + ' m').toBeLessThan(0.5);
    }
  });

  it('keeps mach-high advisory at M7.0 and labels it as the SIM envelope', () => {
    expect(WARNING_THRESHOLDS.machHigh).toBe(7.0);
    const base = {
      alphaRad: 0.02, betaRad: 0, loadFactorG: 1, aglM: 5000, altitudeMSLM: 10000,
      fuelKg: 5000, fuelCapacityKg: 14000, airspeedMps: 2000, gearPosition: 0,
      throttleCommand: 1, afterburnerCommand: 1, alphaStallRad: 0.38, afterburnerMinThrottle: 0.85,
      numericalGuard: false,
    };
    expect(computeWarnings({ ...base, mach: 6.95 }).some((w) => w.code === 'mach-high')).toBe(false);
    const high = computeWarnings({ ...base, mach: 7.05 }).find((w) => w.code === 'mach-high');
    expect(high).toBeTruthy();
    expect(high!.limit).toBe(7.0);
  });
});
