import type {
  FlightState,
  ManeuverId,
  ManeuverMeta,
  ManeuverMetrics,
  ManeuverRunState,
} from '../../shared/contracts';
import { MANEUVER_CATALOG, SURFACE_IDS } from '../../shared/contracts';
import { clamp } from '../../shared/math';
import { qRotateVec3 } from '../../shared/math';

export const TURN_RADIUS_CAP_M = 999999;

export function zeroMetrics(): ManeuverMetrics {
  return {
    elapsedS: 0, phaseElapsedS: 0, maxNormalG: 0, minNormalG: 0, maxAbsAoaDeg: 0, maxAbsBetaDeg: 0,
    maxPitchDeg: 0, minPitchDeg: 0, minAltitudeM: 0, maxAltitudeM: 0,
    entryAirspeedMps: 0, currentAirspeedMps: 0, minAirspeedMps: 0, maxAirspeedMps: 0,
    entryMach: 0, currentMach: 0, maxAirbrakeDeg: 0, meanAirbrakeDeg: 0,
    specificEnergyJPerKg: 0, deltaSpecificEnergyJPerKg: 0, currentTurnRadiusM: TURN_RADIUS_CAP_M,
  };
}

export function cloneMetrics(m: ManeuverMetrics): ManeuverMetrics {
  return { ...m };
}

export function createIdleRun(): ManeuverRunState {
  return {
    maneuverId: null, status: 'idle', phaseIndex: -1, phaseCount: 0, phaseId: null, phaseLabelZh: null,
    phaseElapsedS: 0, progress01: 0, abortReason: null, recoveryActive: false, metrics: zeroMetrics(),
  };
}

export function cloneRunState(run: ManeuverRunState): ManeuverRunState {
  return { ...run, metrics: cloneMetrics(run.metrics) };
}

export function getManeuverMeta(id: ManeuverId): ManeuverMeta {
  const meta = MANEUVER_CATALOG.find((m) => m.id === id);
  if (!meta) throw new RangeError(`Unknown maneuver id: ${String(id)}`);
  return meta;
}

/** Mean opening angle (deg) of the four split-ruddervon leaves. */
export function meanSplitOpeningDeg(state: FlightState): number {
  let sum = 0;
  for (const id of SURFACE_IDS) {
    if (id.startsWith('sbr-')) sum += state.actuators.surfacesDeg[id];
  }
  return sum / 4;
}

/** Instantaneous turn radius estimate v_h² / max(|heading rate|, 1e-3), capped. */
export function estimateTurnRadiusM(state: FlightState): number {
  const wWorld = qRotateVec3(state.orientationWorld, state.angularVelocityBodyRadS);
  const headingRate = -wWorld.y; // heading increases clockwise; world +Y yaw is counter-clockwise
  const vH = Math.hypot(state.velocityWorldMps.x, state.velocityWorldMps.z);
  if (vH < 1e-3) return TURN_RADIUS_CAP_M;
  return Math.min(TURN_RADIUS_CAP_M, (vH * vH) / Math.max(Math.abs(headingRate), 1e-3));
}

/** Metrics zeroed and initialised from the current state (baseline for an episode). */
export function baselineMetrics(state: FlightState): ManeuverMetrics {
  const meanSbr = meanSplitOpeningDeg(state);
  const aoa = Math.abs(state.alphaRad) * (180 / Math.PI);
  const beta = Math.abs(state.betaRad) * (180 / Math.PI);
  const pitch = state.pitchRad * (180 / Math.PI);
  return {
    elapsedS: state.timeSimS,
    phaseElapsedS: 0,
    maxNormalG: state.loadFactorG,
    minNormalG: state.loadFactorG,
    maxAbsAoaDeg: aoa,
    maxAbsBetaDeg: beta,
    maxPitchDeg: pitch,
    minPitchDeg: pitch,
    minAltitudeM: state.altitudeMSLM,
    maxAltitudeM: state.altitudeMSLM,
    entryAirspeedMps: state.airspeedMps,
    currentAirspeedMps: state.airspeedMps,
    minAirspeedMps: state.airspeedMps,
    maxAirspeedMps: state.airspeedMps,
    entryMach: state.mach,
    currentMach: state.mach,
    maxAirbrakeDeg: meanSbr,
    meanAirbrakeDeg: meanSbr,
    specificEnergyJPerKg: state.specificEnergyJPerKg,
    deltaSpecificEnergyJPerKg: 0,
    currentTurnRadiusM: estimateTurnRadiusM(state),
  };
}

/** Create the 'ready preview' idle run for a selected maneuver (phaseIndex −1). */
export function createPreviewRun(id: ManeuverId, state: FlightState): ManeuverRunState {
  const meta = getManeuverMeta(id);
  return {
    maneuverId: id, status: 'idle', phaseIndex: -1, phaseCount: meta.phases.length,
    phaseId: null, phaseLabelZh: null, phaseElapsedS: 0, progress01: 0, abortReason: null,
    recoveryActive: false, metrics: baselineMetrics(state),
  };
}

/** Create a running episode starting at phase 0. */
export function createRunningRun(id: ManeuverId, state: FlightState): ManeuverRunState {
  const meta = getManeuverMeta(id);
  const first = meta.phases[0];
  const metrics = baselineMetrics(state);
  metrics.elapsedS = 0;
  return {
    maneuverId: id, status: 'running', phaseIndex: 0, phaseCount: meta.phases.length,
    phaseId: first.id, phaseLabelZh: first.labelZh, phaseElapsedS: 0, progress01: 0,
    abortReason: null, recoveryActive: false, metrics,
  };
}

/**
 * Weighted phase progress: w_i = expectedDurationS_i / Σ expected. Raw completion = weights of
 * phases before phaseIndex + min(1, phaseElapsed/expected_i)·w_i. Returns 0 for phaseIndex < 0.
 */
export function computeRawProgress(meta: ManeuverMeta, phaseIndex: number, phaseElapsedS: number): number {
  if (phaseIndex < 0 || phaseIndex >= meta.phases.length) return 0;
  let total = 0;
  for (const p of meta.phases) total += Math.max(0, p.expectedDurationS);
  if (!(total > 0)) return 0;
  let acc = 0;
  for (let i = 0; i < phaseIndex; i += 1) acc += Math.max(0, meta.phases[i].expectedDurationS);
  const cur = meta.phases[phaseIndex].expectedDurationS;
  const frac = cur > 0 ? Math.min(1, Math.max(0, phaseElapsedS / cur)) : 1;
  return clamp((acc + frac * cur) / total, 0, 1);
}

/**
 * Update all running extrema / current values. `meanAirbrakeDeg` is the running mean of the
 * split-panel opening over the episode (maintained by the engine as a sum and a sample count).
 */
export function updateMetricsFromState(
  metrics: ManeuverMetrics,
  state: FlightState,
  meanAirbrakeDeg: number,
  entrySpecificEnergyJPerKg: number,
): void {
  const aoa = Math.abs(state.alphaRad) * (180 / Math.PI);
  const beta = Math.abs(state.betaRad) * (180 / Math.PI);
  const pitch = state.pitchRad * (180 / Math.PI);
  const sbrMean = meanSplitOpeningDeg(state);
  metrics.elapsedS = state.timeSimS;
  metrics.maxNormalG = Math.max(metrics.maxNormalG, state.loadFactorG);
  metrics.minNormalG = Math.min(metrics.minNormalG, state.loadFactorG);
  metrics.maxAbsAoaDeg = Math.max(metrics.maxAbsAoaDeg, aoa);
  metrics.maxAbsBetaDeg = Math.max(metrics.maxAbsBetaDeg, beta);
  metrics.maxPitchDeg = Math.max(metrics.maxPitchDeg, pitch);
  metrics.minPitchDeg = Math.min(metrics.minPitchDeg, pitch);
  metrics.minAltitudeM = Math.min(metrics.minAltitudeM, state.altitudeMSLM);
  metrics.maxAltitudeM = Math.max(metrics.maxAltitudeM, state.altitudeMSLM);
  metrics.currentAirspeedMps = state.airspeedMps;
  metrics.minAirspeedMps = Math.min(metrics.minAirspeedMps, state.airspeedMps);
  metrics.maxAirspeedMps = Math.max(metrics.maxAirspeedMps, state.airspeedMps);
  metrics.currentMach = state.mach;
  metrics.maxAirbrakeDeg = Math.max(metrics.maxAirbrakeDeg, sbrMean);
  metrics.meanAirbrakeDeg = meanAirbrakeDeg;
  metrics.specificEnergyJPerKg = state.specificEnergyJPerKg;
  metrics.deltaSpecificEnergyJPerKg = state.specificEnergyJPerKg - entrySpecificEnergyJPerKg;
  metrics.currentTurnRadiusM = estimateTurnRadiusM(state);
}
