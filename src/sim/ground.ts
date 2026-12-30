import type { AircraftConfig, Vec3 } from '../shared/contracts';
import { G0_MPS2, P2_GEOMETRY, WATER_LEVEL_M } from '../shared/contracts';
import { sampleTerrainHeightM } from '../shared/terrain';

/** Soft-contact landing-gear parameters from architecture §5.9 (engineering choices, not evidence). */
export const GROUND_SPRING_S2 = 18.0;
export const GROUND_DAMPING_PER_S = 7.0;
export const MAX_GROUND_ACCEL_MPS2 = 6 * G0_MPS2;
export const GROUND_FRICTION_MU = 0.02;
export const TOUCHDOWN_SINK_CLAMP_MPS = -0.5;
export const TOUCHDOWN_CLAMP_PENETRATION_M = 0.05;
/**
 * Hard penetration safety floor that complements the soft spring-damper for hard arrivals.
 * Set at the static spring sag g/K (≈0.545 m) so a resting aircraft has loadFactorG ≈ 1.
 */
export const MAX_GROUND_PENETRATION_M = G0_MPS2 / GROUND_SPRING_S2;

/** World ground surface: procedural terrain floored at sea level. */
export function groundSurfaceM(x: number, z: number, seed: number): number {
  return Math.max(sampleTerrainHeightM(x, z, seed), WATER_LEVEL_M);
}

/** Height of the reference contact plane below the CG for the present gear position. */
export function groundClearanceM(gearPosition: number, config: AircraftConfig): number {
  return gearPosition > 0.95 ? config.geometry.cgHeightAboveGroundM : P2_GEOMETRY.bellyClearanceM;
}

export interface GroundContactResult {
  forceWorld: Vec3;
  penetrationM: number;
  aglM: number;
  clearanceM: number;
  contact: boolean;
}

/**
 * Soft spring-damper ground support plus small rolling friction. The force is expressed in the
 * world frame; it is included in the specific-force / load-factor definition (a pilot feels it).
 */
export function computeGroundContact(
  x: number,
  y: number,
  z: number,
  velocityWorld: Vec3,
  massKg: number,
  gearPosition: number,
  config: AircraftConfig,
  seed: number,
): GroundContactResult {
  const surfaceY = groundSurfaceM(x, z, seed);
  const clearanceM = groundClearanceM(gearPosition, config);
  const penetrationM = surfaceY + clearanceM - y;
  const aglM = y - surfaceY;
  if (!(penetrationM > 0)) {
    return { forceWorld: { x: 0, y: 0, z: 0 }, penetrationM, aglM, clearanceM, contact: false };
  }
  const normalAccel = Math.min(
    MAX_GROUND_ACCEL_MPS2,
    GROUND_SPRING_S2 * penetrationM + GROUND_DAMPING_PER_S * Math.max(0, -velocityWorld.y),
  );
  let fx = 0;
  let fz = 0;
  const vh = Math.hypot(velocityWorld.x, velocityWorld.z);
  if (vh > 1e-6) {
    const frictionAccel = GROUND_FRICTION_MU * normalAccel;
    fx = -frictionAccel * (velocityWorld.x / vh) * massKg;
    fz = -frictionAccel * (velocityWorld.z / vh) * massKg;
  }
  return {
    forceWorld: { x: fx, y: normalAccel * massKg, z: fz },
    penetrationM,
    aglM,
    clearanceM,
    contact: true,
  };
}
