import type { AircraftConfig, ControlInput, SurfaceId } from '../shared/contracts';
import { SURFACE_DEFLECTION_LIMITS_DEG, SURFACE_IDS } from '../shared/contracts';
import { clamp } from '../shared/math';

/** Stick-to-surfaces mixer outputs (targets, before rate limiting / actuator lag). */
export interface SurfaceTargets {
  surfacesDeg: Record<SurfaceId, number>;
  tvcPitchDeg: number;
  tvcYawDeg: number;
}

/** Elevon chordwise stations, inner → outer (architecture §5.6 weights). */
export const ELEVON_STATION_WEIGHTS = [0.7, 0.9, 1.0, 1.0] as const;
export const ELEVON_PITCH_GAIN_DEG = -22;
export const ELEVON_ROLL_GAIN_DEG = 14;
export const CENTER_PITCH_GAIN = 0.55;
export const CENTER_PITCH_LIMIT_DEG = 20;
export const SBR_SYMMETRIC_GAIN_DEG = 50;
export const SBR_DIFFERENTIAL_GAIN_DEG = 20;

/** Neutral stick / idle-lever control record (throttle 0, no afterburner, gear up). */
export const NEUTRAL_CONTROL: Readonly<ControlInput> = Object.freeze({
  pitch: 0, roll: 0, yaw: 0, throttle: 0, afterburner: 0, airbrake: 0, gearDown: false,
});

/** Fallback used when a controller returns a non-finite decision (architecture §5.8). */
export const SAFE_FALLBACK_CONTROL: Readonly<ControlInput> = Object.freeze({
  pitch: 0, roll: 0, yaw: 0, throttle: 0.4, afterburner: 0, airbrake: 0, gearDown: false,
});

export function cloneControl(c: ControlInput): ControlInput {
  return {
    pitch: c.pitch, roll: c.roll, yaw: c.yaw, throttle: c.throttle,
    afterburner: c.afterburner, airbrake: c.airbrake, gearDown: c.gearDown,
  };
}

/** Numeric, range-limited copy of a known-valid control record. */
export function clampControl(input: ControlInput): ControlInput {
  return {
    pitch: clamp(input.pitch, -1, 1),
    roll: clamp(input.roll, -1, 1),
    yaw: clamp(input.yaw, -1, 1),
    throttle: clamp(input.throttle, 0, 1),
    afterburner: clamp(input.afterburner, 0, 1),
    airbrake: clamp(input.airbrake, 0, 1),
    gearDown: input.gearDown === true,
  };
}

/**
 * Validate and clamp a controller-returned ControlInput. Any missing/non-numeric field, or a
 * non-boolean gearDown, marks the decision invalid (runner then substitutes SAFE_FALLBACK_CONTROL
 * and fails the run with reason 'controller-nonfinite').
 */
export function sanitizeControllerControl(input: unknown, fallback: ControlInput = SAFE_FALLBACK_CONTROL): {
  control: ControlInput;
  invalid: boolean;
} {
  if (input === null || typeof input !== 'object') return { control: cloneControl(fallback), invalid: true };
  const c = input as Partial<Record<keyof ControlInput, unknown>>;
  const nums: Array<[keyof Pick<ControlInput, 'pitch' | 'roll' | 'yaw' | 'throttle' | 'afterburner' | 'airbrake'>, unknown]> = [
    ['pitch', c.pitch], ['roll', c.roll], ['yaw', c.yaw], ['throttle', c.throttle],
    ['afterburner', c.afterburner], ['airbrake', c.airbrake],
  ];
  for (const [, v] of nums) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return { control: cloneControl(fallback), invalid: true };
  }
  if (typeof c.gearDown !== 'boolean') return { control: cloneControl(fallback), invalid: true };
  const raw: ControlInput = {
    pitch: c.pitch as number,
    roll: c.roll as number,
    yaw: c.yaw as number,
    throttle: c.throttle as number,
    afterburner: c.afterburner as number,
    airbrake: c.airbrake as number,
    gearDown: c.gearDown as boolean,
  };
  return { control: clampControl(raw), invalid: false };
}

/** Apply a partial manual-input patch. Non-finite numeric fields are ignored (old value kept). */
export function applyManualInputPatch(current: ControlInput, patch: unknown): ControlInput {
  const next = cloneControl(current);
  if (patch === null || typeof patch !== 'object') return next;
  const p = patch as Partial<Record<keyof ControlInput, unknown>>;
  const takeNum = (value: unknown, min: number, max: number): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? clamp(value, min, max) : null;
  const pitch = takeNum(p.pitch, -1, 1); if (pitch !== null) next.pitch = pitch;
  const roll = takeNum(p.roll, -1, 1); if (roll !== null) next.roll = roll;
  const yaw = takeNum(p.yaw, -1, 1); if (yaw !== null) next.yaw = yaw;
  const throttle = takeNum(p.throttle, 0, 1); if (throttle !== null) next.throttle = throttle;
  const afterburner = takeNum(p.afterburner, 0, 1); if (afterburner !== null) next.afterburner = afterburner;
  const airbrake = takeNum(p.airbrake, 0, 1); if (airbrake !== null) next.airbrake = airbrake;
  if (typeof p.gearDown === 'boolean') next.gearDown = p.gearDown;
  return next;
}

/**
 * P2 surface + TVC mixer. Pure function of the (already clamped) control sticks and frozen config.
 * Sign conventions follow architecture §5.6 exactly:
 *   pitch > 0 (pull)     → elevons / center panels trailing-edge UP (negative deg), TVC pitch negative
 *   roll > 0 (roll right)→ left elevons down (+), right elevons up (−)
 *   yaw > 0 (yaw right)  → right split panels open more, left less; TVC yaw negative
 */
export function allocateControl(input: ControlInput, config: AircraftConfig): SurfaceTargets {
  const p = input.pitch;
  const r = input.roll;
  const y = input.yaw;
  const b = input.airbrake;
  const surfacesDeg = {} as Record<SurfaceId, number>;
  const e0 = ELEVON_PITCH_GAIN_DEG * p;
  for (let k = 0; k < 4; k += 1) {
    const w = ELEVON_STATION_WEIGHTS[k];
    const leftId = `elv-l-${k + 1}` as SurfaceId;
    const rightId = `elv-r-${k + 1}` as SurfaceId;
    surfacesDeg[leftId] = clamp((e0 + ELEVON_ROLL_GAIN_DEG * r) * w, -25, 25);
    surfacesDeg[rightId] = clamp((e0 - ELEVON_ROLL_GAIN_DEG * r) * w, -25, 25);
  }
  const ctr = clamp(e0 * CENTER_PITCH_GAIN, -CENTER_PITCH_LIMIT_DEG, CENTER_PITCH_LIMIT_DEG);
  for (let j = 1; j <= 5; j += 1) surfacesDeg[`ctr-${j}` as SurfaceId] = ctr;
  const openRight = clamp(SBR_SYMMETRIC_GAIN_DEG * b + SBR_DIFFERENTIAL_GAIN_DEG * y, 0, 55);
  const openLeft = clamp(SBR_SYMMETRIC_GAIN_DEG * b - SBR_DIFFERENTIAL_GAIN_DEG * y, 0, 55);
  surfacesDeg['sbr-l-up'] = openLeft;
  surfacesDeg['sbr-l-lo'] = openLeft;
  surfacesDeg['sbr-r-up'] = openRight;
  surfacesDeg['sbr-r-lo'] = openRight;
  // Defensive: all 17 keys present and clamped to their hard physical limits.
  for (const id of SURFACE_IDS) {
    const lim = SURFACE_DEFLECTION_LIMITS_DEG[id];
    surfacesDeg[id] = clamp(surfacesDeg[id], lim.min, lim.max);
  }
  const maxPitch = Math.max(0, config.propulsion.tvcMaxPitchDeg);
  const maxYaw = Math.max(0, config.propulsion.tvcMaxYawDeg);
  return {
    surfacesDeg,
    tvcPitchDeg: clamp(-maxPitch * p, -maxPitch, maxPitch),
    tvcYawDeg: clamp(-maxYaw * y, -maxYaw, maxYaw),
  };
}
