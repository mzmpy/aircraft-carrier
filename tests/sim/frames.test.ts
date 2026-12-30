import { describe, expect, it } from 'vitest';
import { createSimEngine } from '../../src/sim';
import { FIXED_DT_S } from '../../src/shared/contracts';
import {
  flightEulerFromQuat,
  length3,
  qFromHeadingPitchRoll,
  qIntegrateBodyRate,
  qNormalize,
  qRotateVec3,
} from '../../src/shared/math';

const DEG = 180 / Math.PI;
const windOff = { windConfig: { enabled: false, turbulence: 0 } } as const;

describe('frames, quaternion attitude and 6-DOF state (FR-011)', () => {
  it('body → world quaternion maps heading/pitch/roll to the documented directions', () => {
    const north = qFromHeadingPitchRoll(0, 0, 0);
    const fwdN = qRotateVec3(north, { x: 0, y: 0, z: -1 });
    expect(fwdN.x).toBeCloseTo(0, 12);
    expect(fwdN.z).toBeCloseTo(-1, 12);

    const east = qFromHeadingPitchRoll(Math.PI / 2, 0, 0);
    const fwdE = qRotateVec3(east, { x: 0, y: 0, z: -1 });
    expect(fwdE.x).toBeCloseTo(1, 12);
    expect(fwdE.z).toBeCloseTo(0, 12);

    const noseUp = qRotateVec3(qFromHeadingPitchRoll(0, 0.4, 0), { x: 0, y: 0, z: -1 });
    expect(noseUp.y).toBeGreaterThan(0.35);
    const rightDown = qRotateVec3(qFromHeadingPitchRoll(0, 0, 0.5), { x: 1, y: 0, z: 0 });
    expect(rightDown.y).toBeLessThan(0);
  });

  it('reset heading/pitch/roll seeds the quaternion and the display Euler angles round-trip', () => {
    const engine = createSimEngine({ ...windOff, initial: { headingRad: 1.1, pitchRad: 0.12, rollRad: -0.2 } });
    const s = engine.getState();
    expect(s.headingRad).toBeCloseTo(1.1, 9);
    expect(s.pitchRad).toBeCloseTo(0.12, 9);
    expect(s.rollRad).toBeCloseTo(-0.2, 9);
    const e = flightEulerFromQuat(s.orientationWorld);
    expect(e.headingRad).toBeCloseTo(s.headingRad, 9);
    expect(e.pitchRad).toBeCloseTo(s.pitchRad, 9);
    expect(e.rollRad).toBeCloseTo(s.rollRad, 9);
    expect(length3({ x: 0, y: 0, z: 0 })).toBe(0);
  });

  it('keeps the quaternion unit and finite for 10,000 steps of continuous pilot input', () => {
    const engine = createSimEngine({ ...windOff, initial: { positionWorldM: { x: 0, y: 8000, z: 0 } } });
    engine.setMode('manual');
    engine.setManualInput({ throttle: 0.8 });
    let maxNormError = 0;
    let allFinite = true;
    for (let i = 0; i < 10000; i += 1) {
      const t = i * FIXED_DT_S;
      engine.setManualInput({
        pitch: 0.35 * Math.sin(0.31 * t) + 0.1 * Math.sin(1.3 * t),
        roll: 0.5 * Math.sin(0.19 * t + 0.4),
        yaw: 0.15 * Math.sin(0.23 * t),
      });
      engine.step();
      const s = engine.getState();
      const norm = Math.hypot(s.orientationWorld.x, s.orientationWorld.y, s.orientationWorld.z, s.orientationWorld.w);
      maxNormError = Math.max(maxNormError, Math.abs(norm - 1));
      if (![s.positionWorldM.x, s.positionWorldM.y, s.angularVelocityBodyRadS.x, s.alphaRad, s.loadFactorG].every(Number.isFinite)) {
        allFinite = false;
        break;
      }
      if (i % 500 === 0) {
        const e = flightEulerFromQuat(s.orientationWorld);
        expect(e.headingRad).toBeCloseTo(s.headingRad, 9);
        expect(e.pitchRad).toBeCloseTo(s.pitchRad, 9);
        expect(e.rollRad).toBeCloseTo(s.rollRad, 9);
      }
    }
    expect(allFinite).toBe(true);
    expect(maxNormError).toBeLessThan(1e-9);
    expect(engine.getState().stepIndex).toBe(10000);
  });

  it('has no Euler singularity at ±90° pitch and stays finite across it', () => {
    for (const pitch of [Math.PI / 2, -Math.PI / 2, Math.PI / 2 - 1e-7]) {
      const engine = createSimEngine({ ...windOff, initial: { positionWorldM: { x: 0, y: 7000, z: 0 }, pitchRad: pitch, airspeedMps: 220 } });
      const s0 = engine.getState();
      expect(Number.isFinite(s0.pitchRad)).toBe(true);
      expect(Math.abs(s0.pitchRad)).toBeCloseTo(Math.PI / 2, 5);
      expect(Number.isFinite(s0.rollRad)).toBe(true);
      expect(Number.isFinite(s0.headingRad)).toBe(true);
      for (let i = 0; i < 60; i += 1) engine.step();
      const s = engine.getState();
      expect(Number.isFinite(s.orientationWorld.w)).toBe(true);
      for (const key of ['headingRad', 'pitchRad', 'rollRad'] as const) expect(Number.isFinite(s[key])).toBe(true);
    }
  });

  it('integrates body rate into the quaternion (exponential map consistency)', () => {
    const q0 = qFromHeadingPitchRoll(0.3, -0.1, 0.2);
    const omega = { x: 0.2, y: -0.15, z: 0.3 };
    let q = q0;
    for (let i = 0; i < 1200; i += 1) q = qIntegrateBodyRate(q, omega, FIXED_DT_S);
    const single = qIntegrateBodyRate(q0, omega, 10);
    expect(Math.abs(Math.abs(q.x * single.x + q.y * single.y + q.z * single.z + q.w * single.w) - 1)).toBeLessThan(1e-9);
    const n = qNormalize(q);
    expect(Math.abs(Math.hypot(n.x, n.y, n.z, n.w) - 1)).toBeLessThan(1e-12);
  });

  it('pitch/roll/yaw controls create body-axis angular rates with the documented signs', () => {
    const pitchEngine = createSimEngine(windOff);
    pitchEngine.setMode('manual');
    pitchEngine.setManualSettings({ attitudeAssist: false });
    pitchEngine.setManualInput({ pitch: 0.6, throttle: 0.7 });
    for (let i = 0; i < 60; i += 1) pitchEngine.step();
    expect(pitchEngine.getState().angularVelocityBodyRadS.x).toBeGreaterThan(0);

    const rollEngine = createSimEngine(windOff);
    rollEngine.setMode('manual');
    rollEngine.setManualSettings({ attitudeAssist: false });
    rollEngine.setManualInput({ roll: 0.6, throttle: 0.7 });
    for (let i = 0; i < 60; i += 1) rollEngine.step();
    expect(rollEngine.getState().angularVelocityBodyRadS.z).toBeLessThan(0);
    expect(rollEngine.getState().rollRad).toBeGreaterThan(0);

    const yawEngine = createSimEngine(windOff);
    yawEngine.setMode('manual');
    yawEngine.setManualSettings({ attitudeAssist: false });
    yawEngine.setManualInput({ yaw: 0.8, throttle: 0.7 });
    for (let i = 0; i < 120; i += 1) yawEngine.step();
    expect(yawEngine.getState().angularVelocityBodyRadS.y).toBeLessThan(0);
  });

  it('reports the documented body-axis load factor convention (level flight ≈ 1 g)', () => {
    const engine = createSimEngine(windOff);
    engine.setMode('manual');
    for (let i = 0; i < 600; i += 1) engine.step();
    const s = engine.getState();
    expect(s.loadFactorG).toBeGreaterThan(0.75);
    expect(s.loadFactorG).toBeLessThan(1.35);
    expect(s.verticalSpeedMps).toBeCloseTo(s.velocityWorldMps.y, 12);
    expect(s.altitudeMSLM).toBe(s.positionWorldM.y);
    expect(s.mach).toBeCloseTo(s.airspeedMps / s.atmosphere.speedOfSoundMps, 12);
    expect(s.dynamicPressurePa).toBeCloseTo(0.5 * s.atmosphere.densityKgM3 * s.airspeedMps * s.airspeedMps, 9);
    expect(s.specificEnergyJPerKg).toBeCloseTo(9.80665 * s.altitudeMSLM + 0.5 * s.airspeedMps * s.airspeedMps, 9);
  });
});
