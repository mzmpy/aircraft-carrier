import * as THREE from 'three';
import { mulberry32 } from '../shared/prng';

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const degToRad = (deg: number): number => (deg * Math.PI) / 180;
export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-9, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Non-uniform Catmull-Rom Hermite interpolation across strictly increasing knots. */
export function interp1D(knots: readonly number[], values: readonly number[], x: number): number {
  const n = knots.length;
  if (n === 0) return 0;
  if (n === 1 || x <= knots[0]) return values[0];
  if (x >= knots[n - 1]) return values[n - 1];
  let i = 0;
  while (i < n - 2 && x > knots[i + 1]) i++;
  const x0 = knots[i], x1 = knots[i + 1];
  const h = x1 - x0;
  const t = (x - x0) / h;
  const slopeAt = (k: number): number => {
    if (k === 0) return (values[1] - values[0]) / (knots[1] - knots[0]);
    if (k === n - 1) return (values[n - 1] - values[n - 2]) / (knots[n - 1] - knots[n - 2]);
    return (values[k + 1] - values[k - 1]) / (knots[k + 1] - knots[k - 1]);
  };
  const m0 = slopeAt(i) * h, m1 = slopeAt(i + 1) * h;
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * values[i] + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * values[i + 1] + (t3 - t2) * m1;
}

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (v === null || typeof v !== 'object') return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

export function deepMerge<T>(base: T, patch: unknown): T {
  if (!isPlainObject(patch)) return structuredClone(base);
  const out: Record<string, unknown> = { ...(base as unknown as Record<string, unknown>) };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const prev = out[key];
    if (isPlainObject(prev) && isPlainObject(value)) out[key] = deepMerge(prev, value);
    else out[key] = structuredClone(value);
  }
  return out as T;
}

export function hexToRgb01(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function mulColor(a: [number, number, number], s: number): [number, number, number] {
  return [a[0] * s, a[1] * s, a[2] * s];
}

/** Deterministic integer hash in [0,1). */
export function hash2i(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function smoothNoise2(x: number, y: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2i(ix, iy, seed), b = hash2i(ix + 1, iy, seed);
  const c = hash2i(ix, iy + 1, seed), d = hash2i(ix + 1, iy + 1, seed);
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
}

export function rngFromSeed(seed: number): () => number {
  return mulberry32(seed | 0);
}

/** Ensure indexed BufferGeometry has a sequential index (for merge compatibility). */
export function ensureIndexed(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!g.index) {
    const count = g.getAttribute('position').count;
    const idx = new Uint32Array(count);
    for (let i = 0; i < count; i++) idx[i] = i;
    g.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  return g;
}

/** Set uniform vertex color attribute (linear-space RGB multipliers). */
export function paintGeometry(g: THREE.BufferGeometry, r: number, gCol: number, b: number): THREE.BufferGeometry {
  const count = g.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = r;
    colors[i * 3 + 1] = gCol;
    colors[i * 3 + 2] = b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

export function tintGeometryByPosition(
  g: THREE.BufferGeometry,
  fn: (x: number, y: number, z: number, i: number) => [number, number, number],
): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const existing = g.getAttribute('color');
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const c = fn(pos.getX(i), pos.getY(i), pos.getZ(i), i);
    const er = existing ? existing.getX(i) : 1;
    const eg = existing ? existing.getY(i) : 1;
    const eb = existing ? existing.getZ(i) : 1;
    colors[i * 3] = c[0] * er;
    colors[i * 3 + 1] = c[1] * eg;
    colors[i * 3 + 2] = c[2] * eb;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/** Add UVs if missing (planar XZ fallback scaled to meters*0.25). */
export function ensureUv(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!g.getAttribute('uv')) {
    const pos = g.getAttribute('position');
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = pos.getX(i) * 0.25;
      uv[i * 2 + 1] = pos.getZ(i) * 0.25;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  return g;
}

/** Flip triangle winding and recompute normals if closed mesh signed volume is negative. */
export function orientClosedGeometry(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const idx = g.index;
  if (!idx) { g.computeVertexNormals(); return g; }
  const arr = idx.array as Uint32Array | Uint16Array;
  const ax = (i: number) => pos.getX(i), ay = (i: number) => pos.getY(i), az = (i: number) => pos.getZ(i);
  let vol = 0;
  for (let t = 0; t < arr.length; t += 3) {
    const a = arr[t], b = arr[t + 1], c = arr[t + 2];
    const cx = ay(b) * az(c) - az(b) * ay(c);
    const cy = az(b) * ax(c) - ax(b) * az(c);
    const cz = ax(b) * ay(c) - ay(b) * ax(c);
    vol += ax(a) * cx + ay(a) * cy + az(a) * cz;
  }
  if (vol < 0) {
    for (let t = 0; t < arr.length; t += 3) {
      const tmp = arr[t + 1]; arr[t + 1] = arr[t + 2]; arr[t + 2] = tmp;
    }
    idx.needsUpdate = true;
  }
  g.computeVertexNormals();
  return g;
}

export function assertFiniteGeometry(g: THREE.BufferGeometry): void {
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.array.length; i++) {
    if (!Number.isFinite(pos.array[i])) throw new Error('Non-finite vertex position generated');
  }
  g.computeBoundingBox();
  g.computeBoundingSphere();
}