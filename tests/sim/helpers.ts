import type {
  AircraftConfig,
  DeepPartial,
  FlightState,
  ManeuverId,
  ManeuverMeta,
  ManeuverRunState,
  SimEngine,
  SimEngineOptions,
} from '../../src/shared/contracts';
import { FIXED_DT_S, MANEUVER_CATALOG } from '../../src/shared/contracts';
import { createSimEngine } from '../../src/sim';

export const RAD_TO_DEG = 180 / Math.PI;

export function metaOf(id: ManeuverId): ManeuverMeta {
  const meta = MANEUVER_CATALOG.find((m) => m.id === id);
  if (!meta) throw new Error('Missing maneuver meta ' + id);
  return meta;
}

export interface ManeuverTrace {
  engine: SimEngine;
  id: ManeuverId;
  meta: ManeuverMeta;
  finalState: FlightState;
  run: ManeuverRunState;
  steps: number;
  phasesVisited: string[];
  progressMonotonic: boolean;
  allFinite: boolean;
  /** Worst per-step displacement / (|v|·dt·1.2 + 0.05) ratio (teleport detector). */
  maxDisplacementRatio: number;
  maxNormalG: number;
  minNormalG: number;
  maxAbsAoaDeg: number;
  maxAbsBetaDeg: number;
  maxPitchDeg: number;
  maxRollDeg: number;
  minRollDeg: number;
  maxTvcPitchDeg: number;
  minAglM: number;
  /** M1: fraction of the first 60 s with |n_z − 1| < 0.35. */
  nOneFractionFirst60s: number;
  /** M1: whether any commanded afterburner was seen in the first 60 s. */
  afterburnerCommanded: boolean;
  maxAfterburner01: number;
  /** M3: airspeed at the end of the sustained-pull phase and the global minimum airspeed. */
  airspeedAtEndOfSustainedMps: number;
  minAirspeedMps: number;
  /** M6: means over the stabilized-decel phase. */
  decelMeanSbrDeg: number;
  decelMeanAoaDeg: number;
  decelMinGearPosition: number;
  decelSamples: number;
  decelSamplesInBand: number;
}

const isFiniteNum = (v: number): boolean => Number.isFinite(v);
function stateIsFinite(s: FlightState): boolean {
  return (
    isFiniteNum(s.positionWorldM.x) && isFiniteNum(s.positionWorldM.y) && isFiniteNum(s.positionWorldM.z) &&
    isFiniteNum(s.velocityWorldMps.x) && isFiniteNum(s.velocityWorldMps.y) && isFiniteNum(s.velocityWorldMps.z) &&
    isFiniteNum(s.orientationWorld.x) && isFiniteNum(s.orientationWorld.y) && isFiniteNum(s.orientationWorld.z) && isFiniteNum(s.orientationWorld.w) &&
    isFiniteNum(s.angularVelocityBodyRadS.x) && isFiniteNum(s.angularVelocityBodyRadS.y) && isFiniteNum(s.angularVelocityBodyRadS.z) &&
    isFiniteNum(s.airspeedMps) && isFiniteNum(s.alphaRad) && isFiniteNum(s.betaRad) && isFiniteNum(s.loadFactorG) &&
    isFiniteNum(s.fuelKg) && isFiniteNum(s.massKg) && isFiniteNum(s.specificEnergyJPerKg)
  );
}

/**
 * Run a catalogue maneuver with an optional engine-options override until a terminal status or
 * durationLimit + 5 s. Collects the physics-driven metrics used by the lane tests.
 */
export function runManeuver(
  id: ManeuverId,
  options: SimEngineOptions = { windConfig: { enabled: false, turbulence: 0 } },
  extraSeconds = 5,
): ManeuverTrace {
  const meta = metaOf(id);
  const engine = createSimEngine({
    ...options,
    windConfig: options.windConfig ?? { enabled: false, turbulence: 0 },
  });
  engine.startManeuver(id);
  const maxSteps = Math.round((meta.durationLimitS + extraSeconds) / FIXED_DT_S);
  let prev = engine.getState();
  let prevRun = engine.getManeuverRun();
  let lastProgress = -1;
  let progressMonotonic = true;
  let allFinite = true;
  let maxDisplacementRatio = 0;
  let maxNormalG = prev.loadFactorG;
  let minNormalG = prev.loadFactorG;
  let maxAbsAoaDeg = 0;
  let maxAbsBetaDeg = 0;
  let maxPitchDeg = -1e9;
  let maxRollDeg = -1e9;
  let minRollDeg = 1e9;
  let maxTvcPitchDeg = 0;
  let minAglM = 1e9;
  let nGood = 0;
  let nTotal = 0;
  let afterburnerCommanded = false;
  let maxAfterburner01 = 0;
  let minAirspeedMps = prev.airspeedMps;
  let airspeedAtEndOfSustainedMps = 0;
  const phasesVisited: string[] = [];
  let decelSumSbr = 0;
  let decelSumAoa = 0;
  let decelMinGear = 1;
  let decelSamples = 0;
  let decelSamplesInBand = 0;
  let steps = 0;

  for (let i = 0; i < maxSteps; i += 1) {
    engine.step();
    steps += 1;
    const s = engine.getState();
    const run = engine.getManeuverRun();
    if (!stateIsFinite(s)) allFinite = false;
    const dx = s.positionWorldM.x - prev.positionWorldM.x;
    const dy = s.positionWorldM.y - prev.positionWorldM.y;
    const dz = s.positionWorldM.z - prev.positionWorldM.z;
    const disp = Math.hypot(dx, dy, dz);
    const vMax = Math.max(prev.airspeedMps, s.airspeedMps);
    const ratio = disp / Math.max(vMax * FIXED_DT_S * 1.2, 0.05);
    if (ratio > maxDisplacementRatio) maxDisplacementRatio = ratio;
    maxNormalG = Math.max(maxNormalG, s.loadFactorG);
    minNormalG = Math.min(minNormalG, s.loadFactorG);
    maxAbsAoaDeg = Math.max(maxAbsAoaDeg, Math.abs(s.alphaRad) * RAD_TO_DEG);
    maxAbsBetaDeg = Math.max(maxAbsBetaDeg, Math.abs(s.betaRad) * RAD_TO_DEG);
    maxPitchDeg = Math.max(maxPitchDeg, s.pitchRad * RAD_TO_DEG);
    maxRollDeg = Math.max(maxRollDeg, s.rollRad * RAD_TO_DEG);
    minRollDeg = Math.min(minRollDeg, s.rollRad * RAD_TO_DEG);
    maxTvcPitchDeg = Math.max(maxTvcPitchDeg, Math.abs(s.actuators.tvcPitchDeg));
    minAglM = Math.min(minAglM, s.aglM);
    minAirspeedMps = Math.min(minAirspeedMps, s.airspeedMps);
    maxAfterburner01 = Math.max(maxAfterburner01, s.afterburner01);
    if (id === 'M1' && s.timeSimS <= 60) {
      nTotal += 1;
      if (Math.abs(s.loadFactorG - 1) < 0.35) nGood += 1;
      const last = (engine as unknown as { getLastCommand(): { afterburner: number } }).getLastCommand();
      if (last.afterburner > 0) afterburnerCommanded = true;
    }
    if (run.phaseId !== null && phasesVisited[phasesVisited.length - 1] !== run.phaseId) {
      if (!phasesVisited.includes(run.phaseId)) phasesVisited.push(run.phaseId);
    }
    if (run.progress01 < lastProgress - 1e-12) progressMonotonic = false;
    lastProgress = run.progress01;
    if (id === 'M6' && run.phaseId === 'stabilized-decel') {
      const sbr = (s.actuators.surfacesDeg['sbr-l-up'] + s.actuators.surfacesDeg['sbr-l-lo'] +
        s.actuators.surfacesDeg['sbr-r-up'] + s.actuators.surfacesDeg['sbr-r-lo']) / 4;
      const aoaDeg = Math.abs(s.alphaRad) * RAD_TO_DEG;
      decelSumSbr += sbr;
      decelSumAoa += aoaDeg;
      decelMinGear = Math.min(decelMinGear, s.actuators.gearPosition);
      decelSamples += 1;
      if (sbr >= 25 && sbr <= 55 && aoaDeg >= 5 && aoaDeg <= 16 && s.actuators.gearPosition >= 0.99) decelSamplesInBand += 1;
    }
    if (run.phaseId !== prevRun.phaseId && prevRun.phaseId === 'sustained-pull') {
      airspeedAtEndOfSustainedMps = s.airspeedMps;
    }
    prev = s;
    prevRun = run;
    if (run.status !== 'running' && run.status !== 'paused') break;
  }
  if (airspeedAtEndOfSustainedMps === 0) airspeedAtEndOfSustainedMps = prev.airspeedMps;

  return {
    engine, id, meta,
    finalState: prev,
    run: engine.getManeuverRun(),
    steps, phasesVisited, progressMonotonic, allFinite, maxDisplacementRatio,
    maxNormalG, minNormalG, maxAbsAoaDeg, maxAbsBetaDeg, maxPitchDeg, maxRollDeg, minRollDeg,
    maxTvcPitchDeg, minAglM,
    nOneFractionFirst60s: nTotal > 0 ? nGood / nTotal : 0,
    afterburnerCommanded, maxAfterburner01,
    airspeedAtEndOfSustainedMps, minAirspeedMps,
    decelMeanSbrDeg: decelSamples > 0 ? decelSumSbr / decelSamples : 0,
    decelMeanAoaDeg: decelSamples > 0 ? decelSumAoa / decelSamples : 0,
    decelMinGearPosition: decelMinGear,
    decelSamples, decelSamplesInBand,
  };
}

/** Advance an engine by whole fixed steps. */
export function stepSeconds(engine: SimEngine, seconds: number): void {
  const n = Math.round(seconds / FIXED_DT_S);
  for (let i = 0; i < n; i += 1) engine.step();
}

/** Convenience typed access to the concrete engine's read-only diagnostics. */
export interface EngineDiagnostics {
  getLastCommand(): { pitch: number; roll: number; yaw: number; throttle: number; afterburner: number; airbrake: number; gearDown: boolean };
  getLastEffectiveControl(): { pitch: number; roll: number; yaw: number; throttle: number; afterburner: number; airbrake: number; gearDown: boolean };
}
export function diagnostics(engine: SimEngine): EngineDiagnostics {
  return engine as unknown as EngineDiagnostics;
}

export type ConfigPatch = DeepPartial<AircraftConfig>;
