import type { ActuatorState, AircraftConfig, ControlInput, SurfaceId } from '../shared/contracts';
import { SURFACE_DEFLECTION_LIMITS_DEG, SURFACE_IDS } from '../shared/contracts';
import { clamp } from '../shared/math';
import type { SurfaceTargets } from './controlAllocation';

/** Physical actuator state driven by the mixer. (Thrust is tracked separately in propulsion.) */
export interface PhysicalActuatorState {
  surfacesDeg: Record<SurfaceId, number>;
  gearPosition: number;
  tvcPitchDeg: number;
  tvcYawDeg: number;
}

export function createEmptySurfaceRecord(): Record<SurfaceId, number> {
  const rec = {} as Record<SurfaceId, number>;
  for (const id of SURFACE_IDS) rec[id] = 0;
  return rec;
}

export function clonePhysicalActuators(a: PhysicalActuatorState): PhysicalActuatorState {
  const surfacesDeg = {} as Record<SurfaceId, number>;
  for (const id of SURFACE_IDS) surfacesDeg[id] = a.surfacesDeg[id];
  return { surfacesDeg, gearPosition: a.gearPosition, tvcPitchDeg: a.tvcPitchDeg, tvcYawDeg: a.tvcYawDeg };
}

/**
 * Initialise actuators at a scenario / maneuver entry boundary. Surfaces start at the mixer target
 * for the initial control (no slew transient), TVC starts at 0 and the gear is already placed.
 */
export function createInitialPhysicalActuators(
  input: ControlInput,
  targets: SurfaceTargets,
  config: AircraftConfig,
  gearPosition01: number,
): PhysicalActuatorState {
  const surfacesDeg = {} as Record<SurfaceId, number>;
  for (const id of SURFACE_IDS) {
    const lim = SURFACE_DEFLECTION_LIMITS_DEG[id];
    surfacesDeg[id] = clamp(targets.surfacesDeg[id], lim.min, lim.max);
  }
  void input;
  void config;
  return {
    surfacesDeg,
    gearPosition: clamp(gearPosition01, 0, 1),
    tvcPitchDeg: 0,
    tvcYawDeg: 0,
  };
}

/** Advance every actuator toward its target with rate limits (in place). */
export function updatePhysicalActuators(
  act: PhysicalActuatorState,
  targets: SurfaceTargets,
  gearDown: boolean,
  dtS: number,
  config: AircraftConfig,
): void {
  const maxSurfaceStep = config.actuator.surfaceRateDegPerS * dtS;
  const maxSplitStep = config.actuator.splitRateDegPerS * dtS;
  for (const id of SURFACE_IDS) {
    const lim = SURFACE_DEFLECTION_LIMITS_DEG[id];
    const target = clamp(targets.surfacesDeg[id], lim.min, lim.max);
    const current = act.surfacesDeg[id];
    const maxStep = id.startsWith('sbr-') ? maxSplitStep : maxSurfaceStep;
    const delta = clamp(target - current, -maxStep, maxStep);
    act.surfacesDeg[id] = clamp(current + delta, lim.min, lim.max);
  }
  const maxTvcStep = config.actuator.tvcRateDegPerS * dtS;
  const maxPitch = config.propulsion.tvcMaxPitchDeg;
  const maxYaw = config.propulsion.tvcMaxYawDeg;
  act.tvcPitchDeg = clamp(
    act.tvcPitchDeg + clamp(clamp(targets.tvcPitchDeg, -maxPitch, maxPitch) - act.tvcPitchDeg, -maxTvcStep, maxTvcStep),
    -maxPitch, maxPitch,
  );
  act.tvcYawDeg = clamp(
    act.tvcYawDeg + clamp(clamp(targets.tvcYawDeg, -maxYaw, maxYaw) - act.tvcYawDeg, -maxTvcStep, maxTvcStep),
    -maxYaw, maxYaw,
  );
  if (gearDown) {
    act.gearPosition = clamp(act.gearPosition + dtS / Math.max(0.1, config.actuator.gearTransitTimeS), 0, 1);
  } else {
    act.gearPosition = clamp(act.gearPosition - dtS / Math.max(0.1, config.actuator.gearTransitTimeS), 0, 1);
  }
}

/** Assemble the public ActuatorState snapshot (fresh objects). */
export function toPublicActuatorState(
  act: PhysicalActuatorState,
  thrustVectorBodyN: { x: number; y: number; z: number },
): ActuatorState {
  const surfacesDeg = {} as Record<SurfaceId, number>;
  for (const id of SURFACE_IDS) surfacesDeg[id] = act.surfacesDeg[id];
  return {
    surfacesDeg,
    gearPosition: act.gearPosition,
    tvcPitchDeg: act.tvcPitchDeg,
    tvcYawDeg: act.tvcYawDeg,
    thrustN: Math.hypot(thrustVectorBodyN.x, thrustVectorBodyN.y, thrustVectorBodyN.z),
    thrustVectorBodyN: { x: thrustVectorBodyN.x, y: thrustVectorBodyN.y, z: thrustVectorBodyN.z },
  };
}
