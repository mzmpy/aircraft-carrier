import type { GeometryConfig, SurfaceId } from '../shared/contracts';
import { P2_GEOMETRY } from '../shared/contracts';
import { clamp, interp1D, lerp } from './mathUtils';

export interface SurfaceLayoutEntry {
  id: SurfaceId;
  u0: number; // half-span fraction lower bound (signed x/(span/2))
  u1: number; // half-span fraction upper bound
  centerU: number;
  depthNorm: number; // chord depth as fraction of span (zNorm units)
  kind: 'elv' | 'sbr' | 'ctr';
  leaf?: 'up' | 'lo';
  partId: 'elevon-left' | 'elevon-right' | 'split-ruddervon-left' | 'split-ruddervon-right';
}

// Leading edge (zNorm from nose) vs half-span fraction u = |x| / (wingspan/2).
// Control points are blockout choices from dossier section 4.2 (tip LE zNorm=0.70).
const LE_U: readonly number[] = [0, 0.06, 0.14, 0.2, 0.3, 0.45, 0.65, 0.85, 1.0];
const LE_ZN: readonly number[] = [0.006, 0.032, 0.082, 0.145, 0.235, 0.355, 0.49, 0.61, 0.70];

// Trailing edge forward sweep from root 0.954 to tip 0.86 (dossier 4.2: ~10.6 deg forward sweep).
const TE_U: readonly number[] = [0, 0.12, 0.26, 0.38, 0.56, 0.76, 0.88, 1.0];
const TE_ZN: readonly number[] = [0.954, 0.952, 0.944, 0.924, 0.902, 0.884, 0.872, 0.86];

const S_KNOTS: readonly number[] = [0, 0.16, 0.34, 0.56, 0.8, 1];
const PROF_U: readonly number[] = [0, 0.1, 0.18, 0.26, 0.36, 0.5, 0.68, 0.85, 1.0];
// y values in meters relative to CG plane (+Y dorsal). Blockout mold lines, not measurements.
const Y_LE: readonly number[] = [-0.12, -0.02, 0.04, 0.02, 0.03, 0.02, 0.01, 0.0, -0.005];
const LE_HALF_T: readonly number[] = [0.012, 0.014, 0.016, 0.016, 0.014, 0.012, 0.01, 0.008, 0.006];
const YU: readonly (readonly number[])[] = [
  [-0.108, 0.34, 0.76, 0.86, 0.52, 0.14],
  [-0.006, 0.56, 0.88, 0.9, 0.58, 0.12],
  [0.056, 0.62, 0.92, 0.86, 0.52, 0.11],
  [0.036, 0.56, 0.76, 0.64, 0.34, 0.11],
  [0.044, 0.48, 0.56, 0.44, 0.2, 0.09],
  [0.032, 0.3, 0.3, 0.23, 0.11, 0.06],
  [0.02, 0.23, 0.22, 0.15, 0.07, 0.038],
  [0.008, 0.125, 0.11, 0.075, 0.042, 0.022],
  [0.001, 0.085, 0.08, 0.06, 0.03, 0.012],
];
const YL: readonly (readonly number[])[] = [
  [-0.132, -0.62, -1.08, -1.02, -0.56, -0.06],
  [-0.034, -0.56, -0.98, -0.92, -0.52, -0.08],
  [0.024, -0.48, -0.88, -0.82, -0.46, -0.07],
  [0.004, -0.44, -0.78, -0.66, -0.36, -0.08],
  [0.016, -0.28, -0.42, -0.38, -0.17, -0.05],
  [0.008, -0.22, -0.26, -0.19, -0.09, -0.04],
  [0.0, -0.17, -0.19, -0.13, -0.06, -0.028],
  [-0.008, -0.09, -0.1, -0.065, -0.034, -0.016],
  [-0.011, -0.065, -0.07, -0.05, -0.024, -0.009],
];

export const WING_BODY_SPLIT_U = 0.305;
export const SURFACE_GAP_M_DESIGN = 0.059; // inner lateral gap at root scale (~0.006 u)
export const HINGE_GAP_NORM = 0.0011; // ~0.022 m hinge slot along body trailing edge

function makeLayouts(): Record<SurfaceId, SurfaceLayoutEntry> {
  const entries: SurfaceLayoutEntry[] = [];
  const add = (e: SurfaceLayoutEntry) => entries.push(e);
  // 5 central trailing-edge segments: ctr-1 leftmost .. ctr-5 rightmost.
  const ctrCenters = [-0.16, -0.08, 0, 0.08, 0.16];
  ctrCenters.forEach((c, i) => {
    const half = 0.037;
    add({ id: `ctr-${i + 1}` as SurfaceId, u0: c - half, u1: c + half, centerU: c, depthNorm: 0.044, kind: 'ctr', partId: i < 3 ? 'elevon-left' : 'elevon-right' });
  });
  const elvU: readonly [number, number][] = [[0.205, 0.356], [0.362, 0.513], [0.519, 0.67], [0.676, 0.827]];
  elvU.forEach(([a, b], i) => {
    add({ id: `elv-l-${i + 1}` as SurfaceId, u0: -b, u1: -a, centerU: -(a + b) / 2, depthNorm: 0.046, kind: 'elv', partId: 'elevon-left' });
    add({ id: `elv-r-${i + 1}` as SurfaceId, u0: a, u1: b, centerU: (a + b) / 2, depthNorm: 0.046, kind: 'elv', partId: 'elevon-right' });
  });
  add({ id: 'sbr-l-up', u0: -0.923, u1: -0.835, centerU: -0.879, depthNorm: 0.054, kind: 'sbr', leaf: 'up', partId: 'split-ruddervon-left' });
  add({ id: 'sbr-l-lo', u0: -0.923, u1: -0.835, centerU: -0.879, depthNorm: 0.054, kind: 'sbr', leaf: 'lo', partId: 'split-ruddervon-left' });
  add({ id: 'sbr-r-up', u0: 0.835, u1: 0.923, centerU: 0.879, depthNorm: 0.054, kind: 'sbr', leaf: 'up', partId: 'split-ruddervon-right' });
  add({ id: 'sbr-r-lo', u0: 0.835, u1: 0.923, centerU: 0.879, depthNorm: 0.054, kind: 'sbr', leaf: 'lo', partId: 'split-ruddervon-right' });
  return entries.reduce((acc, e) => { acc[e.id] = e; return acc; }, {} as Record<SurfaceId, SurfaceLayoutEntry>);
}

// Central surfaces (ctr-1..3 left/center, ctr-4..5 right) map to wing elevon groups.
export const SURFACE_LAYOUT = makeLayouts();

export interface Planform {
  readonly spanM: number;
  readonly lengthM: number;
  readonly halfSpanM: number;
  readonly cgZ: number;
  readonly noseZ: number;
  readonly tailZ: number;
  readonly cgHeightAboveGroundM: number;
  zOfNorm(zNorm: number): number;
  normOfZ(z: number): number;
  uOfX(x: number): number;
  xOfU(u: number): number;
  zLeNorm(uAbs: number): number;
  zTeNorm(uAbs: number): number;
  zHingeNorm(uAbs: number): number;
  zFixedRearNorm(uAbs: number): number;
  upperY(uAbs: number, s: number): number;
  lowerY(uAbs: number, s: number): number;
  upperSurfaceYAtZ(x: number, z: number): number;
  lowerSurfaceYAtZ(x: number, z: number): number;
  surfaceTopY(uAbs: number, q: number): number;
  surfaceBottomY(uAbs: number, q: number): number;
  surfaceHingeMidY(uAbs: number): number;
}

export function createPlanform(cfg: GeometryConfig): Planform {
  const spanM = cfg.wingspanM;
  const lengthM = cfg.lengthM;
  const halfSpanM = spanM / 2;
  const cgZ = cfg.cgFromNoseFraction * lengthM;
  const noseZ = -cgZ;
  const zOfNorm = (zn: number): number => zn * spanM - cgZ;
  const normOfZ = (z: number): number => (z + cgZ) / spanM;
  const tailZ = zOfNorm(P2_GEOMETRY.normalizedLengthOverSpan);

  const zLeNorm = (uAbs: number) => interp1D(LE_U, LE_ZN, clamp(Math.abs(uAbs), 0, 1));
  const zTeNorm = (uAbs: number) => interp1D(TE_U, TE_ZN, clamp(Math.abs(uAbs), 0, 1));
  const zHingeNorm = (uAbs: number) => zTeNorm(uAbs) - depthForU(uAbs);
  const depthForU = (uAbs: number): number => {
    const u = Math.abs(uAbs);
    if (u <= 0.197) return 0.044;
    if (u < 0.204) return lerp(0.044, 0.046, (u - 0.197) / 0.007);
    if (u <= 0.827) return 0.046;
    if (u < 0.835) return lerp(0.046, 0.054, (u - 0.827) / 0.008);
    return 0.054;
  };
  const zFixedRearNorm = (uAbs: number): number => {
    const u = Math.abs(uAbs);
    const hinge = zHingeNorm(u) - HINGE_GAP_NORM;
    if (u <= 0.926) return hinge;
    const t = clamp((u - 0.926) / 0.01, 0, 1);
    return lerp(hinge, zTeNorm(u), t * t * (3 - 2 * t));
  };

  const sampleYCol = (rows: readonly (readonly number[])[], col: number, uAbs: number) =>
    interp1D(PROF_U, rows.map((r) => r[col]), clamp(Math.abs(uAbs), 0, 1));

  const yLE = (uAbs: number) => interp1D(PROF_U, Y_LE, clamp(Math.abs(uAbs), 0, 1));
  const leHalfT = (uAbs: number) => interp1D(PROF_U, LE_HALF_T, clamp(Math.abs(uAbs), 0, 1));

  const upperY = (uAbs: number, sRaw: number): number => {
    const u = clamp(Math.abs(uAbs), 0, 1);
    const s = clamp(sRaw, 0, 1);
    if (s <= 0) return yLE(u) + leHalfT(u);
    const colVals = S_KNOTS.map((_, c) => c === 0 ? yLE(u) + leHalfT(u) : sampleYCol(YU, c, u));
    return interp1D(S_KNOTS, colVals, s);
  };
  const lowerY = (uAbs: number, sRaw: number): number => {
    const u = clamp(Math.abs(uAbs), 0, 1);
    const s = clamp(sRaw, 0, 1);
    if (s <= 0) return yLE(u) - leHalfT(u);
    const colVals = S_KNOTS.map((_, c) => c === 0 ? yLE(u) - leHalfT(u) : sampleYCol(YL, c, u));
    return interp1D(S_KNOTS, colVals, s);
  };

  const sForZ = (x: number, z: number): number => {
    const u = Math.abs(x) / halfSpanM;
    const z0 = zOfNorm(zLeNorm(u));
    const z1 = zOfNorm(zFixedRearNorm(u));
    return clamp((z - z0) / Math.max(1e-6, z1 - z0), 0, 1);
  };
  const upperSurfaceYAtZ = (x: number, z: number) => upperY(Math.abs(x) / halfSpanM, sForZ(x, z));
  const lowerSurfaceYAtZ = (x: number, z: number) => lowerY(Math.abs(x) / halfSpanM, sForZ(x, z));

  const surfaceHingeMidY = (uAbs: number): number => {
    const top = upperY(uAbs, 1) - 0.008;
    const bot = lowerY(uAbs, 1) + 0.008;
    return 0.5 * (top + bot);
  };
  const surfaceTopY = (uAbs: number, qRaw: number): number => {
    const q = clamp(qRaw, 0, 1);
    const hTop = upperY(uAbs, 1) - 0.008;
    const midHinge = 0.5 * ((upperY(uAbs, 1) - 0.008) + (lowerY(uAbs, 1) + 0.008));
    const teMid = midHinge - 0.028 * (1 - clamp(uAbs, 0, 1));
    return lerp(hTop, teMid + 0.009, q) + 0.01 * Math.sin(Math.PI * q) * (1 - 0.5 * clamp(uAbs, 0, 1));
  };
  const surfaceBottomY = (uAbs: number, qRaw: number): number => {
    const q = clamp(qRaw, 0, 1);
    const hBot = lowerY(uAbs, 1) + 0.008;
    const midHinge = 0.5 * ((upperY(uAbs, 1) - 0.008) + (lowerY(uAbs, 1) + 0.008));
    const teMid = midHinge - 0.028 * (1 - clamp(uAbs, 0, 1));
    return lerp(hBot, teMid - 0.009, q) - 0.01 * Math.sin(Math.PI * q) * (1 - 0.5 * clamp(uAbs, 0, 1));
  };

  return {
    spanM, lengthM, halfSpanM, cgZ, noseZ, tailZ,
    cgHeightAboveGroundM: cfg.cgHeightAboveGroundM,
    zOfNorm, normOfZ,
    uOfX: (x: number) => x / halfSpanM,
    xOfU: (u: number) => u * halfSpanM,
    zLeNorm, zTeNorm, zHingeNorm, zFixedRearNorm,
    upperY, lowerY, upperSurfaceYAtZ, lowerSurfaceYAtZ,
    surfaceTopY, surfaceBottomY, surfaceHingeMidY,
  };
}