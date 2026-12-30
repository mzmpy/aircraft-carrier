import * as THREE from 'three';
import { WING_BODY_SPLIT_U } from './planform';
import type { Planform } from './planform';
import { loftRings, mergeParts, buildPrismXZ } from './geometry';
import { clamp, ensureIndexed, hash2i, lerp, orientClosedGeometry, smoothstep } from './mathUtils';
import type { QualityTier } from '../shared/contracts';

export interface BodyZoneGeometries {
  center: THREE.BufferGeometry;
  left: THREE.BufferGeometry;
  right: THREE.BufferGeometry;
}

function chordStations(nPerHalf: number): number[] {
  const vals: number[] = [];
  for (let i = 0; i <= nPerHalf; i++) {
    const t = i / nPerHalf;
    vals.push(0.5 * (1 - Math.cos(Math.PI * t)));
  }
  // Insert exact chine shoulder knot at s=0.2 for crisp chine column.
  const withoutNear = vals.filter((v) => Math.abs(v - 0.2) > 0.014);
  withoutNear.push(0.2);
  withoutNear.sort((a, b) => a - b);
  return withoutNear;
}

function spanStations(tier: QualityTier): number[] {
  const pos: number[] = [];
  const base = tier === 'high'
    ? Array.from({ length: 76 }, (_, i) => (i === 75 ? 1 : Math.round(Math.pow((i + 1) / 76, 1.08) * 1000) / 1000))
    : tier === 'medium'
      ? [0, 0.035, 0.075, 0.12, 0.17, 0.22, 0.27, 0.305, 0.34, 0.39, 0.45, 0.51, 0.58, 0.65, 0.72, 0.79, 0.845, 0.89, 0.925, 0.955, 0.98, 1]
      : [0, 0.07, 0.15, 0.23, 0.305, 0.39, 0.5, 0.62, 0.74, 0.85, 0.92, 0.965, 1];
  for (let i = 1; i < base.length; i++) pos.push(-base[i]);
  pos.reverse();
  for (let i = 0; i < base.length; i++) pos.push(base[i]);
  return pos;
}

/**
 * Builds the entire blended wing-body (chines + LERX + outer wings + aft deck) as one loft
 * then splits its triangle index list into 3 zone geometries sharing smooth vertex attributes.
 */
export function buildBodyZones(planform: Planform, tier: QualityTier, seed: number): BodyZoneGeometries {
  const us = spanStations(tier);
  const sVals = chordStations(tier === 'high' ? 46 : tier === 'medium' ? 26 : 10);
  const nU = sVals.length - 1; // index of s=1
  // Ring: upper indices 0..nU (s 0->1), lower indices nU+1..2nU+1 (s 1->0).
  const ringLen = 2 * (nU + 1);
  const chineIdxUpper = sVals.indexOf(0.2);
  const chineIdxLower = ringLen - 1 - chineIdxUpper;
  const hardCols = [0, chineIdxUpper, nU, nU + 1, chineIdxLower, ringLen - 1];

  const rings: [number, number, number][][] = [];
  for (const u of us) {
    const uAbs = Math.abs(u);
    const x = u * planform.halfSpanM;
    const z0 = planform.zOfNorm(planform.zLeNorm(uAbs));
    const z1 = planform.zOfNorm(planform.zFixedRearNorm(uAbs));
    const ring: [number, number, number][] = [];
    for (const s of sVals) ring.push([x, planform.upperY(uAbs, s), lerp(z0, z1, s)]);
    for (let i = nU; i >= 0; i--) {
      const s = sVals[i];
      ring.push([x, planform.lowerY(uAbs, s), lerp(z0, z1, s)]);
    }
    rings.push(ring);
  }

  const full = loftRings(rings, {
    hardColumns: hardCols,
    capStart: true, capEnd: true,
    uScale: 2, vScale: 4,
    colorAt: () => [1, 1, 1],
  });

  // Apply richer position-based vertex tint after loft (has x & z to derive local chord fraction).
  const pos = full.getAttribute('position');
  const colors = full.getAttribute('color') as THREE.BufferAttribute;
  const cArr = colors.array as Float32Array;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const u = Math.abs(x) / planform.halfSpanM;
    const zn = planform.normOfZ(z);
    const zl = planform.zLeNorm(u), zr = planform.zFixedRearNorm(u);
    const s = clamp((zn - zl) / Math.max(1e-4, zr - zl), 0, 1);
    // Lighter leading-edge zones on outer wing & LERX (12-18% brighter in linear multiplier).
    const leLight = 0.155 * (1 - smoothstep(0.015, 0.115, s)) * smoothstep(0.14, 0.3, u);
    // Slight darker RAM serrated trailing band right at fixed rear edge (hinge shadow).
    const rearDark = 0.62 * smoothstep(0.955, 0.995, s);
    // Very low-contrast angular tonal variation (RAM sheen, P2 neutral grey).
    const cell = hash2i(Math.floor(u * 18), Math.floor(s * 11) + (y < planform.surfaceHingeMidY(u) ? 31 : 0), seed);
    const tone = (cell - 0.5) * 0.055;
    const m = clamp(1 + leLight - rearDark + tone, 0.2, 1.25);
    cArr[i * 3] = m; cArr[i * 3 + 1] = m; cArr[i * 3 + 2] = m;
  }
  colors.needsUpdate = true;

  // Build geometric seam ribbons merged into zone geometries below (before splitting index).
  const seamGeoms: THREE.BufferGeometry[] = [];
  if (tier !== 'low') {
    const hatchCount = tier === 'high' ? 12 : 7;
    for (let h = 0; h < hatchCount; h++) {
      const side = h % 2 === 0 ? 1 : -1;
      const uH = 0.22 + ((h * 0.137) % 0.56);
      const xC = side * uH * planform.halfSpanM;
      const zL = planform.zOfNorm(planform.zLeNorm(uH));
      const zR = planform.zOfNorm(planform.zFixedRearNorm(uH));
      const zC = lerp(zL, zR, 0.32 + ((h * 0.21) % 0.35));
      const hw = tier === 'high' ? 0.32 + (h % 3) * 0.14 : 0.4;
      const hl = 0.45 + (h % 4) * 0.16;
      const rect: [number, number][] = [[xC - hw, zC - hl], [xC + hw, zC - hl], [xC + hw, zC + hl], [xC - hw, zC + hl]];
      // Clip hatch inside local planform chord.
      const clipped = rect.every(([px, pz]) => pz > planform.zOfNorm(planform.zLeNorm(Math.abs(px) / planform.halfSpanM)) + 0.35 && pz < planform.zOfNorm(planform.zFixedRearNorm(Math.abs(px) / planform.halfSpanM)) - 0.35);
      if (!clipped) continue;
      const isTop = h % 3 !== 0;
      const yFn = isTop ? planform.upperSurfaceYAtZ : planform.lowerSurfaceYAtZ;
      const rib = buildOutlineRibbon(rect, (x, z) => yFn(x, z) + (isTop ? 0.004 : -0.004), 0.013, [0.68, 0.68, 0.68]);
      seamGeoms.push(rib);
    }
  }
  const mergedAll = seamGeoms.length ? mergeParts([full, ...seamGeoms]) : full;

  // Split triangles by centroid u into center / left / right index arrays (sharing attributes).
  const p = mergedAll.getAttribute('position');
  const idx = mergedAll.index!;
  const ia = idx.array;
  const idxC: number[] = [], idxL: number[] = [], idxR: number[] = [];
  const uSplit = WING_BODY_SPLIT_U;
  for (let t = 0; t < ia.length; t += 3) {
    const a = ia[t], b = ia[t + 1], c = ia[t + 2];
    const mx = (p.getX(a) + p.getX(b) + p.getX(c)) / 3;
    const u = mx / planform.halfSpanM;
    if (u < -uSplit) idxL.push(a, b, c);
    else if (u > uSplit) idxR.push(a, b, c);
    else idxC.push(a, b, c);
  }
  const makeSub = (list: number[]): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', mergedAll.getAttribute('position'));
    g.setAttribute('normal', mergedAll.getAttribute('normal'));
    g.setAttribute('uv', mergedAll.getAttribute('uv'));
    g.setAttribute('color', mergedAll.getAttribute('color'));
    g.setIndex(list);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  };
  // Dispose of unused wrapper (geometry was never uploaded; free its own index only).
  return { center: makeSub(idxC), left: makeSub(idxL), right: makeSub(idxR) };
}

/** Thin closed-loop ribbon on a 3D surface (for low-contrast panel / bay outlines). */
export function buildOutlineRibbon(
  ptsXZ: readonly [number, number][],
  yFn: (x: number, z: number) => number,
  widthM: number,
  colorMul: [number, number, number],
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const n = ptsXZ.length;
  for (let i = 0; i < n; i++) {
    const prev = ptsXZ[(i - 1 + n) % n], cur = ptsXZ[i], next = ptsXZ[(i + 1) % n];
    let tx = next[0] - prev[0], tz = next[1] - prev[1];
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl; tz /= tl;
    const nx = -tz, nz = tx;
    const hw = widthM * 0.5;
    const ax = cur[0] + nx * hw, az = cur[1] + nz * hw;
    const bx = cur[0] - nx * hw, bz = cur[1] - nz * hw;
    positions.push(ax, yFn(ax, az), az, bx, yFn(bx, bz), bz);
    uvs.push(i / n, 0, i / n, 1);
    colors.push(...colorMul, ...colorMul);
  }
  for (let i = 0; i < n; i++) {
    const inext = (i + 1) % n;
    const a = i * 2, b = i * 2 + 1, c = inext * 2 + 1, d = inext * 2;
    indices.push(a, b, c, a, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  ensureIndexed(g);
  orientClosedGeometry(g);
  return g;
}

/** Invert zLeNorm(u) -> u for given zNorm by bisection. */
export function leadingUForZNorm(planform: Planform, zNorm: number): number {
  let lo = 0, hi = 1;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) * 0.5;
    if (planform.zLeNorm(mid) < zNorm) lo = mid; else hi = mid;
  }
  return (lo + hi) * 0.5;
}

/** Conformal dielectric radome skin patch over forward nose with crisp RAM seam step. */
export function buildRadomePatch(planform: Planform, tier: QualityTier): THREE.BufferGeometry {
  const nZ = tier === 'high' ? 30 : tier === 'medium' ? 20 : 12;
  const nX = tier === 'high' ? 24 : tier === 'medium' ? 16 : 10;
  const rings: [number, number, number][][] = [];
  for (let i = 0; i < nZ; i++) {
    const t = i / (nZ - 1);
    const zn = lerp(0.013, 0.098, t);
    const z = planform.zOfNorm(zn);
    const uEdge = leadingUForZNorm(planform, zn);
    const halfW = Math.max(0.05, uEdge * planform.halfSpanM * 0.93);
    const ring: [number, number, number][] = [];
    // Closed thin cross-section around forebody upper dome cross arc.
    const mTop = nX + 1;
    for (let j = 0; j < mTop; j++) {
      const f = lerp(-1, 1, j / nX);
      const x = f * halfW;
      ring.push([x, planform.upperSurfaceYAtZ(x, z) + 0.007, z]);
    }
    for (let j = nX; j >= 0; j--) {
      const f = lerp(-1, 1, j / nX);
      const x = f * halfW;
      const topY = planform.upperSurfaceYAtZ(x, z);
      ring.push([x, topY - 0.004, z]);
    }
    rings.push(ring);
  }
  return loftRings(rings, { hardColumns: [0, nX, nX + 1, 2 * (nX + 1) - 1], colorAt: () => [0.98, 0.98, 0.98] });
}

/** Conformal serrated belly bay door plates (center bay or side bays) + seam edge ribbon. */
export function buildBayDoorPlate(
  planform: Planform, tier: QualityTier,
  x0: number, x1: number, zn0: number, zn1: number, splitCenter = false,
): THREE.BufferGeometry {
  const teeth = tier === 'high' ? 18 : tier === 'medium' ? 12 : 7;
  const parts: THREE.BufferGeometry[] = [];
  const panels = splitCenter ? [[x0, -0.022], [0.022, x1]] as const : [[x0, x1]] as const;
  for (const [pa, pb] of panels) {
    const dx = pb - pa, dzNorm = zn1 - zn0;
    const pts: [number, number][] = [];
    // Serrated outline in CCW (x,z) order.
    const addEdge = (ax: number, az: number, bx: number, bz: number, count: number) => {
      const ex = bx - ax, ez = bz - az;
      const len = Math.hypot(ex, ez) || 1;
      const nx = ez / len, nz = -ex / len; // outward for CCW in x,z? orientation normalized below
      for (let k = 0; k < count; k++) {
        const t0 = k / count, tm = (k + 0.5) / count;
        pts.push([ax + ex * t0, az + ez * t0]);
        pts.push([ax + ex * tm + nx * 0.055, az + ez * tm + nz * 0.055]);
      }
    };
    const z0 = planform.zOfNorm(zn0), z1 = planform.zOfNorm(zn1);
    // Standard CCW square in x,z has positive signed area: (x0,z0)->(x1,z0)->(x1,z1)->(x0,z1) has positive area when x1>x0,z1>z0? cross = dx*dz > 0 yes.
    void dx; void dzNorm;
    addEdge(pa, z0, pb, z0, teeth);
    addEdge(pb, z0, pb, z1, teeth);
    addEdge(pb, z1, pa, z1, teeth);
    addEdge(pa, z1, pa, z0, teeth);
    const yB = (x: number, z: number) => planform.lowerSurfaceYAtZ(x, z) - 0.002;
    const yT = (x: number, z: number) => planform.lowerSurfaceYAtZ(x, z) - 0.011;
    // Note: lower surface is viewed from below; slightly lower y is outward below belly.
    const g = buildPrismXZ(pts, yB, yT, [0.96, 0.96, 0.96], [0.42, 0.42, 0.42]);
    parts.push(g);
  }
  return mergeParts(parts);
}

/** Serrated gear bay door slab with optional center strut clearance slot. */
export function buildGearDoorSlab(
  widthM: number, lengthM: number, strutSlotHalfWidthM: number, teeth: number, notchDepthM = 0.32,
): THREE.BufferGeometry {
  // Local XZ polygon: hinge along x=-width/2 (left door extends +X); strut slot opens on x=+width/2 (inboard) or ends.
  // Simpler: door covers bay with a U-notch along centerline x=0 for strut at local x = strutLocalX.
  const hw = widthM / 2, hl = lengthM / 2;
  const pts: [number, number][] = [];
  const teethPer = teeth;
  const serratedEdge = (ax: number, az: number, bx: number, bz: number) => {
    const ex = bx - ax, ez = bz - az, len = Math.hypot(ex, ez) || 1;
    const nx = ez / len, nz = -ex / len;
    for (let k = 0; k < teethPer; k++) {
      const t0 = k / teethPer, tm = (k + 0.5) / teethPer;
      pts.push([ax + ex * t0, az + ez * t0]);
      pts.push([ax + ex * tm + nx * 0.045, az + ez * tm + nz * 0.045]);
    }
  };
  serratedEdge(-hw, -hl, hw, -hl);
  if (strutSlotHalfWidthM > 0) {
    // Inboard edge x=hw built monotonically in z with a strut clearance slot around z=0.
    const zs = Math.min(strutSlotHalfWidthM, hl * 0.45);
    const seg = (az: number, bz: number) => {
      const count = Math.max(2, Math.round((teethPer * (bz - az)) / (2 * hl)));
      for (let k = 0; k < count; k++) {
        const t0 = k / count, tm = (k + 0.5) / count;
        pts.push([hw, az + (bz - az) * t0]);
        pts.push([hw - 0.045, az + (bz - az) * tm]);
      }
    };
    seg(-hl, -zs);
    pts.push([hw, -zs], [hw - notchDepthM, -zs], [hw - notchDepthM, zs], [hw, zs]);
    seg(zs, hl);
  } else {
    serratedEdge(hw, -hl, hw, hl);
  }
  serratedEdge(hw, hl, -hw, hl);
  serratedEdge(-hw, hl, -hw, -hl);
  const g = buildPrismXZ(pts, (x) => -0.016 - 0.02 * (x + hw) / widthM, () => 0.008, [1, 1, 1], [0.5, 0.5, 0.5]);
  return g;
}
