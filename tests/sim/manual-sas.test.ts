import { describe, expect, it } from 'vitest';
import { createSimEngine } from '../../src/sim';
import { manualSasGainDivisor } from '../../src/sim/guidance';
import { sampleISAAtmosphere } from '../../src/sim/atmosphere';

const RAD_TO_DEG = 180 / Math.PI;

/** Regression for the high-speed 'up/down bobbing' report (first at ~330-400 m/s, then again at
 *  ~410-420 m/s). The manual pitch loop is a load-factor -> pitch-rate -> stick cascade whose
 *  gains are scheduled with dynamic pressure, so neutral SAS must stay calm from 180 m/s through
 *  the full-afterburner top speed (~420 m/s) both without wind and with the default turbulence. */
describe('manual SAS high-speed stability', () => {
  function accelerate(wind: { enabled: boolean; turbulence: number }, seconds = 150) {
    const engine = createSimEngine({
      windConfig: wind,
      initial: {
        positionWorldM: { x: 0, y: 3000, z: 0 }, headingRad: 0, pitchRad: 2 / RAD_TO_DEG, rollRad: 0,
        airspeedMps: 180, throttle: 0.7, gearDown: false,
      },
    });
    engine.setMode('manual');
    for (let i = 0; i < 5 * 120; i += 1) engine.step();
    engine.setManualInput({ throttle: 1, afterburner: 1 });
    let lateMaxQ = 0;
    let lateMinN = Infinity;
    let lateMaxN = -Infinity;
    let lateMinAlt = Infinity;
    let lateMaxAlt = -Infinity;
    let vySignChanges = 0;
    let lastVy = 0;
    let lateSamples = 0;
    for (let i = 0; i < seconds * 120; i += 1) {
      engine.step();
      const s = engine.getState();
      if (s.timeSimS < 100) continue;
      lateSamples += 1;
      lateMaxQ = Math.max(lateMaxQ, Math.abs(s.angularVelocityBodyRadS.x));
      lateMinN = Math.min(lateMinN, s.loadFactorG);
      lateMaxN = Math.max(lateMaxN, s.loadFactorG);
      lateMinAlt = Math.min(lateMinAlt, s.altitudeMSLM);
      lateMaxAlt = Math.max(lateMaxAlt, s.altitudeMSLM);
      if (lastVy !== 0 && Math.sign(s.verticalSpeedMps) !== Math.sign(lastVy) && Math.abs(s.verticalSpeedMps) > 0.15) {
        vySignChanges += 1;
      }
      if (Math.abs(s.verticalSpeedMps) > 0.15) lastVy = s.verticalSpeedMps;
    }
    return { end: engine.getState(), lateMaxQ, lateMinN, lateMaxN, lateAltSpan: lateMaxAlt - lateMinAlt, vySignChanges, lateSamples };
  }

  it('accelerates through 420 m/s without a pitch limit cycle when wind is off', () => {
    const r = accelerate({ enabled: false, turbulence: 0 });
    expect(r.end.mode).toBe('manual');
    expect(r.end.activeAssist).toBe('manual-sas');
    expect(r.end.airspeedMps).toBeGreaterThan(415);
    expect(r.lateSamples).toBeGreaterThan(1000);
    expect(r.lateMaxQ * RAD_TO_DEG, 'late pitch-rate amplitude').toBeLessThan(0.5);
    expect(r.lateMinN).toBeGreaterThan(0.85);
    expect(r.lateMaxN).toBeLessThan(1.15);
    expect(r.lateAltSpan).toBeLessThan(50);
    expect(r.vySignChanges).toBeLessThanOrEqual(1);
  });

  it('stays calm through 420 m/s with the default turbulent wind field enabled', () => {
    const r = accelerate({ enabled: true, turbulence: 0.15 });
    expect(r.end.airspeedMps).toBeGreaterThan(415);
    // Turbulence still moves the airframe, but no growing/high-frequency pitch vibration remains.
    expect(r.lateMaxQ * RAD_TO_DEG, 'late pitch-rate amplitude with wind').toBeLessThan(0.8);
    expect(r.lateMinN).toBeGreaterThan(0.75);
    expect(r.lateMaxN).toBeLessThan(1.25);
    expect(r.lateAltSpan).toBeLessThan(60);
  });

  it('keeps trimmed neutral flight calm from approach speed to 420 m/s', () => {
    const alt = 4500;
    const rho = sampleISAAtmosphere(alt).densityKgM3;
    for (const speed of [150, 240, 340, 400, 420]) {
      const qbar = 0.5 * rho * speed * speed;
      const clNeeded = (48000 * 9.80665) / (qbar * 219);
      const trimAlpha = (clNeeded - 0.05) / 2.8;
      const engine = createSimEngine({
        windConfig: { enabled: false, turbulence: 0 },
        initial: {
          positionWorldM: { x: 0, y: alt, z: 0 }, headingRad: 0, pitchRad: trimAlpha, rollRad: 0,
          airspeedMps: speed, throttle: 0.55, gearDown: false,
        },
      });
      engine.setMode('manual');
      let maxQ = 0;
      let lateQ = 0;
      let minN = Infinity;
      let maxN = -Infinity;
      for (let i = 0; i < 25 * 120; i += 1) {
        engine.step();
        const s = engine.getState();
        if (s.timeSimS < 2) continue;
        maxQ = Math.max(maxQ, Math.abs(s.angularVelocityBodyRadS.x));
        if (s.timeSimS > 8) lateQ = Math.max(lateQ, Math.abs(s.angularVelocityBodyRadS.x));
        minN = Math.min(minN, s.loadFactorG);
        maxN = Math.max(maxN, s.loadFactorG);
      }
      expect(maxQ * RAD_TO_DEG, 'pitch-rate transient at ' + speed + ' m/s').toBeLessThan(1.2);
      expect(lateQ * RAD_TO_DEG, 'late pitch-rate oscillation at ' + speed + ' m/s').toBeLessThan(0.6);
      expect(minN, 'min g at ' + speed + ' m/s').toBeGreaterThan(0.72);
      expect(maxN, 'max g at ' + speed + ' m/s').toBeLessThan(1.3);
    }
  });

  it('schedules the manual outer load-factor gain down as dynamic pressure rises', () => {
    const slow = createSimEngine({
      windConfig: { enabled: false, turbulence: 0 },
      initial: { positionWorldM: { x: 0, y: 3000, z: 0 }, headingRad: 0, pitchRad: 0, rollRad: 0, airspeedMps: 180, throttle: 0.7, gearDown: false },
    });
    slow.setMode('manual');
    const slowDiv = manualSasGainDivisor(slow.getState());
    expect(slowDiv).toBeGreaterThanOrEqual(1);
    expect(slowDiv).toBeLessThan(1.15);
    const fast = createSimEngine({
      windConfig: { enabled: false, turbulence: 0 },
      initial: { positionWorldM: { x: 0, y: 3000, z: 0 }, headingRad: 0, pitchRad: 0, rollRad: 0, airspeedMps: 420, throttle: 1, gearDown: false },
    });
    fast.setMode('manual');
    const fastDiv = manualSasGainDivisor(fast.getState());
    expect(fastDiv).toBeGreaterThan(2.0);
    expect(fastDiv).toBeLessThan(3.0);
  });
});
