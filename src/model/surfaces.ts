import * as THREE from 'three';
import type { QualityTier, SurfaceId } from '../shared/contracts';
import type { Planform } from './planform';
import { SURFACE_LAYOUT } from './planform';
import type { SurfaceLayoutEntry } from './planform';
import { loftRings } from './geometry';
import { lerp } from './mathUtils';

type Pt3 = [number, number, number];

export interface SurfaceRig {
  hingeYawRad: number;
  geometry: THREE.BufferGeometry;
  markerLocal: THREE.Vector3;
}

function leafBounds(planform: Planform, e: SurfaceLayoutEntry, uAbs: number, q: number): [number, number] {
  const topFull = planform.surfaceTopY(uAbs, q);
  const botFull = planform.surfaceBottomY(uAbs, q);
  if (e.kind !== 'sbr') return [topFull, botFull];
  const mid = 0.5 * (topFull + botFull);
  if (e.leaf === 'up') return [topFull, mid + 0.0045];
  return [mid - 0.0045, botFull];
}

export function buildSurfaceRigGeometry(planform: Planform, id: SurfaceId, tier: QualityTier): SurfaceRig {
  const e = SURFACE_LAYOUT[id];
  const nSpan = e.id === 'ctr-3' ? (tier === 'high' ? 19 : tier === 'medium' ? 13 : 5) : (tier === 'high' ? 22 : tier === 'medium' ? 14 : 6);
  const nQ = tier === 'high' ? 14 : tier === 'medium' ? 10 : 4;
  const uMid = (e.u0 + e.u1) * 0.5;
  const zH0 = planform.zOfNorm(planform.zTeNorm(Math.abs(e.u0)) - e.depthNorm);
  const zH1 = planform.zOfNorm(planform.zTeNorm(Math.abs(e.u1)) - e.depthNorm);
  const x0 = planform.xOfU(e.u0), x1 = planform.xOfU(e.u1);
  const yH0 = planform.surfaceHingeMidY(Math.abs(e.u0)), yH1 = planform.surfaceHingeMidY(Math.abs(e.u1));
  const pivotPos = new THREE.Vector3((x0 + x1) * 0.5, (yH0 + yH1) * 0.5, (zH0 + zH1) * 0.5);
  const phi = -Math.atan2(zH1 - zH0, x1 - x0);

  const rings: Pt3[][] = [];
  for (let s = 0; s < nSpan; s++) {
    const u = lerp(e.u0, e.u1, s / (nSpan - 1));
    const uAbs = Math.abs(u);
    const zH = planform.zOfNorm(planform.zTeNorm(uAbs) - e.depthNorm);
    const zT = planform.zOfNorm(planform.zTeNorm(uAbs));
    const ring: Pt3[] = [];
    for (let k = 0; k <= nQ; k++) {
      const q = k / nQ;
      const [yTop] = leafBounds(planform, e, uAbs, q);
      ring.push([planform.xOfU(u), yTop, lerp(zH, zT, q)]);
    }
    for (let k = nQ; k >= 0; k--) {
      const q = k / nQ;
      const [, yBot] = leafBounds(planform, e, uAbs, q);
      ring.push([planform.xOfU(u), yBot, lerp(zH, zT, q)]);
    }
    rings.push(ring);
  }
  const ringLen = (nQ + 1) * 2;
  const geom = loftRings(rings, {
    hardColumns: [0, nQ, nQ + 1, ringLen - 1],
    capStart: true, capEnd: true, uScale: 0.5, vScale: 1,
    colorAt: (r) => {
      // Subtle darker composite edge band at leading hinge & trailing edge (vertex multiplier).
      return r === 0 || r === ringLen - 1 ? [0.86, 0.86, 0.86] : [1, 1, 1];
    },
  });
  geom.translate(-pivotPos.x, -pivotPos.y, -pivotPos.z);
  geom.rotateY(-phi);
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  geom.computeBoundingSphere();

  // Trailing-edge midpoint marker in pivot local coordinates.
  const xTe = planform.xOfU(uMid);
  const zTe = planform.zOfNorm(planform.zTeNorm(Math.abs(uMid)));
  const [topTe, botTe] = leafBounds(planform, e, Math.abs(uMid), 1);
  const yTe = 0.5 * (topTe + botTe);
  const markerLocal = new THREE.Vector3(xTe - pivotPos.x, yTe - pivotPos.y, zTe - pivotPos.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), -phi);

  return { hingeYawRad: phi, geometry: geom, markerLocal };
}

export function surfacePivotBasePosition(planform: Planform, id: SurfaceId): { position: THREE.Vector3; yaw: number } {
  const e = SURFACE_LAYOUT[id];
  const zH0 = planform.zOfNorm(planform.zTeNorm(Math.abs(e.u0)) - e.depthNorm);
  const zH1 = planform.zOfNorm(planform.zTeNorm(Math.abs(e.u1)) - e.depthNorm);
  const x0 = planform.xOfU(e.u0), x1 = planform.xOfU(e.u1);
  const yH0 = planform.surfaceHingeMidY(Math.abs(e.u0)), yH1 = planform.surfaceHingeMidY(Math.abs(e.u1));
  return {
    position: new THREE.Vector3((x0 + x1) * 0.5, (yH0 + yH1) * 0.5, (zH0 + zH1) * 0.5),
    yaw: -Math.atan2(zH1 - zH0, x1 - x0),
  };
}
