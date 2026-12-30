import * as THREE from 'three';
import type { QualityTier } from '../shared/contracts';
import { P2_GEOMETRY } from '../shared/contracts';
import type { Planform } from './planform';
import { boxColored, buildPrismXZ, cylinderBetween, loftRings, mergeParts } from './geometry';
import { clamp, degToRad, ensureIndexed, interp1D, lerp, paintGeometry } from './mathUtils';
import { leadingUForZNorm } from './body';

type Pt3 = [number, number, number];

function orientPatchOutward(g: THREE.BufferGeometry, refCenter: THREE.Vector3): THREE.BufferGeometry {
  const idx = g.index!;
  const pos = g.getAttribute('position');
  const arr = idx.array as Uint32Array;
  const c = new THREE.Vector3(), n = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  for (let t = 0; t < arr.length; t += 3) {
    a.fromBufferAttribute(pos, arr[t]); b.fromBufferAttribute(pos, arr[t + 1]); d.fromBufferAttribute(pos, arr[t + 2]);
    n.subVectors(b, a).cross(d.subVectors(d, a));
    c.addVectors(a, b).add(d).multiplyScalar(1 / 3).sub(refCenter);
    if (n.dot(c) < 0) { const tmp = arr[t + 1]; arr[t + 1] = arr[t + 2]; arr[t + 2] = tmp; }
  }
  idx.needsUpdate = true; g.computeVertexNormals(); return g;
}

export interface CanopyGeometrySet {
  glassLocal: THREE.BufferGeometry; // relative to canopyPivot (rear hinge)
  frameLocal: THREE.BufferGeometry; // relative to canopyPivot
  interiorRoot: THREE.BufferGeometry; // static in root/part coordinates
  pivotPos: THREE.Vector3;
  apexLocal: THREE.Vector3; // canopy exterior apex local to pivot (for hotspot anchor)
  frontRefLocal: THREE.Vector3;
}

const CANOPY_T_KNOTS: readonly number[] = [0, 0.05, 0.12, 0.22, 0.34, 0.46, 0.6, 0.74, 0.86, 0.95, 1];
const CANOPY_W_KNOTS: readonly number[] = [0.38, 0.5, 0.68, 0.88, 1.03, 1.12, 1.13, 1.06, 0.83, 0.44, 0.07];
const CANOPY_H_KNOTS: readonly number[] = [0.12, 0.24, 0.42, 0.64, 0.82, 0.92, 0.95, 0.88, 0.68, 0.36, 0.06];

export function canopyHalfWidthAt(t: number): number {
  return Math.max(0.05, interp1D(CANOPY_T_KNOTS, CANOPY_W_KNOTS, clamp(t, 0, 1)));
}

function canopyHeightAt(t: number): number {
  return interp1D(CANOPY_T_KNOTS, CANOPY_H_KNOTS, clamp(t, 0, 1));
}

/** Closed planar cap polygon between an arch polyline and the body sill curve (no open arch mouth). */
function buildArchEndCap(ringPts: readonly Pt3[], yFloorFn: (x: number, z: number) => number, z: number): THREE.BufferGeometry {
  const outline: [number, number][] = [];
  for (const [x, y] of ringPts) outline.push([x, y]);
  const nSill = 24;
  const xRight = ringPts[ringPts.length - 1][0], xLeft = ringPts[0][0];
  for (let i = 1; i < nSill; i++) {
    const x = lerp(xRight, xLeft, i / nSill);
    outline.push([x, yFloorFn(x, z) + 0.005]);
  }
  const contour = outline.map(([x, y]) => new THREE.Vector2(x, y));
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  const pos: number[] = [], uv: number[] = [], col: number[] = [];
  for (const tri of tris) {
    for (const k of tri) {
      const [x, y] = outline[k];
      pos.push(x, y, z); uv.push(x * 0.4, y * 0.4); col.push(1, 1, 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  ensureIndexed(g);
  g.computeVertexNormals();
  return g;
}

export function buildCanopyGeometry(planform: Planform, tier: QualityTier): CanopyGeometrySet {
  const nLen = tier === 'high' ? 56 : tier === 'medium' ? 36 : 16;
  const nArch = tier === 'high' ? 48 : tier === 'medium' ? 30 : 14;
  const znMin = P2_GEOMETRY.canopyZNormMin, znMax = P2_GEOMETRY.canopyZNormMax;
  const zRear = planform.zOfNorm(znMax), zFront = planform.zOfNorm(znMin);
  const yBaseAt = (x: number, z: number) => planform.upperSurfaceYAtZ(x, z);

  const ringAt = (t: number): Pt3[] => {
    const z = lerp(zRear, zFront, t);
    const w = canopyHalfWidthAt(t);
    const h = canopyHeightAt(t);
    const pts: Pt3[] = [];
    for (let j = 0; j <= nArch; j++) {
      const a = lerp(-1, 1, j / nArch);
      const x = a * w;
      const arch = Math.pow(Math.max(0, 1 - a * a), 0.58) * h;
      pts.push([x, yBaseAt(x, z) + arch + 0.006, z]);
    }
    return pts;
  };
  const rings: Pt3[][] = [];
  for (let i = 0; i < nLen; i++) rings.push(ringAt(i / (nLen - 1)));
  // Loft open arch strip manually (no bottom closure so cockpit visible underneath).
  const glassOpen = buildStripLoft(rings, 1.0);
  const refC = new THREE.Vector3(0, yBaseAt(0, lerp(zRear, zFront, 0.5)) - 1.2, lerp(zRear, zFront, 0.5));
  orientPatchOutward(glassOpen, refC);
  const frontCap = buildArchEndCap(rings[rings.length - 1], yBaseAt, zFront);

  // Rear hinge pivot position at rear sill center.
  const pivotPos = new THREE.Vector3(0, yBaseAt(0, zRear), zRear);
  const glassLocal = mergeParts([glassOpen, frontCap]);
  glassLocal.translate(-pivotPos.x, -pivotPos.y, -pivotPos.z);

  // Slim low-profile sill rails (r ~0.017 m) cradling the glass edge + exact-width rear cross bar + rear bulkhead.
  const frameParts: THREE.BufferGeometry[] = [];
  const nRail = tier === 'high' ? 24 : tier === 'medium' ? 16 : 10;
  for (const side of [-1, 1]) {
    for (let i = 0; i < nRail; i++) {
      const t0 = i / nRail, t1 = (i + 1) / nRail;
      const z0 = lerp(zRear, zFront, t0), z1 = lerp(zRear, zFront, t1);
      const x0 = side * canopyHalfWidthAt(t0), x1 = side * canopyHalfWidthAt(t1);
      frameParts.push(cylinderBetween(x0, yBaseAt(x0, z0) + 0.007, z0, x1, yBaseAt(x1, z1) + 0.007, z1, 0.017, 0.016, 8, [0.86, 0.87, 0.88]));
    }
  }
  // Rear cross bar aligned to exact true rear ring endpoints (rings[0] left/right sill ends), radius 0.018 m.
  const rearRing = rings[0];
  const leftSillPt = rearRing[0], rightSillPt = rearRing[rearRing.length - 1];
  frameParts.push(cylinderBetween(leftSillPt[0], leftSillPt[1], zRear, rightSillPt[0], rightSillPt[1], zRear, 0.018, 0.018, 12, [0.9, 0.91, 0.92]));
  // Solid rear bulkhead plates (front/back faces of thin slab) closing the rear arch mouth in closed and open states.
  const rearSlabA = buildArchEndCap(rearRing, yBaseAt, zRear - 0.011);
  {
    const idx = rearSlabA.index!;
    const arr = idx.array as Uint32Array;
    for (let t = 0; t < arr.length; t += 3) { const tmp = arr[t + 1]; arr[t + 1] = arr[t + 2]; arr[t + 2] = tmp; }
    idx.needsUpdate = true;
    rearSlabA.computeVertexNormals();
  }
  const rearSlabB = buildArchEndCap(rearRing, yBaseAt, zRear + 0.011);
  for (const slab of [rearSlabA, rearSlabB]) {
    const col = slab.getAttribute('color') as THREE.BufferAttribute;
    for (let i = 0; i < col.count; i++) col.setXYZ(i, 1.04, 1.05, 1.06);
  }
  frameParts.push(rearSlabA, rearSlabB);
  const frameRoot = mergeParts(frameParts);
  const frameLocal = frameRoot;
  frameLocal.translate(-pivotPos.x, -pivotPos.y, -pivotPos.z);

  // Cockpit interior: dark tub, 2 side-by-side seats with headrests, 2 angled green-tint HUD panes.
  const intParts: THREE.BufferGeometry[] = [];
  const zCabinMid = lerp(zRear, zFront, 0.46);
  const sillY = yBaseAt(0, zCabinMid);
  const tubW = 1.86, tubL = (zRear - zFront) * 0.82;
  intParts.push(boxColored(tubW, 0.1, tubL, [0.14, 0.15, 0.16]));
  intParts[intParts.length - 1].translate(0, sillY - 0.62, zCabinMid);
  // Side consoles / tub walls
  for (const sx of [-1, 1]) {
    const wall = boxColored(0.09, 0.52, tubL, [0.18, 0.19, 0.2]);
    wall.translate(sx * (tubW * 0.5 - 0.04), sillY - 0.36, zCabinMid);
    intParts.push(wall);
  }
  for (const seatX of [-0.47, 0.47]) {
    const zSeat = lerp(zRear, zFront, 0.38);
    const baseY = sillY - 0.5;
    const cushion = boxColored(0.44, 0.12, 0.48, [0.28, 0.29, 0.3]);
    cushion.translate(seatX, baseY, zSeat); intParts.push(cushion);
    const back = boxColored(0.44, 0.62, 0.11, [0.24, 0.26, 0.27], 0.3);
    back.translate(seatX, baseY + 0.3, zSeat + 0.22); intParts.push(back);
    const headrest = boxColored(0.3, 0.2, 0.16, [0.34, 0.35, 0.36], 0.3);
    headrest.translate(seatX, baseY + 0.62, zSeat + 0.31); intParts.push(headrest);
    // Harness/shoulder detail bar
    const bar = boxColored(0.36, 0.035, 0.03, [0.42, 0.43, 0.44]);
    bar.translate(seatX, baseY + 0.48, zSeat + 0.19); intParts.push(bar);
    // HUD support shroud + green reflective combiner pane
    const zHud = lerp(zRear, zFront, 0.72);
    const hudBaseY = yBaseAt(seatX, zHud) + 0.02;
    const shroud = boxColored(0.28, 0.1, 0.22, [0.12, 0.13, 0.14]);
    shroud.translate(seatX, hudBaseY + 0.05, zHud); intParts.push(shroud);
    const pane = boxColored(0.24, 0.2, 0.012, [0.44, 1.38, 0.86], 0.36);
    pane.translate(seatX, hudBaseY + 0.2, zHud - 0.03); intParts.push(pane);
  }
  const interiorRoot = mergeParts(intParts);

  const zApex = lerp(zRear, zFront, 0.58);
  const apexRoot = new THREE.Vector3(0, yBaseAt(0, zApex) + canopyHeightAt(0.58) + 0.06, zApex);
  const apexLocal = apexRoot.clone().sub(pivotPos);
  const frontRoot = new THREE.Vector3(0, yBaseAt(0, zFront + 0.5) + 0.16, zFront + 0.5);
  const frontRefLocal = frontRoot.clone().sub(pivotPos);

  return { glassLocal, frameLocal, interiorRoot, pivotPos, apexLocal, frontRefLocal };
}

function buildStripLoft(rings: readonly (readonly Pt3[])[], vScale: number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const nS = rings.length, nR = rings[0].length;
  for (let s = 0; s < nS; s++) {
    for (let r = 0; r < nR; r++) {
      pos.push(...rings[s][r]);
      uv.push(r / (nR - 1), (s / (nS - 1)) * vScale);
    }
  }
  for (let s = 0; s < nS - 1; s++) {
    for (let r = 0; r < nR - 1; r++) {
      const a = s * nR + r, b = s * nR + r + 1, c = (s + 1) * nR + r + 1, d = (s + 1) * nR + r;
      idx.push(a, b, c, a, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  ensureIndexed(g);
  g.computeVertexNormals(); g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

function surfaceNormalUpper(planform: Planform, x: number, z: number): THREE.Vector3 {
  const e = 0.03;
  const dydx = (planform.upperSurfaceYAtZ(x + e, z) - planform.upperSurfaceYAtZ(x - e, z)) / (2 * e);
  const dydz = (planform.upperSurfaceYAtZ(x, z + e) - planform.upperSurfaceYAtZ(x, z - e)) / (2 * e);
  return new THREE.Vector3(-dydx, 1, -dydz).normalize();
}

/** Beveled octagonal aperture plate placed flush on nose cheek along local surface normal. */
function aperturePlateAt(planform: Planform, side: number, zNorm: number, uFrac: number, wM: number, hM: number, bezelThickM: number): THREE.BufferGeometry {
  // Position on cheek using local chord position derived from x fraction of planform half width.
  const uGuess = leadingUForZNorm(planform, zNorm) * uFrac;
  const x = side * uGuess * planform.halfSpanM;
  const z = planform.zOfNorm(zNorm);
  const y = planform.upperSurfaceYAtZ(x, z);
  const n = surfaceNormalUpper(planform, x, z);
  // Local frame: local +Z = surface normal n; local +Y roughly dorsal tangent.
  const upRef = new THREE.Vector3(0, 1, 0);
  const xAxis = new THREE.Vector3().crossVectors(upRef, n).normalize();
  const yAxis = new THREE.Vector3().crossVectors(n, xAxis).normalize();
  const m = new THREE.Matrix4().makeBasis(xAxis, yAxis, n);
  const quat = new THREE.Quaternion().setFromRotationMatrix(m);
  const bevel = 0.22;
  const shape2d: [number, number][] = [
    [-wM / 2 + bevel * wM, -hM / 2], [wM / 2 - bevel * wM, -hM / 2], [wM / 2, -hM / 2 + bevel * hM], [wM / 2, hM / 2 - bevel * hM],
    [wM / 2 - bevel * wM, hM / 2], [-wM / 2 + bevel * wM, hM / 2], [-wM / 2, hM / 2 - bevel * hM], [-wM / 2, -hM / 2 + bevel * hM],
  ];
  // Build local prism along local Z: map (px, py) -> x = px, y = py with thin box extrusion via Shape+ExtrudeGeometry (pure math).
  const sh = new THREE.Shape();
  shape2d.forEach(([px, py], idx) => idx === 0 ? sh.moveTo(px, py) : sh.lineTo(px, py));
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: bezelThickM, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.014, bevelSegments: 1, steps: 1 });
  g.translate(0, 0, -0.008);
  // Paint window face vs dark bezel using vertex positions (outer side faces darker).
  const pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const nrm = g.getAttribute('normal');
  for (let i = 0; i < pos.count; i++) {
    const nz = nrm.getZ(i);
    const isGlassFace = nz > 0.85;
    const mCol = isGlassFace ? 1.0 : 0.24;
    col[i * 3] = mCol; col[i * 3 + 1] = mCol; col[i * 3 + 2] = mCol;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  ensureIndexed(g);
  g.applyQuaternion(quat);
  g.translate(x + n.x * 0.004, y + n.y * 0.004, z + n.z * 0.004);
  return g;
}

export function buildEoApertureGeometry(planform: Planform, side: -1 | 1): { geometry: THREE.BufferGeometry; anchorLocal: THREE.Vector3 } {
  // Golden EO window on forward nose cheek (glaring gold per S6).
  const g = aperturePlateAt(planform, side, 0.128, 0.78, 0.68, 0.36, 0.02);
  const uGuess = leadingUForZNorm(planform, 0.128) * 0.78;
  const x = side * uGuess * planform.halfSpanM, z = planform.zOfNorm(0.128);
  const n = surfaceNormalUpper(planform, x, z);
  const anchor = new THREE.Vector3(x, planform.upperSurfaceYAtZ(x, z), z).addScaledVector(n, 0.06);
  return { geometry: g, anchorLocal: anchor };
}

export function buildRfApertureGeometry(planform: Planform, side: -1 | 1): { geometry: THREE.BufferGeometry; anchorLocal: THREE.Vector3 } {
  // Matte RF/SLAR aperture slightly aft/outboard of EO window on forward fuselage cheek.
  const g = aperturePlateAt(planform, side, 0.172, 0.88, 0.56, 0.42, 0.016);
  const uGuess = leadingUForZNorm(planform, 0.172) * 0.88;
  const x = side * uGuess * planform.halfSpanM, z = planform.zOfNorm(0.172);
  const n = surfaceNormalUpper(planform, x, z);
  const anchor = new THREE.Vector3(x, planform.upperSurfaceYAtZ(x, z), z).addScaledVector(n, 0.06);
  return { geometry: g, anchorLocal: anchor };
}

export function buildPitotGeometry(planform: Planform): THREE.BufferGeometry {
  const noseTipZ = planform.zOfNorm(0); // exact bounds min z = noseZ
  const yN = planform.upperSurfaceYAtZ(0, noseTipZ + 0.12) - 0.02;
  // Short P2 air-data probe (less elaborate than P1 per S8); tip defines bounds nose Z.
  const parts = [
    cylinderBetween(0, yN, noseTipZ + 0.2, 0, yN, noseTipZ, 0.018, 0.005, 12, [1, 1, 1]),
    cylinderBetween(0, yN, noseTipZ + 0.22, 0, yN, noseTipZ + 0.12, 0.026, 0.022, 12, [0.85, 0.85, 0.85]),
  ];
  return mergeParts(parts);
}

/** Lighter dorsal conformal panel patches (lighter leading/dorsal area per S4/S11; antenna role is C inference). */
export function buildConformalDorsalGeometry(planform: Planform, tier: QualityTier): { geometry: THREE.BufferGeometry; anchor: THREE.Vector3 } {
  const patches: { x0: number; x1: number; zn0: number; zn1: number }[] = [
    { x0: -1.55, x1: 1.55, zn0: 0.565, zn1: 0.71 }, // aft dorsal deck light panel behind dorsal intake
    { x0: -2.6, x1: -1.9, zn0: 0.42, zn1: 0.56 },
    { x0: 1.9, x1: 2.6, zn0: 0.42, zn1: 0.56 },
  ];
  const parts: THREE.BufferGeometry[] = [];
  for (const p of patches) {
    // Subdivide into 6x6 conformal grid quads raised 8mm above dorsal skin.
    const nx = 6, nz = tier === 'high' ? 8 : 5;
    const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
    for (let j = 0; j <= nz; j++) {
      const z = planform.zOfNorm(lerp(p.zn0, p.zn1, j / nz));
      for (let i = 0; i <= nx; i++) {
        const x = lerp(p.x0, p.x1, i / nx);
        pos.push(x, planform.upperSurfaceYAtZ(x, z) + 0.008, z);
        uv.push(x * 0.3, z * 0.3); col.push(1.1, 1.1, 1.1);
      }
    }
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 2, d = a + nx + 1;
        idx.push(a, b, c, a, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    orientPatchOutward(g, new THREE.Vector3(0, -10, lerp(planform.zOfNorm(p.zn0), planform.zOfNorm(p.zn1), 0.5)));
    parts.push(g);
  }
  const zA = planform.zOfNorm(0.63);
  return { geometry: mergeParts(parts), anchor: new THREE.Vector3(0, planform.upperSurfaceYAtZ(0, zA) + 0.06, zA) };
}

export interface LightGeometries {
  port: THREE.BufferGeometry;
  starboard: THREE.BufferGeometry;
  formation: THREE.BufferGeometry;
}

export function buildLightGeometries(planform: Planform): LightGeometries {
  const xTip = planform.halfSpanM - 0.11;
  const zTip = planform.zOfNorm(0.78);
  const uTip = Math.abs(xTip) / planform.halfSpanM;
  const yTip = 0.5 * (planform.upperY(uTip, 0.32) + planform.lowerY(uTip, 0.32));
  const port = boxColored(0.08, 0.035, 0.13, [1, 1, 1]);
  port.translate(-xTip, yTip, zTip);
  const starboard = boxColored(0.08, 0.035, 0.13, [1, 1, 1]);
  starboard.translate(xTip, yTip, zTip);
  const f1 = boxColored(0.018, 0.025, 0.36, [1, 1, 1]); f1.translate(-1.38, planform.upperSurfaceYAtZ(-1.38, planform.zOfNorm(0.085)) + 0.008, planform.zOfNorm(0.085));
  const f2 = boxColored(0.018, 0.025, 0.36, [1, 1, 1]); f2.translate(1.38, planform.upperSurfaceYAtZ(1.38, planform.zOfNorm(0.085)) + 0.008, planform.zOfNorm(0.085));
  void paintGeometry; void degToRad;
  return { port, starboard, formation: mergeParts([f1, f2]) };
}

/** Restrained procedural markings mapped to markingAtlas quadrants (all merged into one mesh). */
export function buildMarkingGeometry(planform: Planform): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Helper to build a curved decal patch with explicit atlas UV rect [u0,v0,u1,v1] (pixel y/H convention).
  const addPatch = (center: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, normal: THREE.Vector3, sx: number, sy: number, nx: number, ny: number, rect: [number, number, number, number], surfY: (x: number, z: number) => number) => {
    const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
    for (let j = 0; j <= ny; j++) {
      const tv = j / ny; // 0 top -> 1 bottom in local up direction
      for (let i = 0; i <= nx; i++) {
        const tu = i / nx;
        const p = center.clone().addScaledVector(right, (tu - 0.5) * sx).addScaledVector(up, (0.5 - tv) * sy);
        p.y = surfY(p.x, p.z) + 0.012;
        pos.push(p.x, p.y, p.z);
        uv.push(lerp(rect[0], rect[2], tu), lerp(rect[1], rect[3], tv));
        col.push(1, 1, 1);
      }
    }
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 2, d = a + nx + 1;
        idx.push(a, b, c, a, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    orientPatchOutward(g, center.clone().addScaledVector(normal, -2));
    parts.push(g);
  };
  // Two '36' nose stencils on cheek (Q0 u 0..0.5, v 0..0.5 with digits inside x 36..230, y 46..172 of 512).
  const r36: [number, number, number, number] = [30 / 512, 42 / 512, 232 / 512, 176 / 512];
  for (const side of [-1, 1]) {
    const uG = leadingUForZNorm(planform, 0.096) * 0.72;
    const x = side * uG * planform.halfSpanM, z = planform.zOfNorm(0.096);
    const n = surfaceNormalUpper(planform, x, z);
    const right = new THREE.Vector3(0, 0, side < 0 ? -1 : 1); // readable forward->aft or aft->forward mirrored cleanly
    const up = new THREE.Vector3(0, 1, 0).projectOnPlane(n).normalize();
    addPatch(new THREE.Vector3(x, planform.upperSurfaceYAtZ(x, z), z), right, up, n, 0.62, 0.34, 6, 3, r36, planform.upperSurfaceYAtZ.bind(planform));
  }
  // Subdued low-vis star-bar on outer wing upper surfaces (Q1 u 0.5..1, y 64..192 px).
  const rStar: [number, number, number, number] = [272 / 512, 60 / 512, 496 / 512, 196 / 512];
  for (const side of [-1, 1]) {
    const x = side * 0.58 * planform.halfSpanM;
    const z = planform.zOfNorm(0.68);
    const n = surfaceNormalUpper(planform, x, z);
    const right = new THREE.Vector3(1, 0, 0).projectOnPlane(n).normalize();
    const up = new THREE.Vector3(0, 0, -1).projectOnPlane(n).normalize();
    addPatch(new THREE.Vector3(x, planform.upperSurfaceYAtZ(x, z), z), right, up, n, 1.22, 0.64, 6, 4, rStar, planform.upperSurfaceYAtZ.bind(planform));
  }
  // Intake warning chevrons near intake sides (Q2 x 16..176, y 304..384).
  const rWarn: [number, number, number, number] = [18 / 512, 302 / 512, 174 / 512, 384 / 512];
  for (const side of [-1, 1]) {
    const x = side * 0.185 * planform.halfSpanM;
    const z = planform.zOfNorm(0.30);
    const n = surfaceNormalUpper(planform, x, z);
    const right = new THREE.Vector3(1, 0, 0).projectOnPlane(n).normalize();
    const up = new THREE.Vector3(0, 0, -1).projectOnPlane(n).normalize();
    addPatch(new THREE.Vector3(x, planform.upperSurfaceYAtZ(x, z), z), right, up, n, 0.44, 0.24, 3, 2, rWarn, planform.upperSurfaceYAtZ.bind(planform));
  }
  void buildPrismXZ;
  return mergeParts(parts);
}
