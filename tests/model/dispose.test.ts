import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createAircraft } from '../../src/model';
import { AIRFRAME_PART_IDS, DEFAULT_AIRCRAFT_VISUAL, SURFACE_IDS } from '../../src/shared/contracts';

afterEach(() => { vi.restoreAllMocks(); });

function collectGeometries(root: THREE.Object3D, into = new Set<THREE.BufferGeometry>()): Set<THREE.BufferGeometry> {
  root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) into.add(m.geometry); });
  return into;
}

function collectMaterials(root: THREE.Object3D, into = new Set<THREE.Material>()): Set<THREE.Material> {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      const ms = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of ms) into.add(mat);
    }
  });
  return into;
}

describe('LOD quality switching, evidence lens, finish and disposal', () => {
  it('preserves every handle identity and current visual state across setQuality', () => {
    const a = createAircraft({ quality: 'high' });
    const root0 = a.root;
    const anchors0 = Object.values(a.anchors);
    const partAnchors0 = Object.values(a.partAnchors);
    const parts0 = AIRFRAME_PART_IDS.map((id) => a.parts[id]);
    const surfaces0 = SURFACE_IDS.map((id) => a.surfaces[id]);
    const nozzles0 = [...a.nozzles];
    a.setSurfaceDeflection('elv-l-2', 19);
    a.setGearPosition(0.25);
    a.setCanopyOpen(0.4);
    const disposeSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');

    for (const tier of ['medium', 'low', 'high'] as const) {
      a.setQuality(tier);
      expect(a.quality).toBe(tier);
      expect(a.root).toBe(root0);
      Object.values(a.anchors).forEach((o, i) => expect(o).toBe(anchors0[i]));
      Object.values(a.partAnchors).forEach((o, i) => expect(o).toBe(partAnchors0[i]));
      AIRFRAME_PART_IDS.forEach((id, i) => expect(a.parts[id]).toBe(parts0[i]));
      SURFACE_IDS.forEach((id, i) => expect(a.surfaces[id]).toBe(surfaces0[i]));
      nozzles0.forEach((n, i) => expect(a.nozzles[i]).toBe(n));
      // Visual state reapplied synchronously on rebuilt LOD meshes.
      expect(a.getVisualState().surfacesDeg['elv-l-2']).toBe(19);
      expect(a.getVisualState().gearPosition01).toBe(0.25);
      expect(a.getVisualState().canopyOpen01).toBeCloseTo(0.4, 6);
      // Currently attached geometries must never be disposed or share emptyGeometry when visible.
      const disposedSet = new Set(disposeSpy.mock.contexts);
      const live = collectGeometries(a.root);
      for (const g of live) expect(disposedSet.has(g)).toBe(false);
      a.root.traverseVisible((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) expect(m.geometry.getAttribute('position').count).toBeGreaterThan(0);
      });
    }
    a.dispose();
  });

  it('Evidence Lens tints by grade with prebuilt cache and restores exact original materials/values', () => {
    const a = createAircraft();
    const origPairs = new Map<THREE.Mesh, THREE.Material>();
    a.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && !Array.isArray(m.material)) origPairs.set(m, m.material);
    });
    a.setEvidenceOverlay('grade');
    const gradeMaterials = collectMaterials(a.root);
    const emissiveColors = new Set<string>();
    for (const mat of gradeMaterials) {
      const std = mat as THREE.MeshStandardMaterial;
      if (std.emissive && std.emissiveIntensity > 0.2) emissiveColors.add(std.emissive.getHexString());
    }
    expect(emissiveColors.size).toBeGreaterThanOrEqual(2); // A and C provenance grades differ
    a.setEvidenceOverlay('off');
    for (const [mesh, mat] of origPairs) {
      expect(mesh.material).toBe(mat);
      const std = mat as THREE.MeshStandardMaterial;
      if ('emissive' in std && std.emissive) expect(std.emissiveIntensity).not.toBeNaN();
    }
    // Repeated toggle cycles allocate no unbounded duplicate materials (cache reuse).
    a.setEvidenceOverlay('grade');
    const after2 = collectMaterials(a.root);
    a.setEvidenceOverlay('off');
    a.setEvidenceOverlay('grade');
    expect(collectMaterials(a.root).size).toBe(after2.size);
    a.setEvidenceOverlay('off');
    a.dispose();
  });

  it('switches finish variant and wireframe without geometry rebuild and restores cleanly', () => {
    const a = createAircraft();
    const radomeMesh = a.root.getObjectByName('radome-conformal-skin') as THREE.Mesh;
    const geomBefore = radomeMesh.geometry;
    const radomeMat = radomeMesh.material as THREE.MeshStandardMaterial;
    const baseHex = radomeMat.color.getHexString();
    a.setFinishVariant('conformal-study');
    expect(radomeMat.color.getHexString()).not.toBe(baseHex);
    expect(radomeMesh.geometry).toBe(geomBefore); // material-only change
    a.setFinishVariant('p2-baseline');
    expect(radomeMat.color.getHexString()).toBe(baseHex);
    const skinMats: THREE.MeshStandardMaterial[] = [];
    a.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.name.startsWith('surface_')) skinMats.push(m.material as THREE.MeshStandardMaterial); });
    a.setWireframe(true);
    for (const m of skinMats) expect(m.wireframe).toBe(true);
    a.setWireframe(false);
    for (const m of skinMats) expect(m.wireframe).toBe(false);
    a.dispose();
  });

  it('dispose is idempotent, detaches root and disposes every geometry/material/texture exactly once', () => {
    const gSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const mSpy = vi.spyOn(THREE.Material.prototype, 'dispose');
    const tSpy = vi.spyOn(THREE.Texture.prototype, 'dispose');
    const parent = new THREE.Scene();
    const a = createAircraft();
    parent.add(a.root);
    // Exercise tier changes and overlay so rebuilt & overlay resources are in play.
    a.setQuality('medium'); a.setQuality('high'); a.setQuality('low'); a.setQuality('high');
    a.setEvidenceOverlay('grade');
    const matsUnion = collectMaterials(a.root);
    a.setEvidenceOverlay('off');
    collectMaterials(a.root, matsUnion);
    const geoms = collectGeometries(a.root);
    const texSet = new Set<THREE.Texture>();
    for (const mat of matsUnion) {
      const rec = mat as unknown as Record<string, unknown>;
      for (const key of ['map', 'normalMap', 'roughnessMap']) {
        const t = rec[key] as THREE.Texture | undefined;
        if (t) texSet.add(t);
      }
    }
    expect(texSet.size).toBeGreaterThanOrEqual(4);
    a.dispose();
    expect(parent.children).not.toContain(a.root);
    expect(rootParentNull(a.root)).toBe(true);
    const gCalls = gSpy.mock.contexts.length, mCalls = mSpy.mock.contexts.length, tCalls = tSpy.mock.contexts.length;
    for (const g of geoms) expect(gSpy.mock.contexts.filter((c) => c === g)).toHaveLength(1);
    for (const m of matsUnion) expect(mSpy.mock.contexts.filter((c) => c === m)).toHaveLength(1);
    for (const t of texSet) expect(tSpy.mock.contexts.filter((c) => c === t)).toHaveLength(1);
    // Idempotency: second dispose performs no extra releases and never throws.
    expect(() => { a.dispose(); a.applyVisualState(structuredClone(DEFAULT_AIRCRAFT_VISUAL)); }).not.toThrow();
    expect(gSpy.mock.contexts.length).toBe(gCalls);
    expect(mSpy.mock.contexts.length).toBe(mCalls);
    expect(tSpy.mock.contexts.length).toBe(tCalls);
  });

  it('repeated create/dispose (20x) with LOD switches leaks zero GPU resources in dispose tracking', () => {
    const gSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const mSpy = vi.spyOn(THREE.Material.prototype, 'dispose');
    const allGeoms = new Set<THREE.BufferGeometry>(), allMats = new Set<THREE.Material>();
    for (let i = 0; i < 20; i++) {
      const a = createAircraft({ quality: i % 2 === 0 ? 'high' : 'low' });
      collectGeometries(a.root, allGeoms);
      a.setQuality('medium');
      a.setEvidenceOverlay('grade');
      collectMaterials(a.root, allMats);
      a.setEvidenceOverlay('off');
      collectGeometries(a.root, allGeoms);
      collectMaterials(a.root, allMats);
      a.dispose();
    }
    for (const g of allGeoms) expect(gSpy.mock.contexts.filter((c) => c === g)).toHaveLength(1);
    for (const m of allMats) expect(mSpy.mock.contexts.filter((c) => c === m)).toHaveLength(1);
  });

  it('rejects non-P2 variants and isolates config objects between instances', () => {
    expect(() => createAircraft({ config: { variant: 'P1' as never } })).toThrow('Only P2 variant is supported');
    const a = createAircraft(), b = createAircraft();
    (a.config.geometry as { wingspanM: number }).wingspanM = 999;
    expect(b.config.geometry.wingspanM).toBe(19.812);
    a.dispose(); b.dispose();
  });
});

function rootParentNull(root: THREE.Object3D): boolean { return root.parent === null; }