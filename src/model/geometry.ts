import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ensureIndexed, ensureUv, orientClosedGeometry, paintGeometry } from './mathUtils';

export interface LoftOptions {
  /** Optional color multiplier per ring vertex (iRing, spanIndex, x, y, z). */
  colorAt?: (iRing: number, iStation: number, x: number, y: number, z: number) => [number, number, number];
  /** Close ring with wrap-around last->first quad (default true). */
  closedRing?: boolean;
  capStart?: boolean;
  capEnd?: boolean;
  uScale?: number;
  vScale?: number;
  /** Ring column indices that get duplicated vertices for crisp hard-edge normals. */
  hardColumns?: readonly number[];
}

/**
 * Lofts an array of equal-length closed rings of 3D points along stations.
 * Each ring is ordered consistently around the cross-section perimeter.
 */
export function loftRings(inputRings: readonly (readonly [number, number, number][])[], opts: LoftOptions = {}): THREE.BufferGeometry {
  const nS = inputRings.length;
  const nR = inputRings[0].length;
  const newell = (ring: readonly [number, number, number][]) => {
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      nx += (ring[j][1] - ring[i][1]) * (ring[j][2] + ring[i][2]);
      ny += (ring[j][2] - ring[i][2]) * (ring[j][0] + ring[i][0]);
      nz += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
    }
    return new THREE.Vector3(nx, ny, nz);
  };
  // Orient input ring order so Newell normal aligns with station advance (then analytic winding below is outward).
  let cxA = 0, cyA = 0, czA = 0, cxB = 0, cyB = 0, czB = 0;
  const midA = Math.floor(nS * 0.25), midB = Math.floor(nS * 0.75);
  for (const p of inputRings[midA]) { cxA += p[0]; cyA += p[1]; czA += p[2]; }
  for (const p of inputRings[midB]) { cxB += p[0]; cyB += p[1]; czB += p[2]; }
  const advance = new THREE.Vector3(cxB - cxA, cyB - cyA, czB - czA).normalize();
  const nMid = newell(inputRings[Math.floor(nS / 2)]);
  const flipRing = advance.lengthSq() > 0.5 ? nMid.dot(advance) < 0 : false;
  const rings = inputRings.map((r) => (flipRing ? [...r].reverse() : [...r]));
  const closedRing = opts.closedRing !== false;
  const hard = new Set(opts.hardColumns ?? []);
  const startSlot = new Int32Array(nR);
  const endSlot = new Int32Array(nR);
  const physSources: number[] = [];
  for (let r = 0; r < nR; r++) {
    startSlot[r] = physSources.length;
    physSources.push(r);
    if (closedRing && hard.has(r) && r !== 0) {
      endSlot[r] = physSources.length;
      physSources.push(r);
    } else {
      endSlot[r] = startSlot[r];
    }
  }
  if (closedRing) endSlot[0] = physSources.length > 0 ? (() => { const slot = physSources.length; physSources.push(0); return slot; })() : 0;
  const nP = physSources.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const uScale = opts.uScale ?? 1, vScale = opts.vScale ?? 1;
  for (let s = 0; s < nS; s++) {
    for (let pIdx = 0; pIdx < nP; pIdx++) {
      const r = physSources[pIdx];
      const p = rings[s][r];
      positions.push(p[0], p[1], p[2]);
      uvs.push((pIdx / Math.max(1, nP - 1)) * uScale, (s / Math.max(1, nS - 1)) * vScale);
      const c = opts.colorAt ? opts.colorAt(r, s, p[0], p[1], p[2]) : [1, 1, 1] as [number, number, number];
      colors.push(c[0], c[1], c[2]);
    }
  }
  for (let s = 0; s < nS - 1; s++) {
    const rowCount = closedRing ? nR : nR - 1;
    for (let r = 0; r < rowCount; r++) {
      const rNext = closedRing ? (r + 1) % nR : r + 1;
      const a = s * nP + startSlot[r], b = s * nP + endSlot[rNext], c = (s + 1) * nP + endSlot[rNext], d = (s + 1) * nP + startSlot[r];
      indices.push(a, b, c, a, c, d);
    }
  }
  const addCap = (s: number) => {
    const ring = rings[s];
    let cx = 0, cy = 0, cz = 0;
    for (const p of ring) { cx += p[0]; cy += p[1]; cz += p[2]; }
    cx /= ring.length; cy /= ring.length; cz /= ring.length;
    const centerIdx = positions.length / 3;
    positions.push(cx, cy, cz);
    uvs.push(0.5 * uScale, (s / Math.max(1, nS - 1)) * vScale);
    const cc = opts.colorAt ? opts.colorAt(0, s, cx, cy, cz) : [1, 1, 1] as [number, number, number];
    colors.push(cc[0], cc[1], cc[2]);
    for (let r = 0; r < nR; r++) {
      const rNext = closedRing ? (r + 1) % nR : r + 1;
      if (!closedRing && r === nR - 1) continue;
      if (s === 0) indices.push(centerIdx, s * nP + endSlot[rNext], s * nP + startSlot[r]);
      else indices.push(centerIdx, s * nP + startSlot[r], s * nP + endSlot[rNext]);
    }
  };
  if (opts.capStart !== false) addCap(0);
  if (opts.capEnd !== false) addCap(nS - 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** Merge indexed-compatible geometries into one vertex-colored BufferGeometry. */
export function mergeParts(parts: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepared = parts.map((src) => {
    const g = ensureIndexed(src);
    ensureUv(g);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.getAttribute('color')) paintGeometry(g, 1, 1, 1);
    // Drop non-standard attributes (like tangents) that break merging.
    for (const key of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'uv', 'color'].includes(key)) g.deleteAttribute(key);
    }
    return g;
  });
  const merged = mergeGeometries(prepared, false);
  if (!merged) throw new Error('Geometry merge failed (incompatible attribute layout)');
  merged.clearGroups();
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Build a thin extruded polygon prism whose plan coordinates are (x, z) and vertical bounds
 * are yBottom(x,z) and yTop(x,z). Uses Three's ear-clipping triangulator (pure math, no DOM).
 */
export function buildPrismXZ(
  pts: readonly [number, number][],
  yBottom: (x: number, z: number) => number,
  yTop: (x: number, z: number) => number,
  colorTop: [number, number, number] = [1, 1, 1],
  colorSide: [number, number, number] = [0.45, 0.45, 0.45],
): THREE.BufferGeometry {
  const contour = pts.map(([x, z]) => new THREE.Vector2(x, z));
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const pushV = (x: number, y: number, z: number, c: [number, number, number]) => {
    positions.push(x, y, z);
    uvs.push(x * 0.25, z * 0.25);
    colors.push(c[0], c[1], c[2]);
  };
  for (const [a, b, c] of tris) {
    const pA = pts[a], pB = pts[b], pC = pts[c];
    // CCW in (x,z) -> top cap needs +Y normal: reverse triangle order in 3D.
    pushV(pA[0], yTop(pA[0], pA[1]), pA[1], colorTop);
    pushV(pC[0], yTop(pC[0], pC[1]), pC[1], colorTop);
    pushV(pB[0], yTop(pB[0], pB[1]), pB[1], colorTop);
    pushV(pA[0], yBottom(pA[0], pA[1]), pA[1], colorSide);
    pushV(pB[0], yBottom(pB[0], pB[1]), pB[1], colorSide);
    pushV(pC[0], yBottom(pC[0], pC[1]), pC[1], colorSide);
  }
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[(i + 1) % n];
    pushV(x0, yBottom(x0, z0), z0, colorSide);
    pushV(x1, yTop(x1, z1), z1, colorSide);
    pushV(x1, yBottom(x1, z1), z1, colorSide);
    pushV(x0, yBottom(x0, z0), z0, colorSide);
    pushV(x0, yTop(x0, z0), z0, colorSide);
    pushV(x1, yTop(x1, z1), z1, colorSide);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  ensureIndexed(g);
  g.computeVertexNormals();
  return g;
}

/** Serrated rectangle (or chevron bay outline) polygon in XZ with sawtooth teeth along perimeter. */
export function serratedRectPoints(
  x0: number, x1: number, z0: number, z1: number,
  teethPerEdge: number, toothDepthM: number,
): [number, number][] {
  const pts: [number, number][] = [];
  const pushEdge = (ax: number, az: number, bx: number, bz: number, count: number) => {
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len, nz = dx / len;
    for (let i = 0; i < count; i++) {
      const t0 = i / count, t1 = (i + 1) / count, tm = (i + 0.5) / count;
      pts.push([ax + dx * t0, az + dz * t0]);
      pts.push([ax + dx * tm + nx * toothDepthM, az + dz * tm + nz * toothDepthM]);
      void t1;
    }
  };
  pushEdge(x0, z0, x1, z0, teethPerEdge);
  pushEdge(x1, z0, x1, z1, teethPerEdge);
  pushEdge(x1, z1, x0, z1, teethPerEdge);
  pushEdge(x0, z1, x0, z0, teethPerEdge);
  return pts;
}

/** Cylinder oriented along X (axle) or arbitrary start/end points. */
export function cylinderBetween(
  ax: number, ay: number, az: number, bx: number, by: number, bz: number,
  r0: number, r1: number, radialSegments: number, color: [number, number, number],
): THREE.BufferGeometry {
  const dir = new THREE.Vector3(bx - ax, by - ay, bz - az);
  const len = Math.max(1e-5, dir.length());
  const g = new THREE.CylinderGeometry(r1, r0, len, radialSegments, 1, false);
  paintGeometry(g, color[0], color[1], color[2]);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  g.applyQuaternion(q);
  g.translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
  return ensureIndexed(g);
}

/** Rounded tire geometry with cross-section profile revolved around X axis. */
export function buildTireGeometry(radius: number, width: number, radialSegments: number, profileSegments: number): THREE.BufferGeometry {
  // Lathe profile (r, axial) revolved about Y then rotated so axis is X.
  const halfW = width / 2;
  const shoulder = Math.min(width * 0.24, radius * 0.16);
  const rimR = radius * 0.56;
  const pts: THREE.Vector2[] = [];
  const add = (r: number, y: number) => pts.push(new THREE.Vector2(r, y));
  // Cross-section loop from inner rim bead -> outer sidewall -> tread -> inner sidewall -> bead.
  add(rimR, -halfW * 0.78);
  add(radius - shoulder, -halfW);
  add(radius - shoulder * 0.25, -halfW * 0.96);
  add(radius, -halfW * 0.68);
  add(radius, halfW * 0.68);
  add(radius - shoulder * 0.25, halfW * 0.96);
  add(radius - shoulder, halfW);
  add(rimR, halfW * 0.78);
  // Resample profile smoothly to profileSegments points.
  const curve = new THREE.SplineCurve(pts);
  const sampled = curve.getPoints(profileSegments);
  const g = new THREE.LatheGeometry(sampled, radialSegments);
  g.rotateZ(Math.PI / 2);
  ensureIndexed(g);
  g.computeVertexNormals();
  return g;
}

/** Simple box helper with color attribute, centered and rotated if requested. */
export function boxColored(w: number, h: number, d: number, color: [number, number, number], rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  paintGeometry(g, color[0], color[1], color[2]);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  return ensureIndexed(g);
}
