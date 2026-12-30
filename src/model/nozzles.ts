import * as THREE from 'three';
import type { QualityTier } from '../shared/contracts';
import { P2_GEOMETRY } from '../shared/contracts';
import type { Planform } from './planform';
import { loftRings, mergeParts, boxColored } from './geometry';
import { clamp, ensureIndexed, lerp, paintGeometry } from './mathUtils';

type Pt3 = [number, number, number];

function signPow(v: number, e: number): number { return Math.sign(v) * Math.pow(Math.abs(v), e); }

function rectRing(n: number, cx: number, cy: number, z: number, rx: number, ry: number, jag = 0, zJag = 0): Pt3[] {
  const out: Pt3[] = [];
  for (let i = 0; i < n; i++) {
    const th = Math.PI / 2 + (i / n) * Math.PI * 2;
    const ct = Math.cos(th), st = Math.sin(th);
    const zz = z + (i % 2 === 0 ? jag : -jag);
    out.push([cx + rx * signPow(ct, 0.52), cy + ry * signPow(st, 0.52), zz + zJag]);
  }
  return out;
}

function flipWinding(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const arr = g.index!.array as Uint32Array;
  for (let t = 0; t < arr.length; t += 3) { const tmp = arr[t + 1]; arr[t + 1] = arr[t + 2]; arr[t + 2] = tmp; }
  g.index!.needsUpdate = true; g.computeVertexNormals(); return g;
}

function rimBand(outer: readonly Pt3[], inner: readonly Pt3[], color: [number, number, number], faceSignZ: number): THREE.BufferGeometry {
  const n = outer.length;
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  let k = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const push = (p: Pt3, u: number, v: number) => { pos.push(...p); uv.push(u, v); col.push(...color); };
    if (faceSignZ < 0) {
      push(outer[i], i / n, 0); push(inner[i], i / n, 1); push(inner[j], (i + 1) / n, 1);
      push(outer[i], i / n, 0); push(inner[j], (i + 1) / n, 1); push(outer[j], (i + 1) / n, 0);
    } else {
      push(outer[i], i / n, 0); push(inner[j], (i + 1) / n, 1); push(inner[i], i / n, 1);
      push(outer[i], i / n, 0); push(outer[j], (i + 1) / n, 0); push(inner[j], (i + 1) / n, 1);
    }
    idx.push(k, k + 1, k + 2, k + 3, k + 4, k + 5); k += 6;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); ensureIndexed(g); g.computeVertexNormals();
  return g;
}

function diskFacing(ring: readonly Pt3[], color: [number, number, number], facePosZ: boolean): THREE.BufferGeometry {
  let cx = 0, cy = 0, cz = 0;
  for (const p of ring) { cx += p[0]; cy += p[1]; cz += p[2]; }
  cx /= ring.length; cy /= ring.length; cz /= ring.length;
  const pos: number[] = [cx, cy, cz], uv: number[] = [0.5, 0.5], col: number[] = [...color];
  for (const p of ring) { pos.push(...p); uv.push(0.5, 0.5); col.push(...color); }
  const idx: number[] = [];
  for (let i = 1; i <= ring.length; i++) {
    const nx = i === ring.length ? 1 : i + 1;
    if (facePosZ) idx.push(0, i, nx); else idx.push(0, nx, i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); ensureIndexed(g); g.computeVertexNormals();
  return g;
}

/** Filter a ring/points subset of a superellipse perimeter belonging to upper (y>cy) or lower (y<=cy) half. */
export const NOZZLE_SERRATION_TEETH = 15;
export const NOZZLE_SERRATION_AMP_M = 0.024;

export function nozzleInnerTopLocalY(t: number): number { return lerp(0.24, 0.17, t); }
export function nozzleInnerBotLocalY(t: number): number { return lerp(-0.09, -0.04, t); }
function nozzlePlateThickM(t: number): number { return lerp(0.034, 0.024, t); }

/** Alternating sawtooth z offset across petal width: 15 teeth (30 intervals -> exact +-amp alternation). */
function serrationZOffset(u: number, enabled: boolean): number {
  if (!enabled) return 0;
  // Sampled at 2*teeth intervals (u = i/(2*teeth)): exact alternating -amp/+amp gives 15 full teeth.
  const parity = Math.round(clamp(u, 0, 1) * NOZZLE_SERRATION_TEETH * 2) % 2;
  return (parity === 0 ? -1 : 1) * NOZZLE_SERRATION_AMP_M;
}

/** Flat bevelled 2D flap plate (not an arched hood) with aligned inner/outer serrated trailing edge. */
function loftFlatPetal(planform: Planform, tier: QualityTier, isUpper: boolean): THREE.BufferGeometry {
  const nSpan = tier === 'high' ? 16 : tier === 'medium' ? 11 : 7;
  const nX = NOZZLE_SERRATION_TEETH * 2; // 30 intervals -> 15 teeth across exit width
  // Local coordinates relative to nozzle pivot at (xN, nozzleCenterYBodyM, zGimbal).
  const zG = planform.zOfNorm(0.889);
  const sections: { zLocal: number; rx: number; t: number }[] = [];
  for (let s = 0; s < nSpan; s++) {
    const t = s / (nSpan - 1);
    const zRoot = lerp(0.888, 0.942, t) * planform.spanM - planform.cgZ;
    const rx = lerp(0.91, 0.80, Math.pow(t, 0.8));
    sections.push({ zLocal: zRoot - zG, rx, t });
  }
  const rings: Pt3[][] = [];
  for (let s = 0; s < nSpan; s++) {
    const sec = sections[s];
    const isLast = s === nSpan - 1;
    // Embed 2 mm into innerWall wall so there is zero air gap between petal plate and inner duct skin.
    const innerBase = isUpper ? nozzleInnerTopLocalY(sec.t) - 0.002 : nozzleInnerBotLocalY(sec.t) + 0.002;
    const outerY = isUpper ? innerBase + nozzlePlateThickM(sec.t) : innerBase - nozzlePlateThickM(sec.t);
    const ring: Pt3[] = [];
    // Outer face x from -rx to +rx, then inner face from +rx back to -rx (both share exact serration z(x)).
    for (let i = 0; i <= nX; i++) {
      const u = i / nX;
      const x = lerp(-sec.rx, sec.rx, u);
      ring.push([x, outerY, sec.zLocal + serrationZOffset(u, isLast)]);
    }
    for (let i = nX; i >= 0; i--) {
      const u = i / nX;
      const x = lerp(-sec.rx, sec.rx, u);
      ring.push([x, innerBase, sec.zLocal + serrationZOffset(u, isLast)]);
    }
    rings.push(ring);
  }
  const ringLen = (nX + 1) * 2;
  return loftRings(rings, {
    hardColumns: [0, nX, nX + 1, ringLen - 1],
    capStart: true, capEnd: true, uScale: 0.5, vScale: 1,
    colorAt: (r) => (r <= nX ? [0.92, 0.91, 0.9] : [0.5, 0.48, 0.46]),
  });
}

export interface NozzleGeometries {
  /** Fixed aft nacelle shroud collar (skin/titanium fairing) in root-local coordinates. */
  housing: THREE.BufferGeometry;
  /** Full moving assembly merged into one mesh (low LOD, or main cage at high/medium). */
  combinedLocal: THREE.BufferGeometry;
  upperFlapLocal: THREE.BufferGeometry;
  lowerFlapLocal: THREE.BufferGeometry;
  cageLocal: THREE.BufferGeometry;
  plumeLocal: THREE.BufferGeometry;
  exitCenterLocal: THREE.Vector3;
  gimbalZRoot: number;
}

export function nozzleXPositions(planform: Planform): [number, number, number] {
  return [P2_GEOMETRY.nozzleXFractionsOfSpan[0] * planform.spanM, 0, P2_GEOMETRY.nozzleXFractionsOfSpan[2] * planform.spanM];
}

export function buildNozzleGeometries(planform: Planform, nozzleX: number, tier: QualityTier): NozzleGeometries {
  const yAxis = P2_GEOMETRY.nozzleCenterYBodyM; // 0.15 m
  const zG = planform.zOfNorm(0.889);
  // Fixed nacelle housing fairing on aft deck (skin color multiplier on skin material).
  const nH = tier === 'high' ? 22 : tier === 'medium' ? 14 : 8;
  const housingRings: Pt3[][] = [];
  for (let s = 0; s < nH; s++) {
    const t = s / (nH - 1);
    const zRoot = lerp(0.855, 0.895, t) * planform.spanM - planform.cgZ;
    const w = lerp(1.06, 0.97, t);
    housingRings.push(rectRing(24, nozzleX, 0.34 + 0.01 * t, zRoot, w, 0.44 - 0.06 * t));
  }
  const housing = loftRings(housingRings, { capStart: true, capEnd: true, colorAt: () => [1.04, 1.04, 1.04] });

  // Moving assembly pieces already built in nozzle-pivot local coordinates (x centered at 0).
  const upper = loftFlatPetal(planform, tier, true);
  const lower = loftFlatPetal(planform, tier, false);

  // Side walls / inner tunnel & recessed turbine block (part of non-rotating collar on nozzle pivot).
  const nI = tier === 'high' ? 22 : tier === 'medium' ? 14 : 8;
  const innerRings: Pt3[][] = [];
  for (let s = 0; s < nI; s++) {
    const t = s / (nI - 1);
    const zRoot = lerp(0.886, 0.939, t) * planform.spanM - planform.cgZ;
    const topY = nozzleInnerTopLocalY(t), botY = nozzleInnerBotLocalY(t);
    const cyLocal = 0.5 * (topY + botY);
    innerRings.push(rectRing(24, 0, cyLocal, zRoot - zG, lerp(0.83, 0.75, t), 0.5 * (topY - botY)));
  }
  const innerWall = flipWinding(loftRings(innerRings, {
    capStart: false, capEnd: false, colorAt: (_r, sIdx) => {
      // Forward inner-duct R multiplier = 0.28 * 1.25 = 0.35 (darkened heat-treated duct).
      const d = lerp(0.28, 0.11, sIdx / (nI - 1));
      return [d * 1.25, d * 0.95, d * 0.8];
    },
  }));
  const faceRing = rectRing(24, 0, 0.225 - yAxis, planform.zOfNorm(0.925) - zG, 0.74, 0.11);
  const turbineFace = diskFacing(faceRing, [0.22, 0.17, 0.15], true);
  // Side wall closing plates connecting upper/lower petals.
  const sidePlates: THREE.BufferGeometry[] = [];
  const sideSegs = tier === 'high' ? 14 : tier === 'medium' ? 10 : 6;
  for (const sideX of [-1, 1]) {
    for (let k = 0; k < sideSegs; k++) {
      const t0 = k / sideSegs, t1 = (k + 1) / sideSegs;
      const tm = (t0 + t1) * 0.5;
      const zMidLocal = lerp(0.888, 0.941, tm) * planform.spanM - planform.cgZ - zG;
      const rx0 = lerp(0.91, 0.80, Math.pow(tm, 0.8)) - 0.01;
      const yTopOuter = nozzleInnerTopLocalY(tm) - 0.002 + nozzlePlateThickM(tm);
      const yBotOuter = nozzleInnerBotLocalY(tm) + 0.002 - nozzlePlateThickM(tm);
      const h = yTopOuter - yBotOuter;
      const box = boxColored(0.026, h, (planform.zOfNorm(0.941) - planform.zOfNorm(0.888)) / sideSegs * 0.94, [0.7, 0.69, 0.68]);
      box.translate(sideX * rx0, 0.5 * (yTopOuter + yBotOuter), zMidLocal);
      sidePlates.push(box);
    }
  }
  const cageLocal = mergeParts([innerWall, turbineFace, ...sidePlates]);
  const combinedLocal = mergeParts([cageLocal, upper, lower]);

  // Plume geometry (additive shader): origin at nozzle exit center local, extends along +Z length L0=6m.
  const plumeLocal = buildPlumeGeometry(tier);
  const exitCenterLocal = new THREE.Vector3(0, 0.215 - yAxis, planform.zOfNorm(0.94) - zG);

  return { housing, combinedLocal, upperFlapLocal: upper, lowerFlapLocal: lower, cageLocal, plumeLocal, exitCenterLocal, gimbalZRoot: zG };
}

function buildPlumeGeometry(tier: QualityTier): THREE.BufferGeometry {
  const nZ = tier === 'high' ? 24 : tier === 'medium' ? 16 : 9;
  const nR = tier === 'high' ? 24 : tier === 'medium' ? 16 : 10;
  const L = 6;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let s = 0; s < nZ; s++) {
    const v = s / (nZ - 1);
    const rx = lerp(0.78, 0.06, Math.pow(v, 0.8));
    const ry = lerp(0.115, 0.025, v);
    for (let r = 0; r < nR; r++) {
      const th = (r / nR) * Math.PI * 2;
      const ct = Math.cos(th), st = Math.sin(th);
      pos.push(rx * signPow(ct, 0.75), ry * signPow(st, 0.75), v * L);
      uv.push(r / nR, v);
    }
  }
  for (let s = 0; s < nZ - 1; s++) {
    for (let r = 0; r < nR; r++) {
      const rn = (r + 1) % nR;
      const a = s * nR + r, b = s * nR + rn, c = (s + 1) * nR + rn, d = (s + 1) * nR + r;
      idx.push(a, b, c, a, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  void paintGeometry; void clamp;
  g.computeVertexNormals(); g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}
