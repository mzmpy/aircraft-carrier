import type { AircraftConfig, AtmosphereSample, Vec3 } from '../shared/contracts';
import { ISA_RHO0, P2_GEOMETRY } from '../shared/contracts';
import { clamp, degToRad } from '../shared/math';

export interface ThrustTargetResult {
  /** Altitude/Mach-lapsed target thrust magnitude for the smooth spool state (N). */
  tTargetN: number;
  /** Sea-level-static dry thrust of all engines (N). */
  dryTotalN: number;
  /** Sea-level-static maximum afterburner thrust of all engines (N). */
  abTotalN: number;
  /** Effective afterburner fraction after the throttle gate and fuel starvation checks. */
  abEff: number;
  /** Density / ram-recovery multiplicative lapse factor. */
  lapseFactor: number;
  /** SIM WHAT-IF high-Mach augmentation multiplier applied on top of lapseFactor (1 at low Mach). */
  highMachBoostFactor: number;
  /** Dry-equivalent lever position: idle + (1 − idle)·throttle. */
  dryLever01: number;
  /** Thrust target before applying the lapse factor (N). */
  tCommandN: number;
}

/**
 * Thrust command target for the three SIM engines: dry / afterburner blend, throttle gate ≥ 0.85,
 * zero at fuel starvation, density lapse exponent and ram recovery above Mach 0.8.
 */
export function computeThrustTarget(
  throttle: number,
  afterburner: number,
  atmosphere: AtmosphereSample,
  mach: number,
  fuelKg: number,
  config: AircraftConfig,
): ThrustTargetResult {
  const pr = config.propulsion;
  const dryTotalN = Math.max(0, pr.engineCount) * pr.dryThrustPerEngineN;
  const abTotalN = Math.max(0, pr.engineCount) * pr.afterburnerThrustPerEngineN;
  const dryLever01 = pr.idleThrustFraction + (1 - pr.idleThrustFraction) * clamp(throttle, 0, 1);
  const hasFuel = fuelKg > 0;
  const abEff = hasFuel && throttle >= pr.afterburnerMinThrottle ? clamp(afterburner, 0, 1) : 0;
  const tMil = dryTotalN * dryLever01;
  const tCommandN = (1 - abEff) * tMil + abEff * abTotalN;
  const rhoRatio = Math.max(0, atmosphere.densityKgM3) / ISA_RHO0;
  const rawLapse =
    Math.pow(rhoRatio, pr.thrustLapseDensityExponent) *
    (1 + pr.thrustRamMachGainPerMach * Math.max(0, mach - 0.8));
  const lapseFactor = clamp(rawLapse, pr.thrustLapseMinFactor, pr.thrustLapseMaxFactor);
  const boost = highMachBoostFactor(mach, config);
  const tTargetN = hasFuel ? tCommandN * lapseFactor * boost : 0;
  return { tTargetN, dryTotalN, abTotalN, abEff, lapseFactor, highMachBoostFactor: boost, dryLever01, tCommandN };
}

function smooth01(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * SIM WHAT-IF: combined-cycle / hypersonic thrust augmentation above highMachBoostStartMach.
 * It ramps in between [start, full], holds the multiplier until fadeStart, and fades back to 1 by
 * fadeEnd, which gives the demonstrator a sustained Mach-7-class top speed without touching any
 * subsonic/transonic low-Mach behaviour (multiplier is exactly 1 at or below the start Mach).
 * This is a simulator assumption for the requested M7 envelope, not published J-36 performance.
 */
export function highMachBoostFactor(mach: number, config: AircraftConfig): number {
  const pr = config.propulsion;
  if (!Number.isFinite(mach) || mach <= pr.highMachBoostStartMach) return 1;
  const rise = smooth01(pr.highMachBoostStartMach, pr.highMachBoostFullMach, mach);
  const fade = 1 - smooth01(pr.highMachBoostFadeStartMach, pr.highMachBoostFadeEndMach, mach);
  const extra = Math.max(0, pr.highMachThrustMultiplier - 1) * rise * fade;
  return 1 + extra;
}

/** First-order spool interpolation factor for one step of length dtS. */
export function spoolFactor(dtS: number, config: AircraftConfig): number {
  const tau = Math.max(1e-3, config.propulsion.spoolTimeConstantS);
  return 1 - Math.exp(-dtS / tau);
}

export interface ThrustVectorResult {
  vectorBodyN: Vec3;
  /** Euclidean norm of the actual force vector (equals T_smooth·cosEff when TVC is neutral). */
  magnitudeN: number;
  cosEff: number;
  pitchRad: number;
  yawRad: number;
}

/**
 * 2-D thrust-vector direction (SIM P2 assumption):
 *   d = ( sin(yaw)cos(pitch), sin(pitch), -cos(pitch)cos(yaw) )
 * with cos-loss factor cosEff = cos(pitch)cos(yaw) when enabled.
 * TVC pitch positive pushes the tail up (nose-down moment); allocation commands negative pitch
 * for a pull so that r × F produces a positive (nose-up) Mx.
 */
export function computeThrustVector(
  tvcPitchDeg: number,
  tvcYawDeg: number,
  smoothThrustN: number,
  config: AircraftConfig,
): ThrustVectorResult {
  const pitchRad = degToRad(tvcPitchDeg);
  const yawRad = degToRad(tvcYawDeg);
  const cp = Math.cos(pitchRad);
  const cy = Math.cos(yawRad);
  const cosEff = config.propulsion.tvcThrustCosLoss ? cp * cy : 1;
  const T = Math.max(0, smoothThrustN) * cosEff;
  const vectorBodyN = { x: Math.sin(yawRad) * cp * T, y: Math.sin(pitchRad) * T, z: -cp * cy * T };
  return {
    vectorBodyN,
    magnitudeN: Math.hypot(vectorBodyN.x, vectorBodyN.y, vectorBodyN.z),
    cosEff,
    pitchRad,
    yawRad,
  };
}

/** z position (body, +Z aft) of the P2 nozzle centres relative to the reference CG. */
export function nozzleZBodyM(config: AircraftConfig): number {
  return config.geometry.lengthM * (1 - config.geometry.cgFromNoseFraction) - P2_GEOMETRY.thrustInsetFromTailM;
}

/**
 * Propulsion moment from the three nozzle force application points: M = Σ r_i × F_i,
 * with each nozzle carrying one third of the resultant thrust vector (P2 SIM geometry).
 */
export function computeThrustMoment(forceBodyN: Vec3, config: AircraftConfig): Vec3 {
  const z = nozzleZBodyM(config);
  const y = P2_GEOMETRY.nozzleCenterYBodyM;
  const span = config.geometry.wingspanM;
  const xs = P2_GEOMETRY.nozzleXFractionsOfSpan;
  const fx = forceBodyN.x / xs.length;
  const fy = forceBodyN.y / xs.length;
  const fz = forceBodyN.z / xs.length;
  let mx = 0;
  let my = 0;
  let mz = 0;
  for (const frac of xs) {
    const rx = frac * span;
    // r × F, r = (rx, y, z), F = (fx, fy, fz)
    mx += y * fz - z * fy;
    my += z * fx - rx * fz;
    mz += rx * fy - y * fx;
  }
  return { x: mx, y: my, z: mz };
}

/** Fuel mass flow (kg/s) from the smoothed thrust and current afterburner fraction. */
export function fuelFlowKgPerS(smoothThrustN: number, afterburner01: number, config: AircraftConfig, mach = 0): number {
  const pr = config.propulsion;
  const ab = clamp(afterburner01, 0, 1);
  const maxExtra = Math.max(0, pr.highMachThrustMultiplier - 1);
  const boost = highMachBoostFactor(mach, config);
  const augmentedBlend = maxExtra > 1e-9 ? clamp((boost - 1) / maxExtra, 0, 1) : 0;
  const tsfcScale = 1 - (1 - clamp(pr.highMachTsfcScale, 0.02, 1)) * augmentedBlend;
  return Math.max(0, smoothThrustN) * ((1 - ab) * pr.tsfcDryKgPerNPerS + ab * pr.tsfcAbKgPerNPerS) * tsfcScale;
}
