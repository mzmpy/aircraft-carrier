import { describe, expect, it } from 'vitest';
import {
  DEFAULT_AIRCRAFT_CONFIG,
  FIXED_DT_S,
  G0_MPS2,
  ISA_RHO0,
  P2_GEOMETRY,
  SURFACE_IDS,
  type AircraftConfig,
  type SurfaceId,
} from '../../src/shared/contracts';
import { clamp } from '../../src/shared/math';
import { createSimEngine } from '../../src/sim';
import { sampleISAAtmosphere } from '../../src/sim/atmosphere';
import {
  attachedPitchMomentCoefficient,
  computeAero,
  dragCoefficient,
  liftCoefficient,
  stallBlendFor,
  zeroLiftDragCoefficient,
  type AeroEvaluationInput,
} from '../../src/sim/aero';
import {
  computeThrustMoment,
  computeThrustTarget,
  computeThrustVector,
  fuelFlowKgPerS,
  nozzleZBodyM,
} from '../../src/sim/propulsion';
import { pitchTrimStickFromAlpha } from '../../src/sim/aero';

const config: AircraftConfig = DEFAULT_AIRCRAFT_CONFIG;
const windOff = { windConfig: { enabled: false, turbulence: 0 } } as const;

function surfaces(patch: Partial<Record<SurfaceId, number>> = {}): Record<SurfaceId, number> {
  const rec = {} as Record<SurfaceId, number>;
  for (const id of SURFACE_IDS) rec[id] = 0;
  return Object.assign(rec, patch);
}

function vel(alpha: number, beta: number, speed: number) {
  return {
    x: speed * Math.sin(beta),
    y: -speed * Math.sin(alpha) * Math.cos(beta),
    z: -speed * Math.cos(alpha) * Math.cos(beta),
  };
}

function aero(opts: {
  alpha?: number; beta?: number; speed?: number; altitude?: number; time?: number;
  omega?: { x: number; y: number; z: number }; surf?: Partial<Record<SurfaceId, number>>;
  gear?: number; cfg?: AircraftConfig;
}) {
  const alpha = opts.alpha ?? 0;
  const beta = opts.beta ?? 0;
  const speed = opts.speed ?? 180;
  const atmosphere = sampleISAAtmosphere(opts.altitude ?? 1000);
  const input: AeroEvaluationInput = {
    vAirBody: vel(alpha, beta, speed),
    omegaBody: opts.omega ?? { x: 0, y: 0, z: 0 },
    timeSimS: opts.time ?? 0,
    atmosphere,
    config: opts.cfg ?? config,
    surfacesDeg: surfaces(opts.surf),
    gearPosition: opts.gear ?? 0,
  };
  return { result: computeAero(input), speed, atmosphere, qS: 0.5 * atmosphere.densityKgM3 * speed * speed * config.geometry.referenceAreaM2 };
}

describe('aerodynamics — SIM assumptions respond physically', () => {
  it('lift rises with alpha below stall and drag grows with alpha', () => {
    const a1 = aero({ alpha: 0.05 });
    const a2 = aero({ alpha: 0.2 });
    const a3 = aero({ alpha: 0.34 });
    expect(a1.result.cl).toBeGreaterThan(0);
    expect(a2.result.cl).toBeGreaterThan(a1.result.cl);
    expect(a3.result.cl).toBeGreaterThan(a2.result.cl);
    expect(a3.result.cl).toBeLessThanOrEqual(config.aero.clMax + 1e-9);
    expect(a1.result.forceBody.y).toBeGreaterThan(0);
    expect(a1.result.forceBody.z).toBeGreaterThan(0); // drag dominates at small alpha → force points aft (+Z)
    expect(a3.result.cd).toBeGreaterThan(a1.result.cd); // drag coefficient rises with alpha
    // Drag projected along the air-relative velocity direction also grows.
    const dragAt = (alpha: number): { along: number; res: ReturnType<typeof aero> } => {
      const res = aero({ alpha });
      const vh = vel(alpha, 0, 1);
      const f = res.result.forceBody;
      return { along: -(f.x * vh.x + f.y * vh.y + f.z * vh.z), res };
    };
    expect(dragAt(0.34).along).toBeGreaterThan(dragAt(0.05).along);
    const liftPart = a2.qS * a2.result.cl * Math.cos(0.2);
    expect(a2.result.forceBody.y).toBeGreaterThan(liftPart);
    expect(a2.result.forceBody.y).toBeLessThan(liftPart * 1.2); // lift + drag's body-up component
    // q · S scaling: doubling speed quadruples the aero force at the same attitude.
    const fast = aero({ alpha: 0.2, speed: 360 });
    expect(fast.result.forceBody.y / a2.result.forceBody.y).toBeCloseTo(4, 2); // tiny wave-drag change at Mach 1.06
  });

  it('reaches CLmax at the stall alpha then transitions to a flat-plate curve with more drag', () => {
    const stall = config.aero.alphaStallRad;
    expect(liftCoefficient(stall, config)).toBeCloseTo(config.aero.clMax, 9);
    expect(liftCoefficient(stall - 1e-4, config)).toBeCloseTo(config.aero.clMax, 4);
    const post = liftCoefficient(stall + 0.3, config);
    expect(post).toBeLessThan(config.aero.clMax);
    expect(stallBlendFor(stall, config)).toBe(0);
    expect(stallBlendFor(stall + 0.3, config)).toBe(1);
    expect(dragCoefficient(stall + 0.3, 0.4, post, 0, 1, config)).toBeGreaterThan(
      dragCoefficient(stall - 0.05, 0.4, liftCoefficient(stall - 0.05, config), 0, 0, config),
    );
    // Near-odd symmetry: CL(a) + CL(-a) ≈ 2·cl0 in the linear region.
    expect(liftCoefficient(0.2, config) + liftCoefficient(-0.2, config)).toBeCloseTo(2 * config.aero.cl0, 6);
    for (let a = -1.2; a < 1.2; a += 0.05) {
      expect(Number.isFinite(liftCoefficient(a, config))).toBe(true);
    }
  });

  it('zero-lift drag has a smooth transonic wave-drag rise (CD0 subsonic → supersonic)', () => {
    expect(zeroLiftDragCoefficient(0.5, config)).toBeCloseTo(config.aero.cd0Subsonic, 9);
    expect(zeroLiftDragCoefficient(1.6, config)).toBeCloseTo(config.aero.cd0Supersonic, 9);
    let prev = zeroLiftDragCoefficient(0.8, config);
    for (let m = 0.82; m < 1.4; m += 0.02) {
      const cur = zeroLiftDragCoefficient(m, config);
      expect(cur).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = cur;
    }
    const atStall = aero({ alpha: 0.5, speed: 200 });
    const sameAttitudeSlower = aero({ alpha: 0.5, speed: 100 });
    expect(atStall.result.cd).toBeGreaterThanOrEqual(sameAttitudeSlower.result.cd - 1e-9);
  });

  it('positive beta gives a leftward side force, weathercock yaw and a small dihedral roll', () => {
    const pos = aero({ beta: 0.1, alpha: 0 });
    const neg = aero({ beta: -0.1, alpha: 0 });
    expect(pos.result.forceBody.x).toBeLessThan(0);
    expect(neg.result.forceBody.x).toBeGreaterThan(0);
    const expectedSide = pos.qS * (-config.aero.sideForceBetaSlope * 0.1) * Math.cos(0.1);
    expect(Math.abs(pos.result.forceBody.x - expectedSide)).toBeLessThan(Math.abs(expectedSide) * 0.05);
    expect(pos.result.momentBody.y).toBeLessThan(0);
    expect(pos.result.momentBody.z).toBeGreaterThan(0);
    expect(neg.result.momentBody.y).toBeGreaterThan(0);
  });

  it('static pitch stability and pitch damping restore alpha and omega_x', () => {
    const a = aero({ alpha: 0.1, altitude: 3000 });
    const expectedMx = a.qS * config.geometry.referenceChordM * attachedPitchMomentCoefficient(0.1, config);
    expect(a.result.momentBody.x).toBeCloseTo(expectedMx, 0);
    expect(a.result.momentBody.x).toBeLessThan(0);
    const damp = aero({ alpha: 0.1, altitude: 3000, omega: { x: 0.2, y: 0, z: 0 } });
    expect(damp.result.momentBody.x).toBeLessThan(a.result.momentBody.x);
    // Damping moments oppose ω_y and ω_z in the body right-hand convention.
    expect(aero({ alpha: 0.05, omega: { x: 0, y: 0.2, z: 0 } }).result.momentBody.y).toBeLessThan(0);
    expect(aero({ alpha: 0.05, omega: { x: 0, y: 0, z: 0.2 } }).result.momentBody.z).toBeLessThan(0);
    // The static-margin sign is restoring: positive alpha → negative Mx.
    expect(attachedPitchMomentCoefficient(0.05, config)).toBeLessThan(0);
  });

  it('elevons, split panels and gear change forces/moments in the documented directions', () => {
    const base = aero({ alpha: 0.05 });
    const teUp = aero({ alpha: 0.05, surf: { 'elv-l-1': -11, 'elv-l-2': -11, 'elv-l-3': -11, 'elv-l-4': -11, 'elv-r-1': -11, 'elv-r-2': -11, 'elv-r-3': -11, 'elv-r-4': -11 } });
    expect(teUp.result.deltaElevonDeg).toBeCloseTo(-11, 9);
    expect(teUp.result.forceBody.y).toBeLessThan(base.result.forceBody.y); // TE up reduces wing lift
    expect(teUp.result.momentBody.x).toBeGreaterThan(base.result.momentBody.x); // …and pitches the nose UP
    expect(teUp.result.momentBody.x).toBeGreaterThan(0);
    const rollRightCmd = aero({ alpha: 0.05, surf: { 'elv-l-1': 8, 'elv-l-2': 8, 'elv-l-3': 8, 'elv-l-4': 8, 'elv-r-1': -8, 'elv-r-2': -8, 'elv-r-3': -8, 'elv-r-4': -8 } });
    expect(rollRightCmd.result.momentBody.z).toBeLessThan(0); // left wing up → roll right
    const leftSBROpen = aero({ alpha: 0.05, surf: { 'sbr-l-up': 30, 'sbr-l-lo': 30 } });
    expect(leftSBROpen.result.forceBody.z).toBeGreaterThan(base.result.forceBody.z);
    expect(leftSBROpen.result.momentBody.y).toBeGreaterThan(0); // drag on the left yaws the nose left
    const rightSBROpen = aero({ alpha: 0.05, surf: { 'sbr-r-up': 30, 'sbr-r-lo': 30 } });
    expect(rightSBROpen.result.momentBody.y).toBeLessThan(0); // right drag yaws the nose right
    expect(rightSBROpen.result.forceBody.z).toBeGreaterThan(base.result.forceBody.z);
    const gearDown = aero({ alpha: 0.05, gear: 1 });
    expect(gearDown.result.forceBody.z).toBeGreaterThan(base.result.forceBody.z);
    const noEffectCfg: AircraftConfig = { ...config, aero: { ...config.aero, controlEffectivenessScale: 0 } };
    const noElevon = aero({ alpha: 0.05, surf: { 'elv-l-1': -11, 'elv-l-2': -11, 'elv-l-3': -11, 'elv-l-4': -11, 'elv-r-1': -11, 'elv-r-2': -11, 'elv-r-3': -11, 'elv-r-4': -11 }, cfg: noEffectCfg });
    expect(noElevon.result.momentBody.x).toBeCloseTo(base.result.momentBody.x, 6);
  });

  it('post-stall damping is reduced and deterministic vortex asymmetry appears only past stall', () => {
    const stall = config.aero.alphaStallRad;
    const attached = aero({ alpha: 0.1, omega: { x: 0.2, y: 0, z: 0 } });
    const attachedNoRate = aero({ alpha: 0.1 });
    const detached = aero({ alpha: stall + 0.3, omega: { x: 0.2, y: 0, z: 0 } });
    const detachedNoRate = aero({ alpha: stall + 0.3 });
    const attachedDelta = Math.abs(attached.result.momentBody.x - attachedNoRate.result.momentBody.x);
    const detachedDelta = Math.abs(detached.result.momentBody.x - detachedNoRate.result.momentBody.x);
    expect(stallBlendFor(stall + 0.3, config)).toBe(1);
    expect(detachedDelta).toBeLessThan(attachedDelta * 0.6);
    const t1 = aero({ alpha: stall + 0.3, time: 1.0 });
    const t2 = aero({ alpha: stall + 0.3, time: 1.7 });
    expect(t1.result.momentBody.x).not.toBeCloseTo(t2.result.momentBody.x, 3);
    const attachedT1 = aero({ alpha: 0.1, time: 1.0 });
    const attachedT2 = aero({ alpha: 0.1, time: 1.7 });
    expect(attachedT1.result.momentBody).toEqual(attachedT2.result.momentBody);
    // A trim-stick feed-forward helper stays finite over the whole alpha range.
    for (let a = -0.6; a <= 0.8; a += 0.05) {
      expect(Number.isFinite(pitchTrimStickFromAlpha(a, config))).toBe(true);
      expect(Math.abs(pitchTrimStickFromAlpha(a, config))).toBeLessThanOrEqual(1);
    }
  });

  it('aero coefficients remain finite from −90° to +90° alpha', () => {
    for (let a = -Math.PI / 2; a <= Math.PI / 2 + 1e-9; a += Math.PI / 24) {
      const r = aero({ alpha: a, speed: 150, altitude: 2000, omega: { x: 0.1, y: -0.1, z: 0.1 } });
      for (const v of Object.values(r.result.forceBody)) expect(Number.isFinite(v)).toBe(true);
      for (const v of Object.values(r.result.momentBody)) expect(Number.isFinite(v)).toBe(true);
    }
  });
});

describe('propulsion — SIM three-engine / afterburner / TVC model', () => {
  const atmos0 = sampleISAAtmosphere(0);
  const atmos11 = sampleISAAtmosphere(11000);
  const dryTotal = config.propulsion.engineCount * config.propulsion.dryThrustPerEngineN;
  const abTotal = config.propulsion.engineCount * config.propulsion.afterburnerThrustPerEngineN;

  it('dry, idle, afterburner gate, altitude lapse and fuel starvation targets', () => {
    const full = computeThrustTarget(1, 0, atmos0, 0.3, 1000, config);
    expect(full.tTargetN).toBeCloseTo(dryTotal, 0);
    expect(full.abEff).toBe(0);
    const idle = computeThrustTarget(0, 0, atmos0, 0.3, 1000, config);
    expect(idle.tTargetN).toBeCloseTo(dryTotal * config.propulsion.idleThrustFraction, 0);
    const gated = computeThrustTarget(0.8, 1, atmos0, 0.3, 1000, config);
    expect(gated.abEff).toBe(0);
    expect(gated.tTargetN).toBeCloseTo(dryTotal * (config.propulsion.idleThrustFraction + (1 - config.propulsion.idleThrustFraction) * 0.8), 1);
    const lit = computeThrustTarget(0.9, 1, atmos0, 0.3, 1000, config);
    expect(lit.abEff).toBe(1);
    expect(lit.tTargetN).toBeCloseTo(abTotal, 0);
    const half = computeThrustTarget(0.9, 0.5, atmos0, 0.3, 1000, config);
    expect(half.abEff).toBeCloseTo(0.5, 9);
    expect(half.tTargetN).toBeGreaterThan(dryTotal * 0.94);
    expect(half.tTargetN).toBeLessThan(abTotal);
    expect(computeThrustTarget(1, 1, atmos0, 0.3, 0, config).tTargetN).toBe(0);
    const hi = computeThrustTarget(1, 0, atmos11, 0.3, 1000, config);
    expect(hi.lapseFactor).toBeLessThan(0.7);
    expect(hi.tTargetN).toBeLessThan(full.tTargetN);
    const ram = computeThrustTarget(1, 0, atmos0, 1.6, 1000, config);
    expect(ram.lapseFactor).toBeGreaterThan(full.lapseFactor + 0.1);
  });

  it('TVC vector follows the analytic formula, with cosine loss and r×F moments', () => {
    const T = 300000;
    const p = -10;
    const y = 6;
    const tv = computeThrustVector(p, y, T, config);
    const pr = (p * Math.PI) / 180;
    const yr = (y * Math.PI) / 180;
    const cosEff = Math.cos(pr) * Math.cos(yr);
    expect(tv.cosEff).toBeCloseTo(cosEff, 12);
    expect(tv.vectorBodyN.x).toBeCloseTo(T * cosEff * Math.sin(yr) * Math.cos(pr), 6);
    expect(tv.vectorBodyN.y).toBeCloseTo(T * cosEff * Math.sin(pr), 6);
    expect(tv.vectorBodyN.z).toBeCloseTo(-T * cosEff * Math.cos(pr) * Math.cos(yr), 6);
    expect(tv.magnitudeN).toBeCloseTo(T * cosEff, 6);
    expect(tv.magnitudeN).toBeLessThan(T); // cosine thrust loss with tvcThrustCosLoss=true
    const noLoss: AircraftConfig = { ...config, propulsion: { ...config.propulsion, tvcThrustCosLoss: false } };
    expect(computeThrustVector(p, y, T, noLoss).magnitudeN).toBeCloseTo(T, 6);
    const neutral = computeThrustVector(0, 0, T, config);
    expect(neutral.vectorBodyN).toEqual({ x: 0, y: 0, z: -T });
    expect(neutral.magnitudeN).toBeCloseTo(T, 6);
    // TVC pitch negative pushes the tail down → nose-up Mx > 0 at z > 0.
    const down = computeThrustVector(-15, 0, T, config);
    const mUp = computeThrustMoment(down.vectorBodyN, config);
    expect(down.vectorBodyN.y).toBeLessThan(0);
    expect(mUp.x).toBeGreaterThan(0);
    expect(mUp.x).toBeCloseTo(P2_GEOMETRY.nozzleCenterYBodyM * down.vectorBodyN.z - nozzleZBodyM(config) * down.vectorBodyN.y, 0);
    // TVC yaw negative pushes the tail left → yaw-right My < 0.
    const left = computeThrustVector(0, -10, T, config);
    const mYaw = computeThrustMoment(left.vectorBodyN, config);
    expect(left.vectorBodyN.x).toBeLessThan(0);
    expect(mYaw.y).toBeLessThan(0);
    expect(mYaw.y).toBeCloseTo(nozzleZBodyM(config) * left.vectorBodyN.x, 0);
    expect(fuelFlowKgPerS(100000, 0, config)).toBeCloseTo(100000 * config.propulsion.tsfcDryKgPerNPerS, 12);
    expect(fuelFlowKgPerS(100000, 1, config)).toBeCloseTo(100000 * config.propulsion.tsfcAbKgPerNPerS, 12);
  });
});

describe('engine-level actuator → propulsion coupling', () => {
  it('pitch stick maps to negative TVC pitch and a nose-up thrust moment after rate limiting', () => {
    const e = createSimEngine(windOff);
    e.setMode('manual');
    e.setManualSettings({ attitudeAssist: false });
    e.setManualInput({ pitch: 1, throttle: 1, afterburner: 1 });
    for (let i = 0; i < 60; i += 1) e.step();
    const s = e.getState();
    expect(s.actuators.tvcPitchDeg).toBeLessThan(-3);
    expect(s.actuators.tvcPitchDeg).toBeGreaterThanOrEqual(-config.propulsion.tvcMaxPitchDeg - 1e-9);
    expect(s.actuators.thrustVectorBodyN.y).toBeLessThan(0);
    expect(s.momentsBodyNm.thrust.x).toBeGreaterThan(0);
    expect(s.actuators.thrustN).toBeCloseTo(Math.hypot(s.actuators.thrustVectorBodyN.x, s.actuators.thrustVectorBodyN.y, s.actuators.thrustVectorBodyN.z), 9);
    expect(s.afterburner01).toBeGreaterThan(0.2);
    // Actuator rate limit: one step from rest moves an elevon by at most 90°/s × dt.
    const fresh = createSimEngine(windOff);
    fresh.setMode('manual');
    fresh.setManualSettings({ attitudeAssist: false });
    fresh.setManualInput({ pitch: 1, throttle: 0.7 });
    fresh.step();
    const one = fresh.getState();
    expect(Math.abs(one.actuators.surfacesDeg['elv-l-1'])).toBeLessThanOrEqual(config.actuator.surfaceRateDegPerS * FIXED_DT_S + 1e-9);
    for (let i = 0; i < 60; i += 1) fresh.step();
    expect(fresh.getState().actuators.surfacesDeg['elv-l-1']).toBeLessThan(-10);
    expect(fresh.getState().actuators.surfacesDeg['sbr-l-up']).toBe(0);
  });

  it('yaw stick deflects the split panels asymmetrically and TVC yaw in the right direction', () => {
    const e = createSimEngine(windOff);
    e.setMode('manual');
    e.setManualSettings({ attitudeAssist: false, autoCoordination: false });
    e.setManualInput({ yaw: 1, throttle: 0.9 });
    for (let i = 0; i < 60; i += 1) e.step();
    const s = e.getState();
    expect(s.actuators.surfacesDeg['sbr-r-up']).toBeGreaterThan(s.actuators.surfacesDeg['sbr-l-up']);
    expect(s.actuators.surfacesDeg['sbr-r-up']).toBeLessThanOrEqual(20 + 1e-9);
    expect(s.actuators.tvcYawDeg).toBeLessThan(-3);
    expect(s.actuators.tvcYawDeg).toBeGreaterThanOrEqual(-config.propulsion.tvcMaxYawDeg - 1e-9);
    expect(s.momentsBodyNm.thrust.y).toBeLessThan(0);
    expect(s.angularVelocityBodyRadS.y).toBeLessThan(0);
  });

  it('afterburner only lights above the throttle gate and emits the documented info warning', () => {
    const e = createSimEngine(windOff);
    e.setMode('manual');
    e.setManualInput({ throttle: 0.5, afterburner: 1 });
    for (let i = 0; i < 240; i += 1) e.step();
    let s = e.getState();
    expect(s.afterburner01).toBe(0);
    expect(s.warnings.some((w) => w.code === 'afterburner-gate')).toBe(true);
    expect(s.warnings.find((w) => w.code === 'afterburner-gate')?.severity).toBe('info');
    e.setManualInput({ throttle: 0.95 });
    for (let i = 0; i < 360; i += 1) e.step();
    s = e.getState();
    expect(s.afterburner01).toBeGreaterThan(0.5);
    expect(s.warnings.some((w) => w.code === 'afterburner-gate')).toBe(false);
  });

  it('fuel burn follows TSFC and fuel starvation flames out the engines', () => {
    const e = createSimEngine({ ...windOff, config: { mass: { initialFuelKg: 22, fuelCapacityKg: 22 } } });
    e.setMode('manual');
    e.setManualInput({ throttle: 1, afterburner: 1 });
    for (let i = 0; i < 600; i += 1) e.step();
    const s = e.getState();
    expect(s.fuelKg).toBe(0);
    expect(s.afterburner01).toBeLessThan(0.5);
    expect(s.warnings.some((w) => w.code === 'fuel-starved')).toBe(true);
    expect(s.massKg).toBeCloseTo(config.mass.initialMassKg - 22, 6);
    for (let i = 0; i < 600; i += 1) e.step();
    const later = e.getState();
    expect(later.fuelKg).toBe(0);
    expect(Math.hypot(later.actuators.thrustVectorBodyN.x, later.actuators.thrustVectorBodyN.y, later.actuators.thrustVectorBodyN.z)).toBeLessThan(5000);
    expect(later.inertiaBodyKgM2.x).toBeCloseTo(config.mass.inertiaBodyKgM2.x * (later.massKg / config.mass.initialMassKg), 3);
  });
});
