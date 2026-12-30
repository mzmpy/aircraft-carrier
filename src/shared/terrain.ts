import {
  DRY_LAKE_BLEND_OUTER_M,
  DRY_LAKE_ELEVATION_M,
  DRY_LAKE_FLAT_RADIUS_M,
} from './contracts';
import { clamp } from './math';
import { hashInt2 } from './prng';

function quintic(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function smoothstep(a: number, b: number, x: number): number {
  const u = clamp((x - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
}

function vnoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const u = quintic(x - ix);
  const v = quintic(z - iz);
  const a = hashInt2(ix, iz, seed);
  const b = hashInt2(ix + 1, iz, seed);
  const c = hashInt2(ix, iz + 1, seed);
  const d = hashInt2(ix + 1, iz + 1, seed);
  const lo = a + (b - a) * u;
  const hi = c + (d - c) * u;
  return lo + (hi - lo) * v;
}

function fbm4(x: number, z: number, seed: number): number {
  let f = 1;
  let amp = 0.5;
  let sum = 0;
  for (let i = 0; i < 4; i += 1) {
    sum += amp * vnoise(x * f, z * f, seed + i * 1013);
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / 0.9375;
}

/**
 * The single shared procedural terrain height field (metres MSL).
 * Exact contract formula: flat 40 m dry lake within r <= 9000 m, mountains beyond,
 * and an eastern sea basin. This is a synthetic range, not real geography.
 */
export function sampleTerrainHeightM(worldXM: number, worldZM: number, seed: number): number {
  const r = Math.hypot(worldXM, worldZM);
  const dryW = 1 - smoothstep(DRY_LAKE_FLAT_RADIUS_M, DRY_LAKE_BLEND_OUTER_M, r);
  const n1 = fbm4(worldXM / 6500, worldZM / 6500, seed);
  const n2 = fbm4(worldXM / 17000 + 31.7, worldZM / 17000 - 17.3, seed + 77);
  const mountainMask = smoothstep(0.5, 0.76, n2);
  const ridge = 1 - Math.abs(2 * vnoise(worldXM / 5200, worldZM / 5200, seed + 303) - 1);
  const landH = 180 + (n1 - 0.5) * 520 + mountainMask * (ridge * ridge * 3100 + 260);
  const coastLine = 22000 + (n1 - 0.5) * 9000;
  const coastT = smoothstep(coastLine - 4500, coastLine + 6500, worldXM);
  const outerH = landH * (1 - coastT) + -145 * coastT;
  return DRY_LAKE_ELEVATION_M * dryW + outerH * (1 - dryW);
}
