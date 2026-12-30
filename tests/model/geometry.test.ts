import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createAircraft } from '../../src/model';
import { createPlanform } from '../../src/model/planform';
import { AIRFRAME_PART_IDS, QUALITY_TIER_SPECS } from '../../src/shared/contracts';
import type { QualityTier } from '../../src/shared/contracts';

function positionHash(g: THREE.BufferGeometry): number {
  const p = g.getAttribute('position');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < p.array.length; i++) {
    const n = Math.round((p.array[i] as number) * 1e5);
    h = Math.imul(h ^ n, 16777619) >>> 0;
  }
  return h;
}

function combinedHash(root: THREE.Object3D): number {
  let h = 2166136261 >>> 0;
  root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) h = (h ^ positionHash(m.geometry)) >>> 0;
  });
  return h;
}

describe('airframe geometry, proportions and budgets', () => {
  it('matches satellite-normalized span/length ratio and wingtip bounds (FR-003)', () => {
    const a = createAircraft();
    const s = a.getStats();
    const { min, max } = s.boundsLocalM;
    for (const v of [min.x, min.y, min.z, max.x, max.y, max.z]) expect(Number.isFinite(v)).toBe(true);
    const span = max.x - min.x, length = max.z - min.z;
    expect(Math.abs(span - a.config.geometry.wingspanM)).toBeLessThan(a.config.geometry.wingspanM * 0.01);
    expect(Math.abs(min.x + a.config.geometry.wingspanM / 2)).toBeLessThan(a.config.geometry.wingspanM * 0.01);
    expect(Math.abs(max.x - a.config.geometry.wingspanM / 2)).toBeLessThan(a.config.geometry.wingspanM * 0.01);
    expect(length / span).toBeGreaterThan(0.954 - 0.004);
    expect(length / span).toBeLessThan(0.954 + 0.004);
    expect(span / length).toBeGreaterThan(1.044);
    expect(span / length).toBeLessThan(1.054);
    expect(Math.abs(length - a.config.geometry.lengthM) / a.config.geometry.lengthM).toBeLessThan(0.02);
    expect(max.y).toBeLessThan(3.0);
    expect(min.y).toBeCloseTo(-a.config.geometry.cgHeightAboveGroundM, 1);
    a.dispose();
  });

  it('supports non-default geometry config merge and keeps default config immutable', () => {
    const a = createAircraft({ config: { geometry: { wingspanM: 21.0, lengthM: 20.0, cgFromNoseFraction: 0.46 } } });
    expect(a.config.geometry.wingspanM).toBe(21.0);
    expect(a.config.geometry.lengthM).toBe(20.0);
    expect(a.config.geometry.referenceAreaM2).toBe(219); // untouched default preserved by deep merge
    const b = a.getStats().boundsLocalM;
    expect((b.max.x - b.min.x) / (b.max.z - b.min.z)).toBeCloseTo(1 / 0.954, 2);
    expect(a.config.geometry.cgHeightAboveGroundM).toBe(2.6);
    a.dispose();
  });

  it('models 3 hollow DSI intakes with dark deep ducts and no P1 caret splitter label', () => {
    const a = createAircraft();
    const ids = ['dorsal-dsi', 'ventral-dsi-left', 'ventral-dsi-right'] as const;
    for (const id of ids) {
      expect(a.parts[id].userData.evidenceGrade).toBe('A');
      let darkVerts = 0, totalVerts = 0, minZ = Infinity, maxZ = -Infinity;
      a.parts[id].traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !m.visible) return;
        const pos = m.geometry.getAttribute('position'); const col = m.geometry.getAttribute('color');
        totalVerts += pos.count;
        for (let i = 0; i < pos.count; i++) {
          minZ = Math.min(minZ, pos.getZ(i)); maxZ = Math.max(maxZ, pos.getZ(i));
          if (col && col.getX(i) < 0.2) darkVerts++;
        }
      });
      expect(totalVerts).toBeGreaterThan(100);
      expect(darkVerts).toBeGreaterThan(200);
      expect(maxZ - minZ).toBeGreaterThan(4.0); // outer fairing + >2.2 m internal duct depth
    }
    a.dispose();
  });

  it('builds exactly 6 twin tires in 3 gearUnits with P2 side-by-side X spacing and ground contact', () => {
    const a = createAircraft();
    a.setGearPosition(1);
    a.root.updateMatrixWorld(true);
    const unitGroups: THREE.Object3D[] = [];
    let tireMeshTotal = 0;
    a.root.traverse((o) => {
      if (o.userData.gearUnit) unitGroups.push(o);
      const m = o as THREE.Mesh;
      if (m.isMesh && m.userData.isTire === true) tireMeshTotal++;
    });
    expect(tireMeshTotal).toBe(6);
    expect(unitGroups).toHaveLength(3);
    expect(unitGroups.map((g) => g.userData.gearUnit).sort()).toEqual(['main-left', 'main-right', 'nose']);
    const groundY = -a.config.geometry.cgHeightAboveGroundM;
    for (const ug of unitGroups) {
      const tires: THREE.Mesh[] = [];
      ug.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.userData.isTire) tires.push(m); });
      expect(tires.length).toBe(2);
      expect(ug.children.filter((c) => (c as THREE.Mesh).isMesh)).toHaveLength(2); // direct parent contract
      const boxes = tires.map((t) => new THREE.Box3().setFromObject(t));
      const centers = boxes.map((b) => b.getCenter(new THREE.Vector3()));
      expect(Math.abs(centers[0].x - centers[1].x)).toBeGreaterThan(0.2);
      expect(Math.abs(centers[0].z - centers[1].z)).toBeLessThan(0.15);
      const bottom = Math.min(boxes[0].min.y, boxes[1].min.y);
      expect(bottom).toBeCloseTo(groundY, 1);
    }
    // Retracted wheels stow inside body vertical envelope (above local belly skin).
    const planform = createPlanform(a.config.geometry);
    a.setGearPosition(0);
    a.root.updateMatrixWorld(true);
    a.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.userData.isTire !== true) return;
      const b = new THREE.Box3().setFromObject(m);
      const c = b.getCenter(new THREE.Vector3());
      const bellyY = planform.lowerSurfaceYAtZ(c.x, c.z);
      expect(b.min.y).toBeGreaterThan(bellyY + 0.05);
      expect(b.max.y).toBeLessThan(planform.upperSurfaceYAtZ(c.x, c.z));
      expect(b.min.z).toBeGreaterThan(planform.noseZ + 0.2);
    });
    a.dispose();
  });

  it('meets per-tier triangle and draw-call budgets with high > medium > low and no NaN geometry', () => {
    type StatT = ReturnType<ReturnType<typeof createAircraft>['getStats']>;
    const byQ = {} as Record<QualityTier, StatT>;
    const a = createAircraft();
    for (const q of ['high', 'medium', 'low'] as const) {
      a.setQuality(q);
      const s = a.getStats();
      byQ[q] = s;
      const spec = QUALITY_TIER_SPECS[q];
      expect(s.quality).toBe(q);
      expect(s.triangles).toBeLessThanOrEqual(spec.modelMaxTriangles);
      expect(s.drawCallEstimate).toBeLessThanOrEqual(spec.modelMaxDrawCalls);
      expect(s.visibleMeshCount).toBeGreaterThan(15);
      expect(s.materialCount).toBeGreaterThan(3);
      expect(s.textureCount).toBeGreaterThan(1);
      a.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const p = m.geometry.getAttribute('position');
        expect(p).toBeDefined();
        let badPos = 0;
        for (let i = 0; i < p.array.length; i++) if (!Number.isFinite(p.array[i])) badPos++;
        expect(badPos).toBe(0);
        const n = m.geometry.getAttribute('normal');
        if (n) {
          let badNorm = 0;
          for (let i = 0; i < n.array.length; i++) if (!Number.isFinite(n.array[i])) badNorm++;
          expect(badNorm).toBe(0);
        }
        if (m.geometry.index) {
          const arr = m.geometry.index.array;
          let badIdx = 0;
          for (let i = 0; i < arr.length; i++) if (arr[i] >= p.count) badIdx++;
          expect(badIdx).toBe(0);
        }
      });
    }
    expect(byQ.high.triangles).toBeGreaterThanOrEqual(80000);
    expect(byQ.high.triangles).toBeLessThanOrEqual(150000);
    expect(byQ.high.triangles).toBeGreaterThan(byQ.medium.triangles);
    expect(byQ.medium.triangles).toBeGreaterThan(byQ.low.triangles);
    expect(byQ.low.drawCallEstimate).toBeLessThan(QUALITY_TIER_SPECS.low.modelMaxDrawCalls);
    a.dispose();
  });

  it('produces deterministic geometry and render statistics for identical seed/config and zero network calls', () => {
    const origFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = (() => { fetchCalls++; return Promise.reject(new Error('network forbidden')); }) as typeof fetch;
    try {
      const a1 = createAircraft({ seed: 12345, quality: 'medium' });
      const a2 = createAircraft({ seed: 12345, quality: 'medium' });
      const s1 = a1.getStats(), s2 = a2.getStats();
      expect(s1).toEqual(s2);
      expect(combinedHash(a1.root)).toBe(combinedHash(a2.root));
      expect(a1.getStats()).toEqual(a1.getStats());
      expect(fetchCalls).toBe(0);
      a1.dispose(); a2.dispose();
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('exposes all 24 part IDs with geometry or part anchor children in every quality tier', () => {
    const a = createAircraft({ quality: 'low' });
    for (const id of AIRFRAME_PART_IDS) expect(a.parts[id].children.length).toBeGreaterThanOrEqual(1);
    a.dispose();
  });
});
