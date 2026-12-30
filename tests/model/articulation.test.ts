import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createAircraft } from '../../src/model';
import { DEFAULT_AIRCRAFT_VISUAL, SURFACE_IDS } from '../../src/shared/contracts';
import type { SurfaceId } from '../../src/shared/contracts';

function markerLocalY(a: ReturnType<typeof createAircraft>, id: SurfaceId): number {
  a.root.updateMatrixWorld(true);
  const pivot = a.surfaces[id];
  const marker = pivot.children.find((c) => c.userData.surfaceMarker === 'trailing-edge')!;
  pivot.updateMatrix();
  return marker.position.clone().applyMatrix4(pivot.matrix).y;
}

function markerRootLocalY(a: ReturnType<typeof createAircraft>, id: SurfaceId): number {
  a.root.updateMatrixWorld(true);
  const marker = a.surfaces[id].children.find((c) => c.userData.surfaceMarker === 'trailing-edge')!;
  const w = marker.getWorldPosition(new THREE.Vector3());
  return a.root.worldToLocal(w).y;
}

function stateWith(patch: Partial<typeof DEFAULT_AIRCRAFT_VISUAL> & { surfacesDeg?: Partial<Record<SurfaceId, number>> }) {
  return {
    ...structuredClone(DEFAULT_AIRCRAFT_VISUAL),
    ...patch,
    surfacesDeg: { ...DEFAULT_AIRCRAFT_VISUAL.surfacesDeg, ...(patch.surfacesDeg ?? {}) },
  };
}

describe('aircraft articulation and observable systems', () => {
  it('deflects all elevon/central surfaces TE-down for positive angles and synchronously updates pivots', () => {
    const a = createAircraft();
    const ids = SURFACE_IDS.filter((id) => !id.startsWith('sbr'));
    for (const id of ids) {
      a.setSurfaceDeflection(id, 0);
      const q0 = a.surfaces[id].quaternion.clone();
      const ly0 = markerLocalY(a, id), ry0 = markerRootLocalY(a, id);
      a.setSurfaceDeflection(id, 20);
      expect(a.surfaces[id].quaternion.angleTo(q0)).toBeGreaterThan(0.1);
      expect(markerLocalY(a, id)).toBeLessThan(ly0 - 0.05);
      expect(markerRootLocalY(a, id)).toBeLessThan(ry0 - 0.05);
      a.setSurfaceDeflection(id, -20);
      expect(markerLocalY(a, id)).toBeGreaterThan(ly0 + 0.05);
    }
    a.dispose();
  });

  it('opens split ruddervon leaves in opposite Y directions and clamps to contract limits', () => {
    const a = createAircraft();
    for (const side of ['l', 'r']) {
      const up = `sbr-${side}-up` as SurfaceId, lo = `sbr-${side}-lo` as SurfaceId;
      a.setSurfaceDeflection(up, 0); a.setSurfaceDeflection(lo, 0);
      const up0 = markerLocalY(a, up), lo0 = markerLocalY(a, lo);
      a.applyVisualState(stateWith({ surfacesDeg: { [up]: 45, [lo]: 45 } }));
      const up1 = markerLocalY(a, up), lo1 = markerLocalY(a, lo);
      expect(up1).toBeGreaterThan(up0 + 0.2);
      expect(lo1).toBeLessThan(lo0 - 0.2);
      expect(up1 - lo1).toBeGreaterThan(0.8);
      // Clamp negative and >55 inputs on rotation while keeping last commanded state copy.
      a.setSurfaceDeflection(up, -30);
      expect(a.surfaces[up].rotation.x).toBeCloseTo(0, 6);
      a.setSurfaceDeflection(up, 99);
      const yAt55 = (() => { a.setSurfaceDeflection(up, 55); return markerLocalY(a, up); })();
      a.setSurfaceDeflection(up, 99);
      expect(markerLocalY(a, up)).toBeCloseTo(yAt55, 6);
      expect(a.getVisualState().surfacesDeg[up]).toBe(99);
    }
    const c = a.getVisualState();
    c.surfacesDeg['elv-l-1'] = 123;
    expect(a.getVisualState().surfacesDeg['elv-l-1']).not.toBe(123);
    a.dispose();
  });

  it('retracts/deploys gear struts, tires and bay doors deterministically', () => {
    const a = createAircraft();
    const tireWorldYs = (): number[] => {
      a.root.updateMatrixWorld(true);
      const ys: number[] = [];
      a.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.userData.isTire) ys.push(m.getWorldPosition(new THREE.Vector3()).y);
      });
      return ys.sort((x, y) => x - y);
    };
    a.setGearPosition(1);
    const downYs = tireWorldYs();
    const doorAtFullDown: number[] = [];
    a.root.traverse((o) => { if (o.name.startsWith('gear-door-pivot-')) doorAtFullDown.push(Math.abs(o.rotation.z)); });
    expect(Math.max(...doorAtFullDown)).toBe(0);
    a.setGearPosition(0.1);
    const doorAtTransit: number[] = [];
    a.root.traverse((o) => { if (o.name.startsWith('gear-door-pivot-')) doorAtTransit.push(Math.abs(o.rotation.z)); });
    expect(Math.max(...doorAtTransit)).toBeGreaterThan(0.2);
    a.setGearPosition(0);
    const upYs = tireWorldYs();
    for (let i = 0; i < 6; i++) expect(downYs[i]).toBeLessThan(upYs[i] - 1.0);
    expect(a.getVisualState().gearPosition01).toBe(0);
    a.dispose();
  });

  it('opens canopy rear-hinge upward while cockpit seats stay fixed in fuselage', () => {
    const a = createAircraft();
    const pivot = a.parts.canopy.children.find((c) => c.name === 'canopy-hinge-pivot')!;
    const glass = pivot.children.find((c) => (c as THREE.Mesh).isMesh && (c as THREE.Mesh).userData.airframePartId === 'canopy') as THREE.Mesh;
    const interior = a.parts.canopy.children.find((c) => c.name === 'cockpit-twin-seats-huds') as THREE.Mesh;
    glass.geometry.computeBoundingBox();
    a.setCanopyOpen(0);
    const anchorBefore = a.getPartWorldPosition('canopy', new THREE.Vector3());
    const interiorBefore = interior.getWorldPosition(new THREE.Vector3());
    // Find front-most vertex in glass local coordinates and track world Y.
    const pos = glass.geometry.getAttribute('position');
    let minZ = Infinity, vi = 0;
    for (let i = 0; i < pos.count; i++) if (pos.getZ(i) < minZ) { minZ = pos.getZ(i); vi = i; }
    const pLocal = new THREE.Vector3(pos.getX(vi), pos.getY(vi), pos.getZ(vi));
    const frontBefore = glass.localToWorld(pLocal.clone());
    a.setCanopyOpen(1);
    const frontAfter = glass.localToWorld(pLocal.clone());
    const anchorAfter = a.getPartWorldPosition('canopy', new THREE.Vector3());
    expect(frontAfter.y - frontBefore.y).toBeGreaterThan(0.8);
    expect(anchorAfter.y - anchorBefore.y).toBeGreaterThan(0.5);
    expect(interior.getWorldPosition(new THREE.Vector3()).distanceTo(interiorBefore)).toBeLessThan(1e-6);
    a.dispose();
  });

  it('animates P2 TVC nozzles, nozzle camera anchors, plume drive and lights', () => {
    const a = createAircraft();
    const n0 = a.nozzles.map((n) => n.quaternion.clone());
    const na0 = a.getAnchorWorldPosition('nozzle-left', new THREE.Vector3());
    a.applyVisualState(stateWith({ tvcPitchDeg: 15, tvcYawDeg: 10, throttle01: 0.9, afterburner01: 1 }));
    for (let i = 0; i < 3; i++) expect(a.nozzles[i].quaternion.angleTo(n0[i])).toBeGreaterThan(0.15);
    const na1 = a.getAnchorWorldPosition('nozzle-left', new THREE.Vector3());
    expect(na1.distanceTo(na0)).toBeGreaterThan(0.1);
    a.applyVisualState(stateWith({ tvcPitchDeg: 50, tvcYawDeg: -50 }));
    expect(Math.abs(a.nozzles[0].rotation.x)).toBeLessThanOrEqual(THREE.MathUtils.degToRad(15) + 1e-6);
    expect(Math.abs(a.nozzles[0].rotation.y)).toBeLessThanOrEqual(THREE.MathUtils.degToRad(10) + 1e-6);
    // Plume length responds to afterburner and hides at zero throttle/AB.
    a.applyVisualState(stateWith({ throttle01: 0.5, afterburner01: 0 }));
    const plumeMeshes: THREE.Mesh[] = [];
    a.root.traverseVisible((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.name.startsWith('nozzle-plume-')) plumeMeshes.push(m); });
    expect(plumeMeshes).toHaveLength(3);
    const dryScaleZ = plumeMeshes[0].scale.z;
    a.applyVisualState(stateWith({ throttle01: 1, afterburner01: 1 }));
    expect(plumeMeshes[0].scale.z).toBeGreaterThan(dryScaleZ * 2);
    a.applyVisualState(stateWith({ throttle01: 0, afterburner01: 0 }));
    a.root.traverse((o) => { if (o.name.startsWith('nozzle-plume-')) expect(o.visible).toBe(false); });
    // Light switch toggles emissive intensity of navigation light materials.
    a.applyVisualState(stateWith({ lightsOn: true }));
    const navMats = new Set<THREE.MeshStandardMaterial>();
    a.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.name.startsWith('nav-light-')) navMats.add(m.material as THREE.MeshStandardMaterial);
    });
    expect(navMats.size).toBe(2);
    for (const m of navMats) expect(m.emissiveIntensity).toBeGreaterThan(1);
    a.applyVisualState(stateWith({ lightsOn: false }));
    for (const m of navMats) expect(m.emissiveIntensity).toBe(0);
    a.dispose();
  });

  it('returns accurate world positions for anchors and parts after root transform', () => {
    const a = createAircraft();
    a.root.position.set(120, 45, -310);
    a.root.rotation.set(0.1, 0.4, -0.2);
    a.root.updateMatrixWorld(true);
    const target = new THREE.Vector3();
    for (const id of Object.keys(a.anchors) as (keyof typeof a.anchors)[]) {
      const expected = a.anchors[id].getWorldPosition(new THREE.Vector3());
      expect(a.getAnchorWorldPosition(id, target)).toBe(target);
      expect(target.distanceTo(expected)).toBeLessThan(1e-6);
    }
    const pExpected = a.partAnchors.canopy.getWorldPosition(new THREE.Vector3());
    expect(a.getPartWorldPosition('canopy', target).distanceTo(pExpected)).toBeLessThan(1e-6);
    a.dispose();
  });
});