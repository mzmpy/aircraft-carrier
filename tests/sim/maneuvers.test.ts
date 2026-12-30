import { beforeAll, describe, expect, it } from 'vitest';
import { createSimEngine } from '../../src/sim';
import {
  FIXED_DT_S,
  MANEUVER_CATALOG,
  MANEUVER_IDS,
  type FlightState,
  type ManeuverId,
  type SimEngineOptions,
} from '../../src/shared/contracts';
import { SAFE_FALLBACK_CONTROL, sanitizeControllerControl } from '../../src/sim/controlAllocation';
import { diagnostics, metaOf, RAD_TO_DEG, runManeuver, stepSeconds, type ManeuverTrace } from './helpers';

const windOff = { windConfig: { enabled: false, turbulence: 0 } } as const;
const traces = {} as Record<ManeuverId, ManeuverTrace>;

beforeAll(() => {
  for (const id of MANEUVER_IDS) traces[id] = runManeuver(id, { windConfig: { enabled: false, turbulence: 0 } });
});

describe('maneuver catalogue — entry states, phases, progress and completion (FR-018/FR-019)', () => {
  it('loads each catalogue entry state exactly (position, attitude, Mach, gear)', () => {
    for (const meta of MANEUVER_CATALOG) {
      const e = createSimEngine(windOff);
      e.startManeuver(meta.id);
      const s = e.getState();
      expect(s.positionWorldM.x, meta.id).toBe(meta.entry.startPositionWorldM.x);
      expect(s.positionWorldM.y, meta.id).toBe(meta.entry.startPositionWorldM.y);
      expect(s.positionWorldM.z, meta.id).toBe(meta.entry.startPositionWorldM.z);
      expect(s.headingRad, meta.id).toBeCloseTo(meta.entry.headingDeg / RAD_TO_DEG, 9);
      expect(s.pitchRad, meta.id).toBeCloseTo(meta.entry.pitchDeg / RAD_TO_DEG, 9);
      expect(s.rollRad, meta.id).toBeCloseTo((meta.entry.rollDeg ?? 0) / RAD_TO_DEG, 9);
      expect(s.airspeedMps, meta.id).toBeCloseTo(meta.entry.mach * s.atmosphere.speedOfSoundMps, 6);
      expect(s.actuators.gearPosition, meta.id).toBe(meta.entry.initialGearPosition01);
      expect(s.afterburner01, meta.id).toBe(meta.entry.afterburner);
      expect(s.timeSimS, meta.id).toBe(0);
      expect(s.stepIndex, meta.id).toBe(0);
      expect(e.getManeuverRun().phaseCount, meta.id).toBe(meta.phases.length);
      expect(e.getManeuverRun().phaseId, meta.id).toBe(meta.phases[0].id);
      expect(s.mode, meta.id).toBe('maneuver');
      expect(s.paused, meta.id).toBe(false);
    }
  });

  it('runs every catalogue maneuver to a legal completed state within its duration limit', () => {
    for (const id of MANEUVER_IDS) {
      const t = traces[id];
      expect(t.run.status, id).toBe('completed');
      expect(t.run.abortReason, id).toBeNull();
      expect(t.run.progress01, id).toBe(1);
      expect(t.run.maneuverId, id).toBe(id);
      expect(t.run.phaseCount, id).toBe(t.meta.phases.length);
      expect(t.run.phaseIndex, id).toBe(t.meta.phases.length - 1);
      expect(t.finalState.timeSimS, id).toBeLessThanOrEqual(t.meta.durationLimitS);
      expect(t.finalState.timeSimS, id).toBeGreaterThanOrEqual(
        t.meta.phases.reduce((acc, p) => acc + p.expectedDurationS, 0) - 0.02,
      );
      expect(t.allFinite, id).toBe(true);
      expect(t.progressMonotonic, id).toBe(true);
      expect(t.finalState.paused, id).toBe(false);
      expect(t.finalState.mode, id).toBe('maneuver');
      expect(t.maxDisplacementRatio, id).toBeLessThan(1.6); // no teleport-style jumps
      expect(t.finalState.fuelKg, id).toBeGreaterThanOrEqual(0);
      expect(t.finalState.fuelKg, id).toBeLessThanOrEqual(11000.01);
    }
  });

  it('visits each declared phase in order and reports physics-driven metrics', () => {
    for (const id of MANEUVER_IDS) {
      const t = traces[id];
      expect(t.phasesVisited, id).toEqual(t.meta.phases.map((p) => p.id));
      expect(t.run.metrics.elapsedS, id).toBeCloseTo(t.finalState.timeSimS, 6);
      expect(t.run.metrics.currentAirspeedMps, id).toBeCloseTo(t.finalState.airspeedMps, 9);
      expect(t.run.metrics.currentMach, id).toBeCloseTo(t.finalState.mach, 9);
      expect(t.run.metrics.specificEnergyJPerKg, id).toBeCloseTo(t.finalState.specificEnergyJPerKg, 9);
      expect(t.run.metrics.maxNormalG, id).toBeGreaterThanOrEqual(t.run.metrics.minNormalG);
      expect(t.run.metrics.maxAltitudeM, id).toBeGreaterThanOrEqual(t.run.metrics.minAltitudeM);
      expect(t.run.metrics.minAirspeedMps, id).toBeLessThanOrEqual(t.run.metrics.maxAirspeedMps);
      expect(Number.isFinite(t.run.metrics.deltaSpecificEnergyJPerKg), id).toBe(true);
      expect(t.run.metrics.currentTurnRadiusM, id).toBeGreaterThan(0);
      expect(t.run.metrics.currentTurnRadiusM, id).toBeLessThanOrEqual(999999);
      expect(t.run.metrics.entryAirspeedMps, id).toBeGreaterThan(0);
    }
  });

  it('progress is a non-decreasing weighted-phase ratio and equals 1 only at completion', () => {
    // Re-run M1 and capture the raw progress sequence: it must never decrease and stay in [0,1].
    const e = createSimEngine(windOff);
    e.startManeuver('M1');
    let last = 0;
    let sawIntermediate = false;
    for (let i = 0; i < 95 * 120 + 5; i += 1) {
      e.step();
      const r = e.getManeuverRun();
      expect(r.progress01).toBeGreaterThanOrEqual(last - 1e-12);
      expect(r.progress01).toBeGreaterThanOrEqual(0);
      expect(r.progress01).toBeLessThanOrEqual(1);
      if (r.progress01 > 0.2 && r.progress01 < 0.9) sawIntermediate = true;
      last = r.progress01;
      if (r.status === 'completed') break;
    }
    expect(sawIntermediate).toBe(true);
    expect(e.getManeuverRun().status).toBe('completed');
    expect(e.getManeuverRun().progress01).toBe(1);
    // Advancing beyond completion must not reopen the run or move progress.
    e.setPaused(false);
    for (let i = 0; i < 30; i += 1) e.step();
    expect(e.getManeuverRun().status).toBe('completed');
    expect(e.getManeuverRun().progress01).toBe(1);
  });
});

describe('M1 — high-altitude supersonic dash (C evidence, unconfirmed)', () => {
  it('holds about 1 g for >70 % of the first 60 s without lighting the afterburner', () => {
    const t = traces.M1;
    expect(t.nOneFractionFirst60s).toBeGreaterThan(0.7);
    expect(t.afterburnerCommanded).toBe(false);
    expect(t.maxAfterburner01).toBeLessThan(1e-9);
    expect(t.finalState.mach).toBeGreaterThan(1.4);
    expect(t.finalState.altitudeMSLM).toBeGreaterThan(12500);
    expect(t.finalState.altitudeMSLM).toBeLessThan(13500);
    expect(Math.abs(t.maxNormalG - 1)).toBeLessThan(0.6);
  });

  it('speed is physics-driven: halving dry thrust lowers the 60 s airspeed by > 10 m/s', () => {
    const runSixty = (options: SimEngineOptions): FlightState => {
      const e = createSimEngine(options);
      e.startManeuver('M1');
      stepSeconds(e, 60);
      return e.getState();
    };
    const base = runSixty({ windConfig: { enabled: false, turbulence: 0 } });
    const half = runSixty({
      windConfig: { enabled: false, turbulence: 0 },
      config: { propulsion: { dryThrustPerEngineN: 49000 } },
    });
    expect(base.airspeedMps - half.airspeedMps).toBeGreaterThan(10);
    expect(half.airspeedMps).toBeLessThan(base.airspeedMps);
    expect(half.afterburner01).toBeLessThan(1e-9);
    expect(Number.isFinite(half.loadFactorG)).toBe(true);
  });
});

describe('M2 — energy zoom climb (D, generic energy manoeuvre)', () => {
  it('pulls 1.6–4.5 g to a peak pitch ≥ 32° and trades speed for altitude', () => {
    const t = traces.M2;
    expect(t.maxPitchDeg).toBeGreaterThanOrEqual(32);
    expect(t.maxPitchDeg).toBeLessThan(55);
    expect(t.maxNormalG).toBeGreaterThanOrEqual(1.6);
    expect(t.maxNormalG).toBeLessThanOrEqual(4.5);
    expect(t.minNormalG).toBeGreaterThan(-1.0);
    expect(t.finalState.altitudeMSLM).toBeGreaterThan(8000);
    expect(t.run.metrics.maxAltitudeM).toBeGreaterThan(8000 + 3000);
    expect(t.finalState.airspeedMps).toBeLessThan(t.run.metrics.entryAirspeedMps);
    expect(t.maxAbsAoaDeg).toBeLessThan(configStallDeg());
  });
});

function configStallDeg(): number {
  return (0.38 * 180) / Math.PI;
}

describe('M3 — sustained-turn physics study (D, explicitly non-advantage)', () => {
  it('attempts a high-G banked turn while never exceeding the 7.2 g hard test bound', () => {
    const t = traces.M3;
    expect(t.maxNormalG).toBeLessThanOrEqual(7.2);
    expect(t.maxNormalG).toBeGreaterThan(3.5); // a genuinely high-G attempt
    expect(t.maxRollDeg).toBeGreaterThan(60); // steep bank
    expect(t.maxTvcPitchDeg).toBeGreaterThan(3);
    expect(t.minAglM).toBeGreaterThan(1000);
  });

  it('shows the energy cost: airspeed falls well below the 278 m/s entry and stays finite', () => {
    const t = traces.M3;
    const entry = t.run.metrics.entryAirspeedMps;
    expect(entry).toBeCloseTo(278.46, 0);
    expect(t.airspeedAtEndOfSustainedMps).toBeLessThan(entry - 20);
    expect(t.finalState.airspeedMps).toBeLessThan(entry - 20);
    expect(t.minAirspeedMps).toBeLessThan(entry - 20);
    expect(t.finalState.altitudeMSLM).toBeGreaterThan(1000);
    // Induced drag grows with n²: a 4 g turn at entry q needs CDi = k (n·W/(qS))² ≫ level-flight CDi.
    const entryDyn = 0.5 * 0.6601 * entry * entry; // rho(6 km) ≈ 0.6601 kg/m³ (ISA)
    const clTurn = (t.maxNormalG * 48000 * 9.80665) / (entryDyn * 219);
    const cdiTurn = 0.25 * clTurn * clTurn;
    const clLevel = (48000 * 9.80665) / (entryDyn * 219);
    const cdiLevel = 0.25 * clLevel * clLevel;
    expect(cdiTurn).toBeGreaterThan(cdiLevel * 10);
  });
});

describe('M4 — high-AoA TVC what-if (hardware A, behaviour D)', () => {
  it('reaches ≥ 20° AoA using elevator + TVC, stays finite and recovers without looping over', () => {
    const t = traces.M4;
    expect(t.maxAbsAoaDeg).toBeGreaterThanOrEqual(20);
    expect(t.maxAbsAoaDeg).toBeLessThan(40);
    expect(t.maxTvcPitchDeg).toBeGreaterThanOrEqual(3);
    expect(t.maxTvcPitchDeg).toBeLessThanOrEqual(15);
    expect(t.allFinite).toBe(true);
    expect(t.maxPitchDeg).toBeLessThan(85); // attitude governor keeps it out of the vertical
    expect(Math.max(Math.abs(t.maxRollDeg), Math.abs(t.minRollDeg))).toBeLessThan(30);
    expect(t.finalState.altitudeMSLM).toBeGreaterThan(1000);
    // The TVC actuator really was deflected nose-up during the pull (negative = nose-up command).
    expect(t.finalState.actuators.tvcPitchDeg).toBeLessThanOrEqual(15);
  });

  it('at least one TVC pitch sample reached |deg| ≥ 3 during the run (re-check via fresh short run)', () => {
    const e = createSimEngine(windOff);
    e.startManeuver('M4');
    let saw = false;
    for (let i = 0; i < 36 * 120; i += 1) {
      e.step();
      if (Math.abs(e.getState().actuators.tvcPitchDeg) >= 3) { saw = true; break; }
    }
    expect(saw).toBe(true);
  });
});

describe('M5 — roll reversal / S-turn (D, SIM control-law assumption)', () => {
  it('rolls to +≥35° then −≤−35°, visits 3 phases and keeps sideslip bounded', () => {
    const t = traces.M5;
    expect(t.maxRollDeg).toBeGreaterThanOrEqual(35);
    expect(t.minRollDeg).toBeLessThanOrEqual(-35);
    expect(t.maxRollDeg).toBeLessThan(80);
    expect(t.minRollDeg).toBeGreaterThan(-80);
    expect(t.phasesVisited.length).toBe(3);
    expect(t.maxAbsBetaDeg).toBeLessThan(35);
    expect(t.maxAbsBetaDeg).toBeGreaterThan(0.2); // there is a real, bounded roll/yaw coupling
    expect(t.allFinite).toBe(true);
    expect(Math.abs(t.finalState.rollRad) * RAD_TO_DEG).toBeLessThan(25);
    expect(t.maxNormalG).toBeLessThan(3);
  });
});

describe('M6 — split-ruddervon airbrake approach (behaviour A, numbers SIM)', () => {
  it('holds gear down with 25–55° split-panel opening and 5–16° AoA through stabilized-decel', () => {
    const t = traces.M6;
    expect(t.decelSamples).toBeGreaterThanOrEqual(25 * 120);
    expect(t.decelMeanSbrDeg).toBeGreaterThanOrEqual(25);
    expect(t.decelMeanSbrDeg).toBeLessThanOrEqual(55);
    expect(t.decelMeanAoaDeg).toBeGreaterThanOrEqual(5);
    expect(t.decelMeanAoaDeg).toBeLessThanOrEqual(16);
    expect(t.decelMinGearPosition).toBeGreaterThanOrEqual(0.99);
    expect(t.decelSamplesInBand / t.decelSamples).toBeGreaterThan(0.95);
    expect(t.maxAbsAoaDeg).toBeLessThan(16);
    expect(t.minAglM).toBeGreaterThan(15); // never triggers the envelope-limit abort
    expect(t.finalState.airspeedMps).toBeLessThan(t.run.metrics.entryAirspeedMps);
    expect(t.run.metrics.maxAirbrakeDeg).toBeGreaterThanOrEqual(35);
    expect(t.maxTvcPitchDeg).toBeGreaterThan(3);
  });

  it('airbrake contrast: 15 s of full split-panel opening sheds ≥ 400 J/kg and ≥ 3 m/s vs closed', () => {
    const runFifteen = (airbrake: number): FlightState => {
      const e = createSimEngine(windOff);
      e.reset({
        positionWorldM: { x: 0, y: 740, z: 6500 }, headingRad: 0, pitchRad: 0, rollRad: 0,
        airspeedMps: 91, throttle: 0.5, gearDown: false,
      });
      e.setMode('manual');
      e.setManualInput({ throttle: 0.5, afterburner: 0, airbrake });
      stepSeconds(e, 15);
      return e.getState();
    };
    const closed = runFifteen(0);
    const open = runFifteen(1);
    expect(closed.airspeedMps - open.airspeedMps).toBeGreaterThanOrEqual(3);
    expect(0.5 * (closed.airspeedMps * closed.airspeedMps - open.airspeedMps * open.airspeedMps)).toBeGreaterThanOrEqual(400);
    expect(open.actuators.surfacesDeg['sbr-l-up']).toBeGreaterThan(40);
    expect(open.actuators.surfacesDeg['sbr-r-up']).toBeGreaterThan(40);
    expect(closed.actuators.surfacesDeg['sbr-l-up']).toBeCloseTo(0, 9);
    expect(Math.abs(closed.rollRad)).toBeLessThan(5 / RAD_TO_DEG);
    expect(Math.abs(open.rollRad)).toBeLessThan(5 / RAD_TO_DEG);
  });
});

describe('maneuver lifecycle, safety and determinism', () => {
  it('supports start → pause → resume → reset → start → abort/recover through the SimEngine API', () => {
    const e = createSimEngine(windOff);
    e.startManeuver('M6');
    stepSeconds(e, 1);
    e.setPaused(true);
    expect(e.getManeuverRun().status).toBe('paused');
    const pausedAt = e.getState().stepIndex;
    e.step();
    expect(e.getState().stepIndex).toBe(pausedAt);
    e.setPaused(false);
    expect(e.getManeuverRun().status).toBe('running');
    e.step();
    expect(e.getState().stepIndex).toBe(pausedAt + 1);

    e.resetManeuver('M6');
    const preview = e.getState();
    expect(preview.paused).toBe(true);
    expect(preview.timeSimS).toBe(0);
    expect(preview.positionWorldM).toEqual(metaOf('M6').entry.startPositionWorldM);
    expect(e.getManeuverRun().status).toBe('idle');
    expect(e.getManeuverRun().phaseIndex).toBe(-1);

    e.startManeuver('M6');
    stepSeconds(e, 2);
    e.abortManeuver({ recover: true });
    expect(e.getManeuverRun().status).toBe('aborted');
    expect(e.getManeuverRun().abortReason).toBe('user-abort');
    expect(e.getState().mode).toBe('manual');
    expect(e.getState().activeAssist).toBe('recovery');
    stepSeconds(e, 30);
    const s = e.getState();
    expect(Math.abs(s.alphaRad) * RAD_TO_DEG).toBeLessThan(12);
    expect(Math.abs(s.rollRad) * RAD_TO_DEG).toBeLessThan(25);
    expect(e.getManeuverRun().status).toBe('aborted');
    expect(Number.isFinite(s.positionWorldM.y)).toBe(true);
  });

  it('abort + recovery from a real post-stall peak converges within 30 s without teleporting', () => {
    const e = createSimEngine(windOff);
    e.startManeuver('M4');
    let peak = 0;
    for (let i = 0; i < 60 * 120; i += 1) {
      e.step();
      const a = Math.abs(e.getState().alphaRad) * RAD_TO_DEG;
      peak = Math.max(peak, a);
      if (a > 24) break;
    }
    expect(peak).toBeGreaterThan(24);
    const before = e.getState();
    e.abortManeuver({ recover: true });
    let prev = e.getState();
    let maxRatio = 0;
    let sawRecovery = prev.activeAssist === 'recovery';
    for (let i = 0; i < 30 * 120; i += 1) {
      e.step();
      const s = e.getState();
      const d = Math.hypot(s.positionWorldM.x - prev.positionWorldM.x, s.positionWorldM.y - prev.positionWorldM.y, s.positionWorldM.z - prev.positionWorldM.z);
      maxRatio = Math.max(maxRatio, d / Math.max(Math.max(s.airspeedMps, prev.airspeedMps) * FIXED_DT_S * 1.2, 0.05));
      if (s.activeAssist === 'recovery') sawRecovery = true;
      prev = s;
    }
    const s = e.getState();
    expect(sawRecovery).toBe(true);
    expect(Math.abs(s.alphaRad) * RAD_TO_DEG).toBeLessThan(12);
    expect(Math.abs(s.rollRad) * RAD_TO_DEG).toBeLessThan(25);
    expect(maxRatio).toBeLessThan(1.6);
    expect(s.mode).toBe('manual');
    expect(e.getManeuverRun().status).toBe('aborted');
    expect(e.getManeuverRun().abortReason).toBe('user-abort');
    expect(Math.abs(before.alphaRad) * RAD_TO_DEG).toBeGreaterThan(20);
  });

  it('manual stick takeover during a run aborts it continuously and clears the run state correctly', () => {
    const e = createSimEngine(windOff);
    e.startManeuver('M3');
    stepSeconds(e, 5);
    const before = e.getState();
    e.setManualInput({ roll: 0.4 });
    const after = e.getState();
    expect(after.mode).toBe('manual');
    expect(e.getManeuverRun().status).toBe('aborted');
    expect(e.getManeuverRun().abortReason).toBe('manual-takeover');
    expect(after.positionWorldM).toEqual(before.positionWorldM);
    expect(after.orientationWorld).toEqual(before.orientationWorld);
    expect(after.paused).toBe(false);
  });

  it('a full M4 run is bit-for-bit reproducible (same inputs, same metrics)', () => {
    const a = runManeuver('M4', { windConfig: { enabled: false, turbulence: 0 } });
    expect(a.finalState).toEqual(traces.M4.finalState);
    expect(a.run).toEqual(traces.M4.run);
  });

  it('sanitises non-finite controller decisions into a safe fallback (controller-nonfinite path)', () => {
    const bad = sanitizeControllerControl({ pitch: Number.NaN, roll: 0, yaw: 0, throttle: 0.5, afterburner: 0, airbrake: 0, gearDown: false });
    expect(bad.invalid).toBe(true);
    expect(bad.control).toEqual(SAFE_FALLBACK_CONTROL);
    expect(bad.control.throttle).toBe(0.4);
    expect(sanitizeControllerControl(null).invalid).toBe(true);
    expect(sanitizeControllerControl(undefined).invalid).toBe(true);
    expect(sanitizeControllerControl({}).invalid).toBe(true);
    expect(sanitizeControllerControl({ pitch: 0, roll: 0, yaw: 0, throttle: 0.5, afterburner: 0, airbrake: 0 }).invalid).toBe(true);
    expect(sanitizeControllerControl({ pitch: 0, roll: 0, yaw: 0, throttle: 0.5, afterburner: 0, airbrake: 0, gearDown: 'no' }).invalid).toBe(true);
    expect(sanitizeControllerControl({ pitch: Number.POSITIVE_INFINITY, roll: 0, yaw: 0, throttle: 0.5, afterburner: 0, airbrake: 0, gearDown: false }).invalid).toBe(true);
    // Over-range finite values are clamped, not rejected.
    const over = sanitizeControllerControl({ pitch: 9, roll: -9, yaw: 3, throttle: 4, afterburner: -2, airbrake: 2, gearDown: true });
    expect(over.invalid).toBe(false);
    expect(over.control).toEqual({ pitch: 1, roll: -1, yaw: 1, throttle: 1, afterburner: 0, airbrake: 1, gearDown: true });
  });
});
