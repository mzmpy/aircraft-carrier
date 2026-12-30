import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WIND_CONFIG,
  SURFACE_DEFLECTION_LIMITS_DEG,
  SURFACE_IDS,
  type AircraftVisualState,
  type FlightState,
  type InspectionState,
  type SurfaceId,
  type Vec3,
  type WindConfig,
} from '../../src/shared/contracts';
import {
  IDENTITY_QUAT,
  add3,
  clamp,
  cross3,
  degToRad,
  dot3,
  flightEulerFromQuat,
  length3,
  lerp,
  normalize3,
  qConj,
  qFromAxisAngle,
  qFromHeadingPitchRoll,
  qIdentity,
  qIntegrateBodyRate,
  qMul,
  qNormalize,
  qRotateVec3,
  qSlerp,
  radToDeg,
  scale3,
  sub3,
  v3,
  wrapPi,
} from '../../src/shared/math';
import {
  aircraftVisualFromFlight,
  interpolateFlightState,
  mergeInspectionVisual,
} from '../../src/shared/interpolate';
import { hashInt2, mulberry32 } from '../../src/shared/prng';
import { sampleTerrainHeightM } from '../../src/shared/terrain';
import { sampleWindField } from '../../src/shared/wind';

const SEED = 20251028;

function expectVecClose(actual: Vec3, expected: Vec3, digits = 10): void {
  expect(actual.x).toBeCloseTo(expected.x, digits);
  expect(actual.y).toBeCloseTo(expected.y, digits);
  expect(actual.z).toBeCloseTo(expected.z, digits);
}

function makeState(): FlightState {
  const surfacesDeg = {} as Record<SurfaceId, number>;
  SURFACE_IDS.forEach((id, index) => { surfacesDeg[id] = index - 8; });
  return {
    timeSimS: 10, stepIndex: 1200, paused: false, mode: 'attract',
    positionWorldM: { x: 0, y: 1000, z: 0 },
    velocityWorldMps: { x: 0, y: 2, z: -180 },
    velocityAirWorldMps: { x: -10, y: 2, z: -174 },
    orientationWorld: qIdentity(),
    angularVelocityBodyRadS: { x: 0.01, y: -0.02, z: 0.03 },
    massKg: 48000, inertiaBodyKgM2: { x: 1650000, y: 2100000, z: 340000 },
    altitudeMSLM: 1000, aglM: 960, verticalSpeedMps: 2, airspeedMps: 180,
    mach: 0.55, dynamicPressurePa: 12000, alphaRad: 0.05, betaRad: -0.01,
    loadFactorG: 1.1, headingRad: 0, pitchRad: 0, rollRad: 0,
    throttle01: 0.7, afterburner01: 0, fuelKg: 11000, specificEnergyJPerKg: 26000,
    atmosphere: {
      altitudeM: 1000, temperatureK: 281.65, pressurePa: 89874,
      densityKgM3: 1.111, speedOfSoundMps: 336.4, dynamicViscosityPaS: 1.75e-5,
    },
    wind: {
      velocityWorldMps: { x: 10, y: 0.1, z: -6 },
      gustVelocityWorldMps: { x: 0.1, y: 0.1, z: 0.2 },
      turbulenceIntensity: 0.15,
    },
    actuators: {
      surfacesDeg, gearPosition: 0, tvcPitchDeg: 0, tvcYawDeg: 0,
      thrustN: 150000, thrustVectorBodyN: { x: 0, y: 0, z: -150000 },
    },
    forcesBodyN: { aero: { x: 0, y: 300000, z: -20000 }, thrust: { x: 0, y: 0, z: -150000 } },
    momentsBodyNm: {
      aero: { x: 10, y: 20, z: 30 }, thrust: { x: 1, y: 2, z: 3 }, total: { x: 11, y: 22, z: 33 },
    },
    warnings: [{ code: 'mach-high', severity: 'warning', labelZh: '高马赫', value: 0.9, limit: 0.85 }],
    activeAssist: 'attract',
  };
}

describe('shared math', () => {
  it('covers scalar, angle and vector helpers', () => {
    expect(clamp(-3, 0, 1)).toBe(0);
    expect(clamp(2, 0, 1)).toBe(1);
    expect(lerp(2, 6, 0.25)).toBe(3);
    expect(radToDeg(degToRad(37.5))).toBeCloseTo(37.5, 12);
    expect(wrapPi(Math.PI)).toBe(Math.PI);
    expect(wrapPi(-Math.PI)).toBe(Math.PI);
    expect(wrapPi(3 * Math.PI)).toBe(Math.PI);
    expect(wrapPi(1.5 * Math.PI)).toBeCloseTo(-0.5 * Math.PI, 12);
    expect(wrapPi(-1.5 * Math.PI)).toBeCloseTo(0.5 * Math.PI, 12);
    expect(wrapPi(2 * Math.PI)).toBe(0);
    expectVecClose(add3(v3(1, 2, 3), v3(4, -5, 6)), v3(5, -3, 9));
    expectVecClose(sub3(v3(1, 2, 3), v3(4, -5, 6)), v3(-3, 7, -3));
    expectVecClose(scale3(v3(1, -2, 3), 2), v3(2, -4, 6));
    expect(dot3(v3(1, 2, 3), v3(4, -5, 6))).toBe(12);
    expectVecClose(cross3(v3(1, 0, 0), v3(0, 1, 0)), v3(0, 0, 1));
    expect(length3(v3(3, 4, 12))).toBe(13);
    expectVecClose(normalize3(v3(0, 0, -10)), v3(0, 0, -1));
    expect(normalize3(v3(0, 0, 0))).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('implements the Hamilton quaternion algebra and rotation convention', () => {
    expect(qIdentity()).toEqual(IDENTITY_QUAT);
    expect(qNormalize({ x: 0, y: 0, z: 0, w: 0 })).toBe(IDENTITY_QUAT);
    expect(qFromAxisAngle(v3(0, 0, 0), 1.2)).toBe(IDENTITY_QUAT);
    expect(qNormalize({ x: 0, y: 3, z: 0, w: 4 })).toEqual({ x: 0, y: 0.6, z: 0, w: 0.8 });
    expect(qConj({ x: 1, y: 2, z: 3, w: 4 })).toEqual({ x: -1, y: -2, z: -3, w: 4 });
    const q90z = qFromAxisAngle(v3(0, 0, 1), Math.PI / 2);
    expectVecClose(qRotateVec3(q90z, v3(1, 0, 0)), v3(0, 1, 0));
    const a = qFromAxisAngle(v3(0, 1, 0), 0.7);
    const b = qFromAxisAngle(v3(1, 0, 0), -0.3);
    const v = v3(1, -2, 0.5);
    expectVecClose(qRotateVec3(qMul(a, b), v), qRotateVec3(a, qRotateVec3(b, v)));
    expectVecClose(qRotateVec3(qMul(a, qConj(a)), v), v);
  });

  it('builds heading/pitch/roll attitudes and respects right wing down positive roll', () => {
    const north = qRotateVec3(qFromHeadingPitchRoll(0, 0, 0), v3(0, 0, -1));
    expectVecClose(north, v3(0, 0, -1));
    const east = qRotateVec3(qFromHeadingPitchRoll(Math.PI / 2, 0, 0), v3(0, 0, -1));
    expectVecClose(east, v3(1, 0, 0));
    const pitchedUp = qRotateVec3(qFromHeadingPitchRoll(0, degToRad(10), 0), v3(0, 0, -1));
    expect(pitchedUp.y).toBeGreaterThan(0);
    const rightWing = qRotateVec3(qFromHeadingPitchRoll(0, 0, degToRad(20)), v3(1, 0, 0));
    expect(rightWing.y).toBeLessThan(0);
    const upAtRightBank = qRotateVec3(qFromHeadingPitchRoll(0, 0, Math.PI / 2), v3(0, 1, 0));
    expectVecClose(upAtRightBank, v3(1, 0, 0));
  });

  it('round-trips all non-singular Euler attitudes within 1e-9', () => {
    for (const headingDeg of [0, 30, 90, 180, 270, 359]) {
      for (const pitchDeg of [-35, 0, 20]) {
        for (const rollDeg of [-60, 0, 45]) {
          const q = qFromHeadingPitchRoll(degToRad(headingDeg), degToRad(pitchDeg), degToRad(rollDeg));
          const e = flightEulerFromQuat(q);
          expect(Math.abs(wrapPi(e.headingRad - degToRad(headingDeg)))).toBeLessThan(1e-9);
          expect(Math.abs(e.pitchRad - degToRad(pitchDeg))).toBeLessThan(1e-9);
          expect(Math.abs(wrapPi(e.rollRad - degToRad(rollDeg)))).toBeLessThan(1e-9);
        }
      }
    }
  });

  it('returns deterministic gimbal-lock fallbacks at vertical pitch', () => {
    const up = flightEulerFromQuat(qFromHeadingPitchRoll(0.4, Math.PI / 2, 0.5));
    expect(up.headingRad).toBe(0);
    expect(up.pitchRad).toBeCloseTo(Math.PI / 2, 12);
    expect(up.rollRad).toBe(0);
    const down = flightEulerFromQuat(qFromHeadingPitchRoll(0.4, -Math.PI / 2, 0.5));
    expect(down.headingRad).toBe(0);
    expect(down.pitchRad).toBeCloseTo(-Math.PI / 2, 12);
    expect(down.rollRad).toBe(0);
  });

  it('slerps the shortest arc, clamps t and normalizes its output', () => {
    const a = qFromHeadingPitchRoll(degToRad(359), 0, 0);
    const b = qFromHeadingPitchRoll(degToRad(1), 0, 0);
    const mid = qSlerp(a, b, 0.5);
    expect(Math.abs(wrapPi(flightEulerFromQuat(mid).headingRad))).toBeLessThan(degToRad(1e-6));
    expect(Math.hypot(mid.x, mid.y, mid.z, mid.w)).toBeCloseTo(1, 12);
    const q = qFromAxisAngle(v3(0.2, 1, -0.4), 0.8);
    const negated = { x: -q.x, y: -q.y, z: -q.z, w: -q.w };
    const same = qSlerp(q, negated, 0.5);
    expect(same.x).toBeCloseTo(q.x, 10);
    expect(same.y).toBeCloseTo(q.y, 10);
    expect(same.z).toBeCloseTo(q.z, 10);
    expect(same.w).toBeCloseTo(q.w, 10);
    const start = qSlerp(a, b, -1);
    const end = qSlerp(a, b, 2);
    expect(start.w).toBeCloseTo(a.w, 10);
    expect(Math.abs(end.w)).toBeCloseTo(Math.abs(b.w), 10);
  });

  it('integrates body rates on the right and matches the quaternion derivative', () => {
    const q = qFromHeadingPitchRoll(0.4, 0.2, -0.1);
    const omega = v3(0.3, -0.2, 0.5);
    const dt = 1e-5;
    const next = qIntegrateBodyRate(q, omega, dt);
    expect(Math.hypot(next.x, next.y, next.z, next.w)).toBeCloseTo(1, 12);
    const derivative = {
      x: 0.5 * (q.w * omega.x + q.y * omega.z - q.z * omega.y),
      y: 0.5 * (q.w * omega.y - q.x * omega.z + q.z * omega.x),
      z: 0.5 * (q.w * omega.z + q.x * omega.y - q.y * omega.x),
      w: 0.5 * (-q.x * omega.x - q.y * omega.y - q.z * omega.z),
    };
    expect((next.x - q.x) / dt).toBeCloseTo(derivative.x, 4);
    expect((next.y - q.y) / dt).toBeCloseTo(derivative.y, 4);
    expect((next.z - q.z) / dt).toBeCloseTo(derivative.z, 4);
    expect((next.w - q.w) / dt).toBeCloseTo(derivative.w, 4);
    const step = qIntegrateBodyRate(qIdentity(), v3(0, 0, 0.1), 0.01);
    expectVecClose(qRotateVec3(step, v3(1, 0, 0)), v3(Math.cos(0.001), Math.sin(0.001), 0));
  });
});

describe('shared flight interpolation and visual mapping', () => {
  it('interpolates continuous fields, takes discrete fields from b and never mutates inputs', () => {
    const a = makeState();
    a.paused = true;
    const b = structuredClone(a);
    b.timeSimS = 10.4; b.stepIndex = 1248; b.paused = false; b.mode = 'manual';
    b.positionWorldM = { x: 40, y: 1004, z: -20 };
    b.velocityWorldMps = { x: 4, y: 6, z: -184 };
    b.velocityAirWorldMps = { x: -2, y: 6, z: -178 };
    b.orientationWorld = qFromHeadingPitchRoll(Math.PI / 4, 0.2, -0.1);
    b.angularVelocityBodyRadS = { x: 0.05, y: -0.06, z: 0.07 };
    b.massKg = 47000; b.inertiaBodyKgM2 = { x: 1500000, y: 2000000, z: 300000 };
    b.altitudeMSLM = 1004; b.aglM = 964; b.verticalSpeedMps = 6; b.airspeedMps = 200;
    b.mach = 0.6; b.dynamicPressurePa = 16000; b.alphaRad = 0.09; b.betaRad = -0.03;
    b.loadFactorG = 2.1; b.throttle01 = 0.9; b.afterburner01 = 0.4; b.fuelKg = 10900;
    b.specificEnergyJPerKg = 30000;
    b.atmosphere.temperatureK = 281.25; b.atmosphere.densityKgM3 = 1.1;
    b.wind.velocityWorldMps = { x: 14, y: 0.5, z: -4 };
    b.wind.turbulenceIntensity = 0.35;
    b.actuators.gearPosition = 1; b.actuators.tvcPitchDeg = 8; b.actuators.tvcYawDeg = -4;
    b.actuators.thrustN = 170000; b.actuators.thrustVectorBodyN = { x: 100, y: -300, z: -170000 };
    for (const id of SURFACE_IDS) b.actuators.surfacesDeg[id] += 4;
    b.forcesBodyN.aero = { x: 5, y: 330000, z: -10000 };
    b.momentsBodyNm.total = { x: 21, y: 42, z: 63 };
    b.warnings = [{ code: 'alpha-high', severity: 'caution', labelZh: '迎角偏高', value: 0.33, limit: 0.3 }];
    b.activeAssist = 'manual-sas';
    const aBefore = JSON.stringify(a);
    const bBefore = JSON.stringify(b);
    const out = interpolateFlightState(a, b, 0.25);
    expect(out.timeSimS).toBeCloseTo(10.1, 12);
    expect(out.stepIndex).toBe(1248);
    expect(out.paused).toBe(b.paused);
    expect(out.mode).toBe('manual');
    expect(out.activeAssist).toBe('manual-sas');
    expectVecClose(out.positionWorldM, v3(10, 1001, -5));
    expectVecClose(out.velocityWorldMps, v3(1, 3, -181));
    expectVecClose(out.velocityAirWorldMps, v3(-8, 3, -175));
    expect(out.massKg).toBeCloseTo(47750, 10);
    expect(out.alphaRad).toBeCloseTo(0.06, 12);
    expect(out.loadFactorG).toBeCloseTo(1.35, 12);
    expect(out.afterburner01).toBeCloseTo(0.1, 12);
    expect(out.atmosphere.temperatureK).toBeCloseTo(281.55, 12);
    expect(out.wind.turbulenceIntensity).toBeCloseTo(0.2, 12);
    expectVecClose(out.wind.velocityWorldMps, v3(11, 0.2, -5.5));
    expect(out.actuators.gearPosition).toBeCloseTo(0.25, 12);
    expect(out.actuators.tvcPitchDeg).toBeCloseTo(2, 12);
    expect(out.actuators.thrustN).toBeCloseTo(155000, 10);
    for (const id of SURFACE_IDS) expect(out.actuators.surfacesDeg[id]).toBeCloseTo(a.actuators.surfacesDeg[id] + 1, 12);
    expect(out.actuators.surfacesDeg).not.toBe(a.actuators.surfacesDeg);
    expect(out.orientationWorld).not.toBe(a.orientationWorld);
    expect(out.warnings).toEqual(b.warnings);
    expect(out.warnings[0]).not.toBe(b.warnings[0]);
    expect(JSON.stringify(a)).toBe(aBefore);
    expect(JSON.stringify(b)).toBe(bBefore);
    expect(JSON.stringify(b)).toBe(bBefore);
  });

  it('slerps orientation across 359 degrees to 1 degree without the long way round', () => {
    const a = makeState();
    a.orientationWorld = qFromHeadingPitchRoll(degToRad(359), 0, 0);
    a.headingRad = degToRad(359);
    const b = structuredClone(a);
    b.orientationWorld = qFromHeadingPitchRoll(degToRad(1), 0, 0);
    b.headingRad = degToRad(1);
    b.paused = true;
    const mid = interpolateFlightState(a, b, 0.5);
    expect(Math.abs(wrapPi(mid.headingRad))).toBeLessThan(degToRad(1e-6));
    expect(mid.paused).toBe(true);
    expect(mid.headingRad).toBeGreaterThanOrEqual(0);
    expect(mid.headingRad).toBeLessThan(2 * Math.PI);
    expect(Math.hypot(mid.orientationWorld.x, mid.orientationWorld.y, mid.orientationWorld.z, mid.orientationWorld.w)).toBeCloseTo(1, 12);
  });

  it('builds a fresh visual state from flight and clones its surfaces', () => {
    const s = makeState();
    s.actuators.gearPosition = 0.6; s.actuators.tvcPitchDeg = -7; s.actuators.tvcYawDeg = 3;
    s.throttle01 = 0.82; s.afterburner01 = 0.3; s.airspeedMps = 222; s.atmosphere.pressurePa = 76543;
    const visual = aircraftVisualFromFlight(s);
    expect(visual.gearPosition01).toBe(0.6);
    expect(visual.tvcPitchDeg).toBe(-7);
    expect(visual.tvcYawDeg).toBe(3);
    expect(visual.throttle01).toBe(0.82);
    expect(visual.afterburner01).toBe(0.3);
    expect(visual.speedMps).toBe(222);
    expect(visual.ambientPressurePa).toBe(76543);
    expect(visual.canopyOpen01).toBe(0);
    expect(visual.lightsOn).toBe(true);
    expect(visual.surfacesDeg).toEqual(s.actuators.surfacesDeg);
    expect(visual.surfacesDeg).not.toBe(s.actuators.surfacesDeg);
    visual.surfacesDeg['ctr-5'] = 999;
    expect(s.actuators.surfacesDeg['ctr-5']).not.toBe(999);
    const open = aircraftVisualFromFlight(s, { canopyOpen01: 0.9, lightsOn: false });
    expect(open.canopyOpen01).toBe(0.9);
    expect(open.lightsOn).toBe(false);
  });

  it('applies and clamps inspection overrides on a copy, leaving unspecified values alone', () => {
    const base = aircraftVisualFromFlight(makeState());
    base.surfacesDeg['elv-l-1'] = 3; base.surfacesDeg['sbr-l-up'] = 5; base.surfacesDeg['ctr-3'] = 4;
    const inspection: InspectionState = {
      selectedPartId: 'canopy', hotspotsVisible: true, gearOverride01: 0.4, canopyOpen01: 0.8,
      surfaceOverridesDeg: { 'elv-l-1': 99, 'sbr-l-up': -10, 'ctr-3': 12.5 },
      tvcPitchOverrideDeg: -15, tvcYawOverrideDeg: 10,
    };
    const before = JSON.stringify(base);
    const out = mergeInspectionVisual(base, inspection);
    expect(out).not.toBe(base);
    expect(out.surfacesDeg).not.toBe(base.surfacesDeg);
    expect(out.surfacesDeg['elv-l-1']).toBe(SURFACE_DEFLECTION_LIMITS_DEG['elv-l-1'].max);
    expect(out.surfacesDeg['sbr-l-up']).toBe(SURFACE_DEFLECTION_LIMITS_DEG['sbr-l-up'].min);
    expect(out.surfacesDeg['ctr-3']).toBe(12.5);
    expect(out.surfacesDeg['ctr-5']).toBe(base.surfacesDeg['ctr-5']);
    expect(out.gearPosition01).toBe(0.4);
    expect(out.canopyOpen01).toBe(0.8);
    expect(out.tvcPitchDeg).toBe(-15);
    expect(out.tvcYawDeg).toBe(10);
    expect(JSON.stringify(base)).toBe(before);
    const untouched = mergeInspectionVisual(base, {
      ...inspection, gearOverride01: null, tvcPitchOverrideDeg: null, tvcYawOverrideDeg: null,
      surfaceOverridesDeg: {}, canopyOpen01: 0.2,
    });
    expect(untouched.gearPosition01).toBe(base.gearPosition01);
    expect(untouched.tvcPitchDeg).toBe(base.tvcPitchDeg);
    expect(untouched.tvcYawDeg).toBe(base.tvcYawDeg);
    expect(untouched.canopyOpen01).toBe(0.2);
    expect(untouched.surfacesDeg).toEqual(base.surfacesDeg);
  });
});

describe('shared deterministic randomness and terrain', () => {
  it('replays mulberry32 exactly and emits values in [0, 1)', () => {
    const prefix = mulberry32(SEED);
    const expected = [0.6607201024889946, 0.9672542738262564, 0.2503387366887182, 0.45228427508845925, 0.7796756804455072];
    for (const value of expected) expect(prefix()).toBe(value);
    const a = mulberry32(SEED);
    const b = mulberry32(SEED);
    for (let i = 0; i < 64; i += 1) {
      const va = a();
      const vb = b();
      expect(vb).toBe(va);
      expect(vb).toBeGreaterThanOrEqual(0);
      expect(vb).toBeLessThan(1);
    }
    expect(mulberry32(SEED + 1)()).not.toBe(mulberry32(SEED)());
  });

  it('hashes integer coordinates deterministically without sin-based variation', () => {
    expect(hashInt2(0, 0, SEED)).toBe(0.27549751405604184);
    expect(hashInt2(-3, 10, SEED)).toBe(0.8925498649477959);
    expect(hashInt2(-3, 10, SEED)).toBe(hashInt2(-3, 10, SEED));
    for (let i = -10; i <= 10; i += 1) {
      const h = hashInt2(i, i * 7, SEED);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(1);
    }
  });

  it('returns exactly 40 m across the dry lake and negative sea height in the far east', () => {
    for (const [x, z] of [[0, 0], [9000, 0], [0, -9000], [-5000, 4000], [4000, 4000]]) {
      expect(sampleTerrainHeightM(x, z, SEED)).toBe(40);
    }
    expect(sampleTerrainHeightM(35000, 0, SEED)).toBe(-145);
    expect(sampleTerrainHeightM(60000, 12000, SEED)).toBeLessThan(0);
    expect(sampleTerrainHeightM(0, 0, SEED)).toBe(sampleTerrainHeightM(0, 0, SEED));
  });

  it('stays finite, bounded, continuous and deterministic over the wider range', () => {
    let min = Infinity;
    let max = -Infinity;
    for (let x = -60000; x <= 60000; x += 5000) {
      for (let z = -60000; z <= 60000; z += 5000) {
        const h = sampleTerrainHeightM(x + 12.25, z - 7.5, SEED);
        expect(Number.isFinite(h)).toBe(true);
        expect(h).toBeGreaterThanOrEqual(-160);
        expect(h).toBeLessThanOrEqual(4200);
        expect(sampleTerrainHeightM(x + 12.25, z - 7.5, SEED)).toBe(h);
        min = Math.min(min, h);
        max = Math.max(max, h);
      }
    }
    expect(max).toBeGreaterThan(500);
    expect(min).toBeLessThan(0);
    expect(Math.abs(sampleTerrainHeightM(9001, 0, SEED) - sampleTerrainHeightM(9000, 0, SEED))).toBeLessThan(0.01);
    expect(sampleTerrainHeightM(12000, -12000, SEED + 1)).not.toBe(sampleTerrainHeightM(12000, -12000, SEED));
  });
});

describe('shared wind field', () => {
  const calm: WindConfig = { ...DEFAULT_WIND_CONFIG, turbulence: 0 };

  it('is exactly zero when disabled, including turbulence intensity', () => {
    const out = sampleWindField(v3(100, 5000, -200), 4.2, { ...DEFAULT_WIND_CONFIG, enabled: false, turbulence: 1 });
    expect(out).toEqual({
      velocityWorldMps: { x: 0, y: 0, z: 0 },
      gustVelocityWorldMps: { x: 0, y: 0, z: 0 },
      turbulenceIntensity: 0,
    });
  });

  it('has exact zero gusts with zero turbulence and follows east/north sign conventions', () => {
    const out = sampleWindField(v3(100, 10000, 200), 4.2, { ...calm, prevailingEastMps: 10, prevailingNorthMps: 6, altitudeGainPer10km: 0.35 });
    expect(out.gustVelocityWorldMps).toEqual({ x: 0, y: 0, z: 0 });
    expect(out.turbulenceIntensity).toBe(0);
    expect(out.velocityWorldMps.x).toBeCloseTo(13.5, 12);
    expect(out.velocityWorldMps.y).toBe(0);
    expect(out.velocityWorldMps.z).toBeCloseTo(-8.1, 12);
    const clamped = sampleWindField(v3(0, 30000, 0), 0, { ...calm, prevailingEastMps: 10, prevailingNorthMps: 0 });
    expect(clamped.velocityWorldMps.x).toBeCloseTo(17, 12);
    const below = sampleWindField(v3(0, -50, 0), 0, { ...calm, prevailingEastMps: 10, prevailingNorthMps: 0 });
    expect(below.velocityWorldMps.x).toBeCloseTo(10, 12);
    const still = sampleWindField(v3(0, 0, 0), 0, { ...calm, prevailingEastMps: 0, prevailingNorthMps: 0 });
    expect(still).toEqual({ velocityWorldMps: { x: 0, y: 0, z: 0 }, gustVelocityWorldMps: { x: 0, y: 0, z: 0 }, turbulenceIntensity: 0 });
  });

  it('keeps gusts bounded, deterministic and consistent with the total wind sum', () => {
    for (const turbulence of [0.01, 0.15, 1, 3, -2]) {
      const cfg: WindConfig = { ...DEFAULT_WIND_CONFIG, turbulence };
      const intensity = clamp(turbulence, 0, 1);
      const out = sampleWindField(v3(3210, 2500, -8800), 123.456, cfg);
      const A = 12 * intensity;
      expect(out.turbulenceIntensity).toBe(intensity);
      expect(Math.abs(out.gustVelocityWorldMps.x)).toBeLessThanOrEqual(A + 1e-12);
      expect(Math.abs(out.gustVelocityWorldMps.y)).toBeLessThanOrEqual(0.6 * A + 1e-12);
      expect(Math.abs(out.gustVelocityWorldMps.z)).toBeLessThanOrEqual(A + 1e-12);
      expect(out.velocityWorldMps.x).toBeCloseTo(10 * 1.0875 + 0 + out.gustVelocityWorldMps.x, 10);
      expect(out.velocityWorldMps.y).toBeCloseTo(out.gustVelocityWorldMps.y, 12);
      expect(out.velocityWorldMps.z).toBeCloseTo(-6 * 1.0875 + out.gustVelocityWorldMps.z, 10);
      if (intensity === 0) expect(out.gustVelocityWorldMps).toEqual({ x: 0, y: 0, z: 0 });
      expect(sampleWindField(v3(3210, 2500, -8800), 123.456, cfg)).toEqual(out);
    }
  });

  it('is continuous in time and changes the gust with advection and phase seed', () => {
    const cfg: WindConfig = { ...DEFAULT_WIND_CONFIG, turbulence: 0.5 };
    const at = (t: number, c: WindConfig = cfg) => sampleWindField(v3(400, 700, -300), t, c);
    const a = at(1);
    const b = at(1 + 1e-5);
    expect(Math.abs(b.gustVelocityWorldMps.x - a.gustVelocityWorldMps.x)).toBeLessThan(1e-5);
    expect(at(2)).not.toEqual(a);
    expect(at(1, { ...cfg, seed: cfg.seed + 5 })).not.toEqual(a);
    const defaultOut = sampleWindField(v3(0, 0, 0), 0, DEFAULT_WIND_CONFIG);
    expect(DEFAULT_WIND_CONFIG).toMatchObject({ enabled: true, prevailingEastMps: 10, prevailingNorthMps: 6, turbulence: 0.15, altitudeGainPer10km: 0.35, seed: SEED });
    expect(defaultOut.turbulenceIntensity).toBe(0.15);
  });
});
