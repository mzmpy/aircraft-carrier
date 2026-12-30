import type { AircraftConfig, AtmosphereSample, SurfaceId, Vec3 } from '../shared/contracts';
import { degToRad } from '../shared/math';

/**
 * ============================================================================
 * SIMULATOR ASSUMPTIONS ONLY — none of the coefficients below are published J-36 data.
 * They are engineering placeholders chosen so the generic 6-DOF model is well behaved.
 * See docs/flight-model.md for provenance and uncertainty.
 * ============================================================================
 */

/** Roll-control power: Cl = -ROLL_CONTROL_MOMENT_COEFF * deltaRollDiff(rad). SIM choice. */
export const ROLL_CONTROL_MOMENT_COEFF = 0.042;
/** Dihedral-like roll due to sideslip (dMz/dbeta > 0 → wind from the right lifts the right wing). SIM. */
export const ROLL_DUE_TO_BETA = 0.03;
/** Adverse yaw from roll rate (roll right → yaw left). SIM. */
export const ADVERSE_YAW_FROM_ROLL_RATE = 0.04;
/** Post-stall pitch-up tendency and reduced static/dynamic stability (SIM, enables the M4 what-if). */
export const STALL_PITCH_UP_COEFF = 0.10;
/** Stall-approach leading-edge-vortex pitch-up bump, Cm peak (SIM, enables the M4 what-if). */
export const STALL_APPROACH_PITCH_UP_COEFF = 0.10;
export const STALL_STATIC_STABILITY_REDUCTION = 0.55;
export const STALL_PITCH_DAMP_REDUCTION = 0.65;
export const STALL_ROLL_DAMP_REDUCTION = 0.55;
export const STALL_YAW_DAMP_REDUCTION = 0.6;
/** Spanwise station of the split-ruddervon drag forces, as a fraction of wingspan. SIM. */
export const SBR_DRAG_X_FRACTION = 0.40;
/** Half-width (rad) of the post-stall blend from CLmax to the flat-plate curve. SIM. */
export const POST_STALL_BLEND_RAD = 0.16;
/** Fraction of the attached-flow linear segment before the smooth round-off to CLmax. SIM. */
export const ATTACHED_ROUNDOFF_FRACTION = 0.78;

export interface AeroEvaluationInput {
  vAirBody: Vec3;
  omegaBody: Vec3;
  timeSimS: number;
  atmosphere: AtmosphereSample;
  config: AircraftConfig;
  surfacesDeg: Record<SurfaceId, number>;
  gearPosition: number;
}

export interface AeroEvaluation {
  forceBody: Vec3;
  momentBody: Vec3;
  alphaRad: number;
  betaRad: number;
  airspeedMps: number;
  mach: number;
  dynamicPressurePa: number;
  cl: number;
  cd: number;
  cy: number;
  stallBlend: number;
  /** Aggregated control-surface angles actually used by the physics (deg). */
  deltaElevonDeg: number;
  deltaRollDiffDeg: number;
  sbrLeftMeanDeg: number;
  sbrRightMeanDeg: number;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function meanSurface(surfacesDeg: Record<SurfaceId, number>, ids: readonly SurfaceId[]): number {
  let sum = 0;
  for (const id of ids) sum += surfacesDeg[id];
  return sum / ids.length;
}

const ELV_LEFT: readonly SurfaceId[] = ['elv-l-1', 'elv-l-2', 'elv-l-3', 'elv-l-4'];
const ELV_RIGHT: readonly SurfaceId[] = ['elv-r-1', 'elv-r-2', 'elv-r-3', 'elv-r-4'];

/** 0 below the stall alpha, ramps smoothly to 1 at alphaStall + POST_STALL_BLEND_RAD. */
export function stallBlendFor(alphaRad: number, config: AircraftConfig): number {
  return smoothstep(0, POST_STALL_BLEND_RAD, Math.abs(alphaRad) - config.aero.alphaStallRad);
}

/**
 * Attached-flow static pitch-moment coefficient Cm(alpha) used by the SIM model (including the
 * high-AoA vortex pitch-up bump). Exported so controllers can compute an approximate trim stick.
 */
export function attachedPitchMomentCoefficient(alphaRad: number, config: AircraftConfig): number {
  const a = config.aero;
  const sb = stallBlendFor(alphaRad, config);
  const slope = a.pitchStaticCmAlphaPerRad * (1 - STALL_STATIC_STABILITY_REDUCTION * sb) + STALL_PITCH_UP_COEFF * sb;
  const aa = Math.abs(alphaRad);
  const rise = smoothstep(0.35 * a.alphaStallRad, 0.75 * a.alphaStallRad, aa);
  const fade = 1 - smoothstep(1.0 * a.alphaStallRad, 1.45 * a.alphaStallRad, aa);
  const bump = STALL_APPROACH_PITCH_UP_COEFF * (alphaRad >= 0 ? 1 : -1) * rise * fade;
  return slope * alphaRad + 0.02 * Math.sin(2 * alphaRad) + bump;
}

/**
 * Approximate steady pitch stick that trims the static pitch moment at a given alpha: the
 * elevon + TVC nose-up moment coefficient per unit stick is taken as 0.0785 (SIM estimate at
 * the nominal dynamic pressure). Used only as feed-forward by the manoeuvre controllers.
 */
export function pitchTrimStickFromAlpha(alphaRad: number, config: AircraftConfig): number {
  const cm = attachedPitchMomentCoefficient(alphaRad, config);
  const perStick = 0.0785;
  return Math.max(-1, Math.min(1, -cm / perStick));
}

/**
 * Piecewise lift curve: linear (cl0 + slope·α) up to 78 % of stall alpha, smooth round-off to
 * ±clMax at stall, then a smoothstep blend onto the flat-plate curve factor·sin(2α).
 * C¹ discontinuities exist only at the start of each smoothstep segment; the curve is continuous.
 */
export function liftCoefficient(alphaRad: number, config: AircraftConfig): number {
  const a = config.aero;
  const aa = Math.abs(alphaRad);
  const sign = alphaRad >= 0 ? 1 : -1;
  const a1 = Math.max(0.02, ATTACHED_ROUNDOFF_FRACTION * a.alphaStallRad);
  let attached: number;
  if (aa <= a1) {
    attached = a.cl0 + a.liftSlopePerRad * alphaRad;
  } else {
    const lin = a.cl0 + a.liftSlopePerRad * alphaRad;
    const t = smoothstep(a1, a.alphaStallRad, aa);
    attached = lin * (1 - t) + sign * a.clMax * t;
  }
  if (aa <= a.alphaStallRad) return attached;
  const sb = smoothstep(0, POST_STALL_BLEND_RAD, aa - a.alphaStallRad);
  const flatPlate = a.flatPlateClFactor * Math.sin(2 * alphaRad);
  return attached * (1 - sb) + flatPlate * sb;
}

/** Zero-lift drag coefficient with a smooth transonic wave-drag rise. SIM assumption. */
export function zeroLiftDragCoefficient(mach: number, config: AircraftConfig): number {
  const a = config.aero;
  const s = smoothstep(a.waveDragMachStart, a.waveDragMachFull, mach);
  return a.cd0Subsonic + (a.cd0Supersonic - a.cd0Subsonic) * s;
}

/** Total drag coefficient (excluding the separately integrated split-panel drag forces). */
export function dragCoefficient(
  alphaRad: number,
  mach: number,
  cl: number,
  gearPosition: number,
  stallBlend: number,
  config: AircraftConfig,
): number {
  const a = config.aero;
  const sinA = Math.sin(alphaRad);
  return (
    zeroLiftDragCoefficient(mach, config) +
    a.inducedDragFactor * cl * cl +
    a.cdHighAoaFactor * sinA * sinA * (1 + 0.25 * stallBlend) +
    a.cdGearDown * gearPosition
  );
}

/**
 * Evaluate aerodynamic force and moment about the CG in body axes.
 * Body axes: +X right, +Y up, -Z forward. World air-relative velocity in body axes is vAirBody.
 */
export function computeAero(input: AeroEvaluationInput): AeroEvaluation {
  const { config, atmosphere, vAirBody, omegaBody } = input;
  const a = config.aero;
  const S = config.geometry.referenceAreaM2;
  const c = config.geometry.referenceChordM;
  const b = config.geometry.wingspanM;
  const V = Math.hypot(vAirBody.x, vAirBody.y, vAirBody.z);
  const rho = atmosphere.densityKgM3;
  const qBar = 0.5 * rho * V * V;
  const mach = V / Math.max(1e-6, atmosphere.speedOfSoundMps);

  const sbrL = meanSurface(input.surfacesDeg, ['sbr-l-up', 'sbr-l-lo']);
  const sbrR = meanSurface(input.surfacesDeg, ['sbr-r-up', 'sbr-r-lo']);
  const elvL = meanSurface(input.surfacesDeg, ELV_LEFT);
  const elvR = meanSurface(input.surfacesDeg, ELV_RIGHT);
  const deltaElevonDeg = 0.5 * (elvL + elvR);
  const deltaRollDiffDeg = elvL - elvR;

  // Contract: alpha/beta are reported as zero below 1 m/s (guarded at low speed).
  const alpha = V >= 1 ? Math.atan2(-vAirBody.y, -vAirBody.z) : 0;
  const beta = V >= 1 ? Math.asin(Math.max(-1, Math.min(1, vAirBody.x / V))) : 0;
  const stallBlend = stallBlendFor(alpha, config);

  if (V < 0.1) {
    return {
      forceBody: { x: 0, y: 0, z: 0 }, momentBody: { x: 0, y: 0, z: 0 },
      alphaRad: alpha, betaRad: beta, airspeedMps: V, mach, dynamicPressurePa: qBar, cl: 0, cd: 0, cy: 0,
      stallBlend, deltaElevonDeg, deltaRollDiffDeg, sbrLeftMeanDeg: sbrL, sbrRightMeanDeg: sbrR,
    };
  }

  // --- Air-relative velocity basis (body frame) ---
  const ux = vAirBody.x / V;
  const uy = vAirBody.y / V;
  const uz = vAirBody.z / V;
  // lift direction: body +Y projected into the plane perpendicular to the air-relative velocity
  let lx = -uy * ux;
  let ly = 1 - uy * uy;
  let lz = -uy * uz;
  const ln = Math.hypot(lx, ly, lz);
  if (ln > 1e-8) { lx /= ln; ly /= ln; lz /= ln; } else { lx = 1; ly = 0; lz = 0; }
  // side-axis direction s = vHat × liftHat (≈ body +X at zero alpha/beta)
  const sx = uy * lz - uz * ly;
  const sy = uz * lx - ux * lz;
  const sz = ux * ly - uy * lx;

  const qS = qBar * S;
  const cl = liftCoefficient(alpha, config);
  const cd = dragCoefficient(alpha, mach, cl, input.gearPosition, stallBlend, config);
  const cy = -a.sideForceBetaSlope * beta;
  const L = qS * cl;
  const D = qS * cd;
  const Ys = qS * cy;

  // --- Force: lift + side force − drag along velocity ---
  let fx = L * lx + Ys * sx - D * ux;
  let fy = L * ly + Ys * sy - D * uy;
  let fz = L * lz + Ys * sz - D * uz;

  // --- Control-surface lift increment at the elevon / center-panel lever arm ---
  const lever = a.controlLeverArmM;
  const deltaCLctrl = a.controlEffectivenessScale * a.controlLiftDeltaPerRad * degToRad(deltaElevonDeg);
  const Lctrl = qS * deltaCLctrl;
  fy += Lctrl;
  let mx = -lever * Lctrl;

  // --- Split-ruddervon drag: one force per side at ±0.40 span, body +Z (aft) ---
  const sbrMaxRatio = 55 / 50;
  const ratioL = Math.min(sbrMaxRatio, Math.max(0, sbrL / 50));
  const ratioR = Math.min(sbrMaxRatio, Math.max(0, sbrR / 50));
  const dSbrL = qS * a.cdAirbrakeMax * ratioL;
  const dSbrR = qS * a.cdAirbrakeMax * ratioR;
  fz += dSbrL + dSbrR;
  const xSbr = SBR_DRAG_X_FRACTION * b;
  let my = xSbr * dSbrL - xSbr * dSbrR; // r×F with F=(0,0,D): My = -x·D

  // --- Moments ---
  const qSc = qS * c;
  const qSb = qS * b;
  const vEff = Math.max(V, 5);
  const xHat = omegaBody.x * c / (2 * vEff);
  const yHat = omegaBody.y * b / (2 * vEff);
  const zHat = omegaBody.z * b / (2 * vEff);

  const pitchSlope = a.pitchStaticCmAlphaPerRad * (1 - STALL_STATIC_STABILITY_REDUCTION * stallBlend) + STALL_PITCH_UP_COEFF * stallBlend;
  const pitchDamp = a.pitchDampingDerivative * (1 - STALL_PITCH_DAMP_REDUCTION * stallBlend);
  // SIM high-AoA leading-edge-vortex pitch-up bump: zero below 0.35·alphaStall, fades out above 1.45·alphaStall.
  const aa = Math.abs(alpha);
  const bumpRise = smoothstep(0.35 * a.alphaStallRad, 0.75 * a.alphaStallRad, aa);
  const bumpFade = 1 - smoothstep(1.0 * a.alphaStallRad, 1.45 * a.alphaStallRad, aa);
  const signA = alpha >= 0 ? 1 : -1;
  const stallApproachPitchUp = STALL_APPROACH_PITCH_UP_COEFF * signA * bumpRise * bumpFade;
  const cm =
    pitchSlope * alpha - pitchDamp * xHat + 0.02 * Math.sin(2 * alpha) + stallApproachPitchUp;
  mx += qSc * cm;

  const yawDamp = a.yawDampingDerivative * (1 - STALL_YAW_DAMP_REDUCTION * stallBlend);
  const cn = -a.yawWeathervaneCmPerRad * beta - yawDamp * yHat - ADVERSE_YAW_FROM_ROLL_RATE * zHat;
  my += qSb * cn;

  const rollDamp = a.rollDampingDerivative * (1 - STALL_ROLL_DAMP_REDUCTION * stallBlend);
  const clr = -rollDamp * zHat + ROLL_DUE_TO_BETA * beta - ROLL_CONTROL_MOMENT_COEFF * degToRad(deltaRollDiffDeg);
  let mz = qSb * clr;

  // Deterministic post-stall vortex asymmetry (no RNG; zero below the stall alpha).
  if (stallBlend > 0) {
    const t = input.timeSimS;
    mx += qSc * 0.010 * stallBlend * Math.sin(2.1 * t + 0.7);
    my += qSb * 0.006 * stallBlend * Math.sin(1.7 * t + 2.1);
    mz += qSb * 0.007 * stallBlend * Math.sin(2.9 * t + 4.2);
  }

  return {
    forceBody: { x: fx, y: fy, z: fz },
    momentBody: { x: mx, y: my, z: mz },
    alphaRad: alpha,
    betaRad: beta,
    airspeedMps: V,
    mach,
    dynamicPressurePa: qBar,
    cl,
    cd,
    cy,
    stallBlend,
    deltaElevonDeg,
    deltaRollDiffDeg,
    sbrLeftMeanDeg: sbrL,
    sbrRightMeanDeg: sbrR,
  };
}
