import * as THREE from 'three';
import type { QualityTier } from '../shared/contracts';
import { P2_GEOMETRY } from '../shared/contracts';
import type { Planform } from './planform';
import { loftRings, mergeParts } from './geometry';
import { clamp, ensureIndexed, interp1D, lerp } from './mathUtils';

export type IntakeKind = 'dorsal' | 'ventral-left' | 'ventral-right';
type Pt3 = [number, number, number];

function signPow(v: number, e: number): number {
  return Math.sign(v) * Math.pow(Math.abs(v), e);
}

function superellipseRing(
  n: number, cx: number, cy: number, zBase: number,
  rx: number, ryTop: number, ryBot: number, exp: number,
  zRakeFn: (theta: number) => number = () => 0,
  bumpFn?: (theta: number) => number,
): Pt3[] {
  const ring: Pt3[] = [];
  for (let i = 0; i < n; i++) {
    const theta = Math.PI / 2 + (i / n) * Math.PI * 2;
    const ct = Math.cos(theta), st = Math.sin(theta);
    let x = cx + rx * signPow(ct, exp);
    const y0 = cy + (st >= 0 ? ryTop : ryBot) * signPow(st, exp);
    let y = y0;
    if (bumpFn) {
      const b = bumpFn(theta);
      x += Math.sign(ct) * b * 0.65;
      y += Math.max(0, st) * b;
    }
    ring.push([x, y, zBase + zRakeFn(theta)]);
  }
  return ring;
}

function flipWinding(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const idx = g.index!;
  const arr = idx.array as Uint32Array;
  for (let t = 0; t < arr.length; t += 3) {
    const tmp = arr[t + 1]; arr[t + 1] = arr[t + 2]; arr[t + 2] = tmp;
  }
  idx.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

/** Lip annulus band from outer ring to inner ring (CCW in x,y), facing -Z (toward incoming air). */
function buildLipBand(outer: readonly Pt3[], inner: readonly Pt3[]): THREE.BufferGeometry {
  const n = outer.length;
  const pos: number[] = [], uv: number[] = [], col: number[] = [];
  const push = (p: Pt3, u: number, v: number) => { pos.push(p[0], p[1], p[2]); uv.push(u, v); col.push(1.16, 1.16, 1.16); };
  const indices: number[] = [];
  let k = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    push(outer[i], i / n, 0); push(inner[i], i / n, 1); push(inner[j], (i + 1) / n, 1);
    push(outer[i], i / n, 0); push(inner[j], (i + 1) / n, 1); push(outer[j], (i + 1) / n, 0);
    indices.push(k, k + 1, k + 2, k + 3, k + 4, k + 5);
    k += 6;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Dark end bulkhead disk facing -Z (toward intake mouth). */
function capDiskFacingNegativeZ(ring: readonly Pt3[]): THREE.BufferGeometry {
  let cx = 0, cy = 0, cz = 0;
  for (const p of ring) { cx += p[0]; cy += p[1]; cz += p[2]; }
  cx /= ring.length; cy /= ring.length; cz /= ring.length;
  const pos: number[] = [cx, cy, cz], uv: number[] = [0.5, 0.5], col: number[] = [0.03, 0.03, 0.03];
  for (const p of ring) { pos.push(...p); uv.push(0.5, 0.5); col.push(0.03, 0.03, 0.03); }
  const indices: number[] = [];
  for (let i = 1; i <= ring.length; i++) {
    const next = i === ring.length ? 1 : i + 1;
    indices.push(0, next, i); // normal -Z
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(indices);
  ensureIndexed(g);
  g.computeVertexNormals();
  return g;
}

interface IntakeSpec {
  cxAt: (t: number) => number;
  cyAt: (t: number) => number;
  zAt: (t: number) => number;
  rxAt: (t: number) => number;
  ryTopAt: (t: number) => number;
  ryBotAt: (t: number) => number;
  lipRake: (theta: number) => number;
  bumpFnAt?: (t: number) => (theta: number) => number;
  innerLip: Pt3[];
  ductEndCenter: (t: number) => { cx: number; cy: number; z: number; scale: number };
}

function buildHollowIntake(spec: IntakeSpec, nRing: number, nOuter: number, nInner: number): THREE.BufferGeometry {
  const exp = 0.82; // rounded-trapezoid cross section (2/n, n ~ 2.44)
  const outerRings: Pt3[][] = [];
  for (let s = 0; s < nOuter; s++) {
    const t = s / (nOuter - 1);
    const rakeScale = t < 0.68 ? 0 : (t - 0.68) / 0.32;
    outerRings.push(superellipseRing(
      nRing, spec.cxAt(t), spec.cyAt(t), spec.zAt(t), spec.rxAt(t), spec.ryTopAt(t), spec.ryBotAt(t), exp,
      (th) => spec.lipRake(th) * rakeScale, spec.bumpFnAt ? spec.bumpFnAt(t) : undefined,
    ));
  }
  const outerShell = loftRings(outerRings, { capStart: true, capEnd: false, uScale: 1, vScale: 2, colorAt: () => [1, 1, 1] });
  const lipAnnulus = buildLipBand(outerRings[outerRings.length - 1], spec.innerLip);

  const innerRings: Pt3[][] = [];
  for (let s = 0; s < nInner; s++) {
    const t = s / (nInner - 1);
    const end = spec.ductEndCenter(t);
    const ring: Pt3[] = [];
    const lipCenterX = spec.cxAt(1), lipCenterY = spec.cyAt(1);
    for (let i = 0; i < nRing; i++) {
      const offX = (spec.innerLip[i][0] - lipCenterX) * end.scale;
      const offY = (spec.innerLip[i][1] - lipCenterY) * end.scale;
      const zSmooth = lerp(spec.innerLip[i][2], end.z, t * t * (3 - 2 * t));
      ring.push([end.cx + offX, end.cy + offY, zSmooth]);
    }
    innerRings.push(ring);
  }
  const innerDuct = flipWinding(loftRings(innerRings, {
    capStart: false, capEnd: false, uScale: 1, vScale: 2,
    colorAt: (_r, sIdx) => { const d = lerp(0.15, 0.035, sIdx / (nInner - 1)); return [d, d, d]; },
  }));
  const bulkhead = capDiskFacingNegativeZ(innerRings[innerRings.length - 1]);
  return mergeParts([outerShell, lipAnnulus, innerDuct, bulkhead]);
}

export function buildIntakeGeometry(kind: IntakeKind, planform: Planform, tier: QualityTier): THREE.BufferGeometry {
  const nRing = tier === 'high' ? 56 : tier === 'medium' ? 34 : 18;
  const nOuter = tier === 'high' ? 36 : tier === 'medium' ? 24 : 11;
  const nInner = tier === 'high' ? 20 : tier === 'medium' ? 14 : 7;

  if (kind === 'dorsal') {
    const zLipBase = planform.zOfNorm(P2_GEOMETRY.dorsalIntakeZNormMin + 0.008);
    const bodyTopM = planform.upperSurfaceYAtZ(0, zLipBase);
    const cyM = bodyTopM + 0.25;
    const rxM = 1.04, ryTopM = 0.42, ryBotM = 0.35;
    const tK = [0, 0.2, 0.45, 0.7, 0.88, 1];
    const zK = [0.58, 0.51, 0.415, 0.335, 0.272, 0.288].map((v) => planform.zOfNorm(v));
    const cyOffsets = [-0.3, -0.22, -0.2, -0.2, -0.14, 0];
    const cyK = cyOffsets.map((off, i) => i < 5 ? planform.upperSurfaceYAtZ(0, zK[i]) + off : cyM);
    const lipRake = (theta: number) => lerp(-0.22, 0.06, clamp((1 - Math.sin(theta)) * 0.5, 0, 1));
    const innerLip: Pt3[] = [];
    for (let i = 0; i < nRing; i++) {
      const theta = Math.PI / 2 + (i / nRing) * Math.PI * 2;
      const ct = Math.cos(theta), st = Math.sin(theta);
      innerLip.push([
        (rxM - 0.11) * signPow(ct, 0.82),
        cyM + (st >= 0 ? ryTopM - 0.095 : ryBotM - 0.095) * signPow(st, 0.82),
        zLipBase + lipRake(theta) + 0.025,
      ]);
    }
    return buildHollowIntake({
      cxAt: () => 0, cyAt: (t) => interp1D(tK, cyK, t), zAt: (t) => interp1D(tK, zK, t),
      rxAt: (t) => interp1D(tK, [0.78, 0.94, 1.06, 1.08, 1.06, rxM], t),
      ryTopAt: (t) => interp1D(tK, [0.55, 0.68, 0.84, 0.86, 0.72, ryTopM], t),
      ryBotAt: (t) => interp1D(tK, [0.5, 0.5, 0.52, 0.5, 0.44, ryBotM], t),
      lipRake, innerLip,
      ductEndCenter: (t) => ({ cx: 0.14 * Math.sin(t * Math.PI), cy: cyM - 0.42 * t, z: zLipBase + 2.75, scale: lerp(1, 0.58, t) }),
    }, nRing, nOuter, nInner);
  }

  const side = kind === 'ventral-left' ? -1 : 1;
  const cxM = side * P2_GEOMETRY.intakeLateralFraction * planform.spanM;
  const zLipBase = planform.zOfNorm(P2_GEOMETRY.ventralIntakeZNormMin + 0.006);
  const cyM = -0.66;
  const rxM = 0.85, ryTopM = 0.5, ryBotM = 0.55;
  const tK = [0, 0.2, 0.45, 0.7, 0.88, 1];
  const zK = [0.5, 0.43, 0.35, 0.275, 0.225, 0.228].map((v) => planform.zOfNorm(v));
  const lipRake = (theta: number) => lerp(0.22, -0.46, clamp((1 - Math.sin(theta)) * 0.5, 0, 1));
  const innerLip: Pt3[] = [];
  for (let i = 0; i < nRing; i++) {
    const theta = Math.PI / 2 + (i / nRing) * Math.PI * 2;
    const ct = Math.cos(theta), st = Math.sin(theta);
    innerLip.push([
      cxM + (rxM - 0.1) * signPow(ct, 0.82),
      cyM + (st >= 0 ? ryTopM - 0.095 : ryBotM - 0.095) * signPow(st, 0.82),
      zLipBase + lipRake(theta) + 0.03,
    ]);
  }
  return buildHollowIntake({
    cxAt: (t) => lerp(cxM * 0.94, cxM, t), cyAt: (t) => interp1D(tK, [-0.32, -0.44, -0.55, -0.62, -0.65, cyM], t),
    zAt: (t) => interp1D(tK, zK, t),
    rxAt: (t) => interp1D(tK, [0.68, 0.78, 0.84, 0.87, 0.87, rxM], t),
    ryTopAt: (t) => interp1D(tK, [0.38, 0.46, 0.52, 0.55, 0.54, ryTopM], t),
    ryBotAt: (t) => interp1D(tK, [0.4, 0.5, 0.55, 0.58, 0.57, ryBotM], t),
    lipRake,
    bumpFnAt: (t) => (theta: number) => {
      const w = Math.max(0, Math.cos(theta) * (-side)) * Math.max(0, Math.sin(theta));
      const env = Math.exp(-Math.pow((t - 0.84) / 0.2, 2));
      return 0.26 * env * w;
    },
    innerLip,
    ductEndCenter: (t) => ({ cx: cxM - side * 0.44 * t, cy: cyM + 0.34 * t, z: zLipBase + 2.65, scale: lerp(1, 0.58, t) }),
  }, nRing, nOuter, nInner);
}
