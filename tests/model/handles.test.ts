import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createAircraft } from '../../src/model';
import {
  AIRCRAFT_ANCHOR_IDS, AIRFRAME_PART_IDS, DEFAULT_AIRCRAFT_VISUAL, HOTSPOT_PART_IDS,
  PART_PROVENANCE, P2_GEOMETRY, SURFACE_DEFLECTION_LIMITS_DEG, SURFACE_IDS,
} from '../../src/shared/contracts';
import type { AirframePartId, AircraftHandles, SurfaceId } from '../../src/shared/contracts';

function sortedKeys(obj: object): string[] { return Object.keys(obj).sort(); }
function sortedList(arr: readonly string[]): string[] { return [...arr].sort(); }

function nearestPartAncestor(obj: THREE.Object3D): THREE.Object3D | null {
  let cur: THREE.Object3D | null = obj.parent;
  while (cur) {
    if (cur.userData && cur.userData.airframePartId) return cur;
    cur = cur.parent;
  }
  return null;
}

describe('AircraftHandles contract (P2)', () => {
  it('exposes root identity, variant and exact handle maps without mutating global config', () => {
    const a = createAircraft();
    expect(a).toBeDefined();
    expect(a.root).toBeInstanceOf(THREE.Group);
    expect(a.root.name).toBe('J36_P2_Airframe');
    expect(a.root.scale.toArray()).toEqual([1, 1, 1]);
    expect(a.variant).toBe('P2');
    expect(a.quality).toBe('high');
    expect(a.config.variant).toBe('P2');
    expect(sortedKeys(a.anchors)).toEqual(sortedList(AIRCRAFT_ANCHOR_IDS));
    expect(Object.keys(a.anchors)).toHaveLength(15);
    expect(sortedKeys(a.partAnchors)).toEqual(sortedList(AIRFRAME_PART_IDS));
    expect(sortedKeys(a.parts)).toEqual(sortedList(AIRFRAME_PART_IDS));
    expect(sortedKeys(a.surfaces)).toEqual(sortedList(SURFACE_IDS));
    expect(sortedKeys(SURFACE_DEFLECTION_LIMITS_DEG)).toEqual(sortedList(SURFACE_IDS));
    expect(sortedKeys(DEFAULT_AIRCRAFT_VISUAL.surfacesDeg)).toEqual(sortedList(SURFACE_IDS));
    expect(sortedKeys(PART_PROVENANCE)).toEqual(sortedList(AIRFRAME_PART_IDS));
    for (const id of HOTSPOT_PART_IDS) expect(AIRFRAME_PART_IDS).toContain(id);
    a.dispose();
  });

  it('has non-empty semantic parts, exterior partAnchors and full mesh provenance ancestry', () => {
    const a = createAircraft();
    a.root.updateMatrixWorld(true);
    const bbox = new THREE.Box3().setFromObject(a.root);
    expect(bbox.isEmpty()).toBe(false);
    for (const id of AIRFRAME_PART_IDS) {
      const p = a.parts[id];
      expect(p.userData.airframePartId).toBe(id);
      expect(p.children.length).toBeGreaterThanOrEqual(1);
      expect(a.partAnchors[id]).toBeInstanceOf(THREE.Object3D);
      const wp = new THREE.Vector3();
      expect(a.getPartWorldPosition(id, wp)).toBe(wp);
      expect(Number.isFinite(wp.x) && Number.isFinite(wp.y) && Number.isFinite(wp.z)).toBe(true);
      const pad = 0.6;
      expect(bbox.clone().expandByScalar(pad).containsPoint(wp)).toBe(true);
      const rec = PART_PROVENANCE[id];
      expect(rec.uncertaintyZh.length).toBeGreaterThan(0);
      expect(rec.sourceIds.length).toBeGreaterThan(0);
    }
    let meshCount = 0;
    a.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      meshCount++;
      const own = m.userData.airframePartId as AirframePartId;
      expect(AIRFRAME_PART_IDS).toContain(own);
      expect(m.userData.evidenceGrade).toBe(PART_PROVENANCE[own].grade);
      const anc = nearestPartAncestor(m);
      expect(anc, `mesh ${m.name} missing airframePartId ancestor`).not.toBeNull();
      expect(anc!.userData.airframePartId).toBe(own);
      expect(a.parts[own]).toBeDefined();
      expect(() => structuredClone(m.userData)).not.toThrow(); // plain-data userData only
    });
    expect(meshCount).toBeGreaterThan(45);
    a.dispose();
  });

  it('contains no canard, vertical tail, fin, pylon or weapon identifiers', () => {
    const a = createAircraft();
    const forbidden = /canard|vertical|fin|pylon|weapon/i;
    a.root.traverse((o) => {
      expect(o.name).not.toMatch(forbidden);
      // userData JSON keys/values must avoid forbidden naming (including 'fin' substring).
      const serial = JSON.stringify({
        airframePartId: o.userData.airframePartId,
        gearUnit: o.userData.gearUnit,
        surfaceMarker: o.userData.surfaceMarker,
      });
      expect(serial).not.toMatch(forbidden);
    });
    a.dispose();
  });

  it('orders the 17 surface hinge pivots strictly -X to +X with left/right symmetry and TE markers', () => {
    const a: AircraftHandles = createAircraft();
    a.root.updateMatrixWorld(true);
    const rx = (id: SurfaceId): number => {
      const wp = a.surfaces[id].getWorldPosition(new THREE.Vector3());
      return a.root.worldToLocal(wp).x;
    };
    const chain: SurfaceId[] = [
      'elv-l-4', 'elv-l-3', 'elv-l-2', 'elv-l-1',
      'ctr-1', 'ctr-2', 'ctr-3', 'ctr-4', 'ctr-5',
      'elv-r-1', 'elv-r-2', 'elv-r-3', 'elv-r-4',
    ];
    expect(rx('sbr-l-up')).toBeLessThan(rx('elv-l-4'));
    expect(Math.abs(rx('sbr-l-up') - rx('sbr-l-lo'))).toBeLessThan(0.05);
    for (let i = 0; i < chain.length - 1; i++) expect(rx(chain[i])).toBeLessThan(rx(chain[i + 1]));
    expect(rx('elv-r-4')).toBeLessThan(rx('sbr-r-up'));
    expect(Math.abs(rx('sbr-r-up') - rx('sbr-r-lo'))).toBeLessThan(0.05);
    for (let k = 1; k <= 4; k++) {
      expect(Math.abs(rx(`elv-l-${k}` as SurfaceId) + rx(`elv-r-${k}` as SurfaceId))).toBeLessThan(0.25);
    }
    for (let k = 1; k <= 2; k++) {
      expect(Math.abs(rx(`ctr-${k}` as SurfaceId) + rx(`ctr-${6 - k}` as SurfaceId))).toBeLessThan(0.25);
    }
    expect(Math.abs(rx('ctr-3'))).toBeLessThan(1e-6);
    for (const id of SURFACE_IDS) {
      const markers = a.surfaces[id].children.filter((c) => c.userData.surfaceMarker === 'trailing-edge');
      expect(markers.length, `TE marker for ${id}`).toBe(1);
      expect(markers[0].name).toBe(`TE_marker_${id}`);
      expect(markers[0].userData.isTrailingEdgeMarker).toBe(true);
    }
    a.dispose();
  });

  it('separates adjacent control surfaces by real geometric gaps without overlap', () => {
    const a = createAircraft();
    a.applyVisualState(structuredClone(DEFAULT_AIRCRAFT_VISUAL));
    a.root.updateMatrixWorld(true);
    const order: SurfaceId[] = [
      'sbr-l-up', 'elv-l-4', 'elv-l-3', 'elv-l-2', 'elv-l-1',
      'ctr-1', 'ctr-2', 'ctr-3', 'ctr-4', 'ctr-5',
      'elv-r-1', 'elv-r-2', 'elv-r-3', 'elv-r-4', 'sbr-r-up',
    ];
    const meshPoints = (id: SurfaceId): THREE.Vector3[] => {
      const pts: THREE.Vector3[] = [];
      a.surfaces[id].traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !m.visible) return;
        const pos = m.geometry.getAttribute('position');
        for (let i = 0; i < pos.count; i += 2) pts.push(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(m.matrixWorld));
      });
      return pts;
    };
    let minClearance = Infinity;
    for (let i = 0; i < order.length - 1; i++) {
      const A = meshPoints(order[i]), B = meshPoints(order[i + 1]);
      let dMin = Infinity;
      for (const pa of A) for (const pb of B) {
        const d = pa.distanceTo(pb);
        if (d < dMin) dMin = d;
      }
      minClearance = Math.min(minClearance, dMin);
    }
    expect(minClearance).toBeGreaterThan(0.025); // >= 2.5 cm real gap, design nominal ~5.9 cm lateral
    a.dispose();
  });

  it('positions 3 nozzles left/center/right and attaches camera anchors under moving nozzles', () => {
    const a = createAircraft();
    a.root.updateMatrixWorld(true);
    const xs = a.nozzles.map((n) => a.root.worldToLocal(n.getWorldPosition(new THREE.Vector3())).x);
    expect(xs[0]).toBeLessThan(xs[1]); expect(xs[1]).toBeLessThan(xs[2]);
    expect(xs[1]).toBeCloseTo(0, 4);
    expect(xs[0]).toBeCloseTo(-P2_GEOMETRY.nozzleXFractionsOfSpan[2] * a.config.geometry.wingspanM, 2);
    expect(Math.abs(xs[0] + xs[2])).toBeLessThan(1e-6);
    for (const [id, idx] of [['nozzle-left', 0], ['nozzle-center', 1], ['nozzle-right', 2]] as const) {
      expect(a.nozzles[idx].children).toContain(a.anchors[id]);
    }
    a.dispose();
  });
});
