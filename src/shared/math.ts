import type { Quat, Vec3 } from './contracts';

const TWO_PI = Math.PI * 2;
const EPS = 1e-12;

/** Canonical identity rotation (body -> world). Frozen to protect the shared constant. */
export const IDENTITY_QUAT: Quat = Object.freeze({ x: 0, y: 0, z: 0, w: 1 });

/** Clamp v to [min, max]. Callers must supply min <= max. */
export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function degToRad(deg: number): number {
  return deg * (Math.PI / 180);
}

export function radToDeg(rad: number): number {
  return rad * (180 / Math.PI);
}

/** Wrap an angle to (-pi, pi]. */
export function wrapPi(rad: number): number {
  let r = rad % TWO_PI;
  if (r > Math.PI) r -= TWO_PI;
  else if (r <= -Math.PI) r += TWO_PI;
  return r === 0 ? 0 : r;
}

export function v3(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

export function add3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function sub3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scale3(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

export function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function length3(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z);
}

/** Unit vector; zero-length inputs deterministically return the zero vector. */
export function normalize3(a: Vec3): Vec3 {
  const len = length3(a);
  if (len < EPS) return { x: 0, y: 0, z: 0 };
  return { x: a.x / len, y: a.y / len, z: a.z / len };
}

export function qIdentity(): Quat {
  return { x: 0, y: 0, z: 0, w: 1 };
}

/** Unit quaternion; degenerate inputs fall back to IDENTITY_QUAT. */
export function qNormalize(q: Quat): Quat {
  const norm = Math.hypot(q.x, q.y, q.z, q.w);
  if (norm < EPS) return IDENTITY_QUAT;
  return { x: q.x / norm, y: q.y / norm, z: q.z / norm, w: q.w / norm };
}

export function qConj(q: Quat): Quat {
  return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
}

/** Hamilton product a (x) b: applies b first, then a. */
export function qMul(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

/** Unit quaternion for a right-handed rotation about axis; zero axis -> identity. */
export function qFromAxisAngle(axis: Vec3, angleRad: number): Quat {
  const len = length3(axis);
  if (len < EPS) return IDENTITY_QUAT;
  const half = angleRad * 0.5;
  const s = Math.sin(half) / len;
  return { x: axis.x * s, y: axis.y * s, z: axis.z * s, w: Math.cos(half) };
}

/** Rotate a vector by q (normalizes q internally): v + 2 * qv x (qv x v + w*v). */
export function qRotateVec3(q: Quat, v: Vec3): Vec3 {
  const n = qNormalize(q);
  const tx = 2 * (n.y * v.z - n.z * v.y);
  const ty = 2 * (n.z * v.x - n.x * v.z);
  const tz = 2 * (n.x * v.y - n.y * v.x);
  return {
    x: v.x + n.w * tx + (n.y * tz - n.z * ty),
    y: v.y + n.w * ty + (n.z * tx - n.x * tz),
    z: v.z + n.w * tz + (n.x * ty - n.y * tx),
  };
}

/** Shortest-path spherical interpolation; t is clamped to [0, 1]. */
export function qSlerp(a: Quat, b: Quat, t: number): Quat {
  const u = clamp(t, 0, 1);
  const an = qNormalize(a);
  let bn = qNormalize(b);
  let ax = an.x, ay = an.y, az = an.z, aw = an.w;
  let bx = bn.x, by = bn.y, bz = bn.z, bw = bn.w;
  let d = ax * bx + ay * by + az * bz + aw * bw;
  if (d < 0) {
    bx = -bx; by = -by; bz = -bz; bw = -bw;
    d = -d;
  }
  if (d > 0.9995) {
    return qNormalize({
      x: ax + (bx - ax) * u,
      y: ay + (by - ay) * u,
      z: az + (bz - az) * u,
      w: aw + (bw - aw) * u,
    });
  }
  const theta0 = Math.acos(clamp(d, -1, 1));
  const sinTheta0 = Math.sin(theta0);
  const s0 = Math.sin((1 - u) * theta0) / sinTheta0;
  const s1 = Math.sin(u * theta0) / sinTheta0;
  return {
    x: ax * s0 + bx * s1,
    y: ay * s0 + by * s1,
    z: az * s0 + bz * s1,
    w: aw * s0 + bw * s1,
  };
}

/** Advance q by body-frame omega (rad/s) for dt seconds: normalize(q (x) deltaQ). */
export function qIntegrateBodyRate(q: Quat, omegaBodyRadS: Vec3, dtS: number): Quat {
  const rate = length3(omegaBodyRadS);
  if (rate < EPS || dtS === 0) return qNormalize(q);
  return qNormalize(qMul(q, qFromAxisAngle(omegaBodyRadS, rate * dtS)));
}

/** Display/initial-attitude Euler -> quaternion. heading CW from north, pitch nose-up, roll right-down. */
export function qFromHeadingPitchRoll(headingRad: number, pitchRad: number, rollRad: number): Quat {
  const qYaw = qFromAxisAngle({ x: 0, y: 1, z: 0 }, -headingRad);
  const qPitch = qFromAxisAngle({ x: 1, y: 0, z: 0 }, pitchRad);
  const qRoll = qFromAxisAngle({ x: 0, y: 0, z: 1 }, -rollRad);
  return qNormalize(qMul(qMul(qYaw, qPitch), qRoll));
}

/** Recover display Euler angles from a body->world quaternion (never used for integration). */
export function flightEulerFromQuat(q: Quat): { headingRad: number; pitchRad: number; rollRad: number } {
  const f = qRotateVec3(q, { x: 0, y: 0, z: -1 });
  const r = qRotateVec3(q, { x: 1, y: 0, z: 0 });
  const pitch = Math.asin(clamp(f.y, -1, 1));
  if (Math.hypot(f.x, f.z) < 1e-6) {
    return { headingRad: 0, pitchRad: Math.sign(f.y) * (Math.PI / 2), rollRad: 0 };
  }
  let heading = Math.atan2(f.x, -f.z);
  if (heading < 0) heading += TWO_PI;
  if (heading >= TWO_PI) heading = 0;
  const rLevel: Vec3 = { x: Math.cos(heading), y: 0, z: Math.sin(heading) };
  const uLevel = cross3(rLevel, f);
  let roll = Math.atan2(-dot3(r, uLevel), dot3(r, rLevel));
  if (roll <= -Math.PI) roll = Math.PI;
  return { headingRad: heading, pitchRad: pitch, rollRad: roll };
}
