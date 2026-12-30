import type {
  AircraftVisualState,
  FlightState,
  InspectionState,
  LimitWarning,
  Quat,
  SurfaceId,
  Vec3,
} from './contracts';
import { SURFACE_DEFLECTION_LIMITS_DEG, SURFACE_IDS } from './contracts';
import { clamp, flightEulerFromQuat, lerp, qSlerp } from './math';

function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) };
}

function cloneSurfaces(source: Record<SurfaceId, number>): Record<SurfaceId, number> {
  const out = {} as Record<SurfaceId, number>;
  for (const id of SURFACE_IDS) out[id] = source[id];
  return out;
}

/**
 * Interpolate two immutable FlightState snapshots without modifying either input.
 * Continuous quantities are lerped; orientation uses shortest-path slerp and its
 * display Euler angles are recomputed. Discrete fields, warnings and stepIndex
 * come from the newer snapshot b.
 */
export function interpolateFlightState(a: FlightState, b: FlightState, alpha: number): FlightState {
  const t = clamp(alpha, 0, 1);
  const orientationWorld: Quat = qSlerp(a.orientationWorld, b.orientationWorld, t);
  const euler = flightEulerFromQuat(orientationWorld);
  const actA = a.actuators;
  const actB = b.actuators;
  const surfacesDeg = {} as Record<SurfaceId, number>;
  for (const id of SURFACE_IDS) surfacesDeg[id] = lerp(actA.surfacesDeg[id], actB.surfacesDeg[id], t);
  const warnings: LimitWarning[] = b.warnings.map((w) => ({ ...w }));
  return {
    timeSimS: lerp(a.timeSimS, b.timeSimS, t),
    stepIndex: b.stepIndex,
    paused: b.paused,
    mode: b.mode,
    positionWorldM: lerpVec3(a.positionWorldM, b.positionWorldM, t),
    velocityWorldMps: lerpVec3(a.velocityWorldMps, b.velocityWorldMps, t),
    velocityAirWorldMps: lerpVec3(a.velocityAirWorldMps, b.velocityAirWorldMps, t),
    orientationWorld,
    angularVelocityBodyRadS: lerpVec3(a.angularVelocityBodyRadS, b.angularVelocityBodyRadS, t),
    massKg: lerp(a.massKg, b.massKg, t),
    inertiaBodyKgM2: lerpVec3(a.inertiaBodyKgM2, b.inertiaBodyKgM2, t),
    altitudeMSLM: lerp(a.altitudeMSLM, b.altitudeMSLM, t),
    aglM: lerp(a.aglM, b.aglM, t),
    verticalSpeedMps: lerp(a.verticalSpeedMps, b.verticalSpeedMps, t),
    airspeedMps: lerp(a.airspeedMps, b.airspeedMps, t),
    mach: lerp(a.mach, b.mach, t),
    dynamicPressurePa: lerp(a.dynamicPressurePa, b.dynamicPressurePa, t),
    alphaRad: lerp(a.alphaRad, b.alphaRad, t),
    betaRad: lerp(a.betaRad, b.betaRad, t),
    loadFactorG: lerp(a.loadFactorG, b.loadFactorG, t),
    headingRad: euler.headingRad,
    pitchRad: euler.pitchRad,
    rollRad: euler.rollRad,
    throttle01: lerp(a.throttle01, b.throttle01, t),
    afterburner01: lerp(a.afterburner01, b.afterburner01, t),
    fuelKg: lerp(a.fuelKg, b.fuelKg, t),
    specificEnergyJPerKg: lerp(a.specificEnergyJPerKg, b.specificEnergyJPerKg, t),
    atmosphere: {
      altitudeM: lerp(a.atmosphere.altitudeM, b.atmosphere.altitudeM, t),
      temperatureK: lerp(a.atmosphere.temperatureK, b.atmosphere.temperatureK, t),
      pressurePa: lerp(a.atmosphere.pressurePa, b.atmosphere.pressurePa, t),
      densityKgM3: lerp(a.atmosphere.densityKgM3, b.atmosphere.densityKgM3, t),
      speedOfSoundMps: lerp(a.atmosphere.speedOfSoundMps, b.atmosphere.speedOfSoundMps, t),
      dynamicViscosityPaS: lerp(a.atmosphere.dynamicViscosityPaS, b.atmosphere.dynamicViscosityPaS, t),
    },
    wind: {
      velocityWorldMps: lerpVec3(a.wind.velocityWorldMps, b.wind.velocityWorldMps, t),
      gustVelocityWorldMps: lerpVec3(a.wind.gustVelocityWorldMps, b.wind.gustVelocityWorldMps, t),
      turbulenceIntensity: lerp(a.wind.turbulenceIntensity, b.wind.turbulenceIntensity, t),
    },
    actuators: {
      surfacesDeg,
      gearPosition: lerp(actA.gearPosition, actB.gearPosition, t),
      tvcPitchDeg: lerp(actA.tvcPitchDeg, actB.tvcPitchDeg, t),
      tvcYawDeg: lerp(actA.tvcYawDeg, actB.tvcYawDeg, t),
      thrustN: lerp(actA.thrustN, actB.thrustN, t),
      thrustVectorBodyN: lerpVec3(actA.thrustVectorBodyN, actB.thrustVectorBodyN, t),
    },
    forcesBodyN: {
      aero: lerpVec3(a.forcesBodyN.aero, b.forcesBodyN.aero, t),
      thrust: lerpVec3(a.forcesBodyN.thrust, b.forcesBodyN.thrust, t),
    },
    momentsBodyNm: {
      aero: lerpVec3(a.momentsBodyNm.aero, b.momentsBodyNm.aero, t),
      thrust: lerpVec3(a.momentsBodyNm.thrust, b.momentsBodyNm.thrust, t),
      total: lerpVec3(a.momentsBodyNm.total, b.momentsBodyNm.total, t),
    },
    warnings,
    activeAssist: b.activeAssist,
  };
}

/** Map a flight snapshot's actuator/sensor data to a fresh pure visual state. */
export function aircraftVisualFromFlight(
  state: FlightState,
  options?: { canopyOpen01?: number; lightsOn?: boolean },
): AircraftVisualState {
  return {
    surfacesDeg: cloneSurfaces(state.actuators.surfacesDeg),
    gearPosition01: state.actuators.gearPosition,
    canopyOpen01: options?.canopyOpen01 ?? 0,
    tvcPitchDeg: state.actuators.tvcPitchDeg,
    tvcYawDeg: state.actuators.tvcYawDeg,
    throttle01: state.throttle01,
    afterburner01: state.afterburner01,
    speedMps: state.airspeedMps,
    ambientPressurePa: state.atmosphere.pressurePa,
    lightsOn: options?.lightsOn ?? true,
  };
}

/** Overlay inspection-only visual overrides on a base aircraft visual state (pure, new object). */
export function mergeInspectionVisual(base: AircraftVisualState, inspection: InspectionState): AircraftVisualState {
  const surfacesDeg = cloneSurfaces(base.surfacesDeg);
  const overrides = inspection.surfaceOverridesDeg;
  for (const id of SURFACE_IDS) {
    const value = overrides[id];
    if (value !== undefined) {
      const limit = SURFACE_DEFLECTION_LIMITS_DEG[id];
      surfacesDeg[id] = clamp(value, limit.min, limit.max);
    }
  }
  return {
    ...base,
    surfacesDeg,
    gearPosition01: inspection.gearOverride01 !== null ? inspection.gearOverride01 : base.gearPosition01,
    canopyOpen01: inspection.canopyOpen01,
    tvcPitchDeg: inspection.tvcPitchOverrideDeg !== null ? inspection.tvcPitchOverrideDeg : base.tvcPitchDeg,
    tvcYawDeg: inspection.tvcYawOverrideDeg !== null ? inspection.tvcYawOverrideDeg : base.tvcYawDeg,
  };
}
