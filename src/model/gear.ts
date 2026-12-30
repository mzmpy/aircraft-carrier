import * as THREE from 'three';
import type { QualityTier } from '../shared/contracts';
import { P2_GEOMETRY } from '../shared/contracts';
import type { Planform } from './planform';
import { boxColored, buildTireGeometry, cylinderBetween, mergeParts } from './geometry';
import { buildGearDoorSlab, buildOutlineRibbon } from './body';
import { degToRad, lerp, smoothstep } from './mathUtils';

export type GearUnitKey = 'main-left' | 'main-right' | 'nose';

export interface GearRigSpec {
  key: GearUnitKey;
  partId: 'main-gear-left' | 'main-gear-right' | 'nose-gear';
  xM: number;
  zM: number;
  pivotY: number;
  strutLenM: number;
  tireRadiusM: number;
  tireWidthM: number;
  wheelHalfSpacingM: number; // lateral offset +- of each wheel center along X
  foldAngleZDeg: number; // rotation about Z at gp=0 (0 for nose)
  foldAngleXDeg: number; // rotation about X at gp=0
  bayHalfW: number;
  bayHalfL: number;
}

export function gearRigSpecs(planform: Planform): GearRigSpec[] {
  const groundY = -planform.cgHeightAboveGroundM; // -2.6 m
  const rMain = 0.44, rNose = 0.34;
  const mainX = P2_GEOMETRY.mainGearXFraction * planform.spanM; // +-2.9718 m
  const mainPivotY = -0.42;
  const nosePivotY = -0.30;
  const noseZ = planform.zOfNorm(P2_GEOMETRY.noseGearZNorm); // zNorm 0.12
  const mainZ = planform.zOfNorm(P2_GEOMETRY.mainGearZNorm); // zNorm 0.55
  const mainLen = mainPivotY - (groundY + rMain);
  const noseLen = nosePivotY - (groundY + rNose);
  return [
    {
      key: 'main-left', partId: 'main-gear-left', xM: -mainX, zM: mainZ,
      pivotY: mainPivotY, strutLenM: mainLen, tireRadiusM: rMain, tireWidthM: 0.25, wheelHalfSpacingM: 0.17,
      foldAngleZDeg: 92, foldAngleXDeg: 0, bayHalfW: 0.62, bayHalfL: 0.88,
    },
    {
      key: 'main-right', partId: 'main-gear-right', xM: mainX, zM: mainZ,
      pivotY: mainPivotY, strutLenM: mainLen, tireRadiusM: rMain, tireWidthM: 0.25, wheelHalfSpacingM: 0.17,
      foldAngleZDeg: -92, foldAngleXDeg: 0, bayHalfW: 0.62, bayHalfL: 0.88,
    },
    {
      key: 'nose', partId: 'nose-gear', xM: 0, zM: noseZ,
      pivotY: nosePivotY, strutLenM: noseLen, tireRadiusM: rNose, tireWidthM: 0.21, wheelHalfSpacingM: 0.18,
      foldAngleZDeg: 0, foldAngleXDeg: -96, bayHalfW: 0.52, bayHalfL: 0.74,
    },
  ];
}

/** Strut + oleo + torque links + axle + truck + hubs in strutPivot local space (deployed straight down -Y). */
export function buildStrutAssemblyGeometry(spec: GearRigSpec, tier: QualityTier): THREE.BufferGeometry {
  const seg = tier === 'high' ? 20 : tier === 'medium' ? 14 : 10;
  const L = spec.strutLenM;
  const paint: [number, number, number] = [0.78, 0.8, 0.82];
  const chrome: [number, number, number] = [1.15, 1.17, 1.2];
  const dark: [number, number, number] = [0.35, 0.37, 0.39];
  const parts: THREE.BufferGeometry[] = [
    cylinderBetween(0, 0.06, 0, 0, -L * 0.62, 0, 0.09, 0.085, seg, paint),
    cylinderBetween(0, -L * 0.48, 0, 0, -L, 0, 0.062, 0.06, seg, chrome),
    // Upper oleo collar & lower axle housing
    cylinderBetween(0, -L * 0.16, 0, 0, -L * 0.22, 0, 0.104, 0.104, seg, dark),
    cylinderBetween(0, -L * 0.6, 0, 0, -L * 0.66, 0, 0.082, 0.082, seg, dark),
    // Drag brace & side brace angled fore/aft
    cylinderBetween(0, -L * 0.1, -spec.bayHalfL * 0.65, 0, -L * 0.55, 0, 0.035, 0.032, 10, paint),
    cylinderBetween(0, -L * 0.12, spec.bayHalfL * 0.55, 0, -L * 0.5, 0, 0.03, 0.03, 10, dark),
    // Axle along X
    cylinderBetween(-spec.wheelHalfSpacingM * 1.9, -L, 0, spec.wheelHalfSpacingM * 1.9, -L, 0, 0.048, 0.048, 12, dark),
    // Side-by-side truck bogie beam (P2 signature)
    boxColored(spec.wheelHalfSpacingM * 3.4, 0.11, 0.24, paint),
  ];
  // Place truck beam at axle height.
  parts[parts.length - 1].translate(0, -L + 0.05, 0);
  // Torque link scissor pair
  parts.push(cylinderBetween(0, -L * 0.42, 0.1, 0, -L * 0.56, 0.13, 0.022, 0.022, 8, dark));
  parts.push(cylinderBetween(0, -L * 0.56, 0.13, 0, -L * 0.7, 0.08, 0.022, 0.022, 8, dark));
  // Metallic wheel hubs & brake packs at +-wheelHalfSpacingM
  for (const sgn of [-1, 1]) {
    const xc = sgn * spec.wheelHalfSpacingM;
    const w = spec.tireWidthM;
    parts.push(cylinderBetween(xc - w * 0.46, -L, 0, xc + w * 0.46, -L, 0, spec.tireRadiusM * 0.56, spec.tireRadiusM * 0.56, seg, [0.86, 0.88, 0.9]));
    parts.push(cylinderBetween(xc - w * 0.52, -L, 0, xc + w * 0.52, -L, 0, spec.tireRadiusM * 0.32, spec.tireRadiusM * 0.32, 12, dark));
  }
  const merged = mergeParts(parts);
  merged.computeBoundingBox(); merged.computeBoundingSphere();
  return merged;
}

export interface GearDoorSpec {
  side: -1 | 1; // -1 left/outboard-left, +1 right
  hingeX: number;
  hingeY: number;
  zM: number;
  widthM: number; // extent inboard from hinge
  lengthM: number;
  maxOpenRad: number;
  notchDepthM: number;
  slotHalfZM: number;
}

/** Door slab geometry in doorPivot local space: hinge at local x=0, panel extends +side * x inboard. */
export function buildGearDoorLocalGeometry(d: GearDoorSpec, tier: QualityTier): THREE.BufferGeometry {
  const teeth = tier === 'high' ? 14 : tier === 'medium' ? 10 : 6;
  const g = buildGearDoorSlab(d.widthM, d.lengthM, d.slotHalfZM, teeth, d.notchDepthM);
  // Shift so hinge edge x=-w/2 sits at local x=0 and inboard edge extends along d.side.
  g.translate(d.widthM * 0.5, 0, 0);
  if (d.side === 1) g.scale(-1, 1, 1); // mirror along -X for right hinge (winding flipped next)
  if (d.side === 1) {
    const arr = g.index!.array as Uint32Array;
    for (let t = 0; t < arr.length; t += 3) { const tmp = arr[t + 1]; arr[t + 1] = arr[t + 2]; arr[t + 2] = tmp; }
    g.computeVertexNormals();
  }
  return g;
}

export function gearDoorSpecsFor(planform: Planform, key: GearUnitKey): GearDoorSpec[] {
  const spec = gearRigSpecs(planform).find((s) => s.key === key)!;
  const out: GearDoorSpec[] = [];
  if (key !== 'nose') {
    // Full-bay door with U-shaped strut clearance notch on its inboard free edge.
    const dir = spec.xM < 0 ? -1 : 1; // outboard direction sign
    const hx = spec.xM + dir * 0.66;
    const widthM = 1.30;
    const strutLocalX = -dir * 0.66; // in local unmirrored coordinates, strut is at x = widthM? computed below
    void strutLocalX;
    // In unmirrored slab local coords (hinge at x=0, extends +widthM): strut is at x = |hx - xM| = 0.66.
    const notchInnerX = 0.66 - 0.15; // clears strut oleo radius 0.09 with 6 cm margin
    const notchDepthM = widthM - notchInnerX;
    const yB = planform.lowerSurfaceYAtZ(spec.xM, spec.zM);
    out.push({
      side: spec.xM < 0 ? -1 : 1, hingeX: hx, hingeY: yB - 0.004, zM: spec.zM,
      widthM, lengthM: spec.bayHalfL * 1.95, maxOpenRad: degToRad(66), notchDepthM, slotHalfZM: 0.21,
    });
  } else {
    for (const s of [-1, 1] as const) {
      const hx = s * 0.54;
      const yB = planform.lowerSurfaceYAtZ(hx, spec.zM);
      out.push({ side: s, hingeX: hx, hingeY: yB - 0.005, zM: spec.zM, widthM: 0.42, lengthM: spec.bayHalfL * 1.8, maxOpenRad: degToRad(70), notchDepthM: 0, slotHalfZM: 0 });
    }
  }
  return out;
}

export function buildBayCollarGeometry(planform: Planform, spec: GearRigSpec, tier: QualityTier): THREE.BufferGeometry | null {
  if (tier === 'low') return null;
  const pts: [number, number][] = [];
  const n = tier === 'high' ? 6 : 4;
  const x0 = spec.xM - spec.bayHalfW, x1 = spec.xM + spec.bayHalfW;
  const z0 = spec.zM - spec.bayHalfL, z1 = spec.zM + spec.bayHalfL;
  for (let i = 0; i <= n; i++) pts.push([lerp(x0, x1, i / n), z0]);
  for (let i = 1; i <= n; i++) pts.push([x1, lerp(z0, z1, i / n)]);
  for (let i = 1; i <= n; i++) pts.push([lerp(x1, x0, i / n), z1]);
  for (let i = 1; i < n; i++) pts.push([x0, lerp(z1, z0, i / n)]);
  return buildOutlineRibbon(pts, (x, z) => planform.lowerSurfaceYAtZ(x, z) - 0.004, 0.022, [0.24, 0.24, 0.24]);
}

export function tireGeometryFor(spec: GearRigSpec, tier: QualityTier): THREE.BufferGeometry {
  const radial = tier === 'high' ? 36 : tier === 'medium' ? 24 : 14;
  return buildTireGeometry(spec.tireRadiusM, spec.tireWidthM, radial, tier === 'high' ? 20 : 10);
}

export function applyGearKinematics(
  specs: readonly GearRigSpec[],
  strutPivots: readonly THREE.Object3D[],
  doorPivots: readonly (readonly THREE.Object3D[])[],
  gpRaw: number,
): number {
  const gp = Math.max(0, Math.min(1, Number.isFinite(gpRaw) ? gpRaw : 1));
  const door01 = gp >= 0.999 ? 0 : Math.min(1, gp / 0.22);
  const strut01 = smoothstep(0.08, 0.88, gp);
  specs.forEach((s, i) => {
    const p = strutPivots[i];
    p.rotation.z = (1 - strut01) * degToRad(s.foldAngleZDeg);
    p.rotation.x = (1 - strut01) * degToRad(s.foldAngleXDeg);
    doorPivots[i].forEach((dp, j) => {
      // Left/outboard negative side extends +X or -X handled via side stored on userData.
      const sideSign = (dp.userData.doorSideSign as number) ?? 1;
      const maxRad = (dp.userData.doorMaxOpenRad as number) ?? degToRad(66);
      // Left (side -1) local panel extends +X -> negative Z rotation swings it down; right side +1 opposite.
      const rotSign = sideSign < 0 ? -1 : 1;
      dp.rotation.z = rotSign * door01 * maxRad;
    });
  });
  return gp;
}
