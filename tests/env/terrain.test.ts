import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createEnvironment, curvatureDropM, TERRAIN_PROCEDURAL_LABEL, TERRAIN_TIERS,
} from '../../src/environment/index';
import type { EnvironmentHandle, QualityTier } from '../../src/shared/contracts';
import { DEFAULT_SEED, QUALITY_TIER_SPECS, WATER_LEVEL_M } from '../../src/shared/contracts';
import { sampleTerrainHeightM } from '../../src/shared/terrain';
import { makeInput, mockRenderer } from './helpers/envFixtures';

const handles: EnvironmentHandle[] = [];
afterEach(() => {
  for (const h of handles.splice(0)) h.dispose();
});

function makeEnv(quality: QualityTier = 'high', seed = DEFAULT_SEED) {
  const scene = new THREE.Scene();
  const handle = createEnvironment({ scene, renderer: mockRenderer(), quality, seed });
  handles.push(handle);
  return { scene, handle };
}

function findMesh(root: THREE.Object3D, name: string): THREE.Mesh {
  const m = root.getObjectByName(name) as THREE.Mesh | undefined;
  if (!m) throw new Error('mesh not found: ' + name);
  return m;
}

describe('sampleGroundHeightM — exact shared height field', () => {
  it('equals sampleTerrainHeightM(x, z, seed) exactly for a grid of points', () => {
    const seed = 424242;
    const { handle } = makeEnv('high', seed);
    const pts = [
      [0, 0], [1234.5, -987.25], [8000, 8000], [9000, 0], [12000, 0], [30000, -15000],
      [45000, 0], [-22000, 33000], [123456, -98765], [-70000, 50000],
    ];
    for (const [x, z] of pts) {
      expect(handle.sampleGroundHeightM(x, z)).toBe(sampleTerrainHeightM(x, z, seed));
    }
    // default seed is the contract seed
    const { handle: h2 } = makeEnv('medium');
    expect(h2.sampleGroundHeightM(5000, 5000)).toBe(sampleTerrainHeightM(5000, 5000, DEFAULT_SEED));
  });

  it('keeps the dry lake flat at 40 m, the sea basin below zero and mountains high', () => {
    for (const [x, z] of [[0, 0], [6000, 0], [-6000, 6000], [0, -9000]]) {
      expect(sampleTerrainHeightM(x, z, DEFAULT_SEED)).toBe(40);
    }
    expect(sampleTerrainHeightM(45000, 0, DEFAULT_SEED)).toBeLessThan(-100);
    expect(sampleTerrainHeightM(45000, 0, DEFAULT_SEED)).toBeLessThan(WATER_LEVEL_M);
    let maxH = -Infinity;
    let minH = Infinity;
    for (let x = -90000; x <= 90000; x += 3000) {
      for (let z = -90000; z <= 90000; z += 3000) {
        const h = sampleTerrainHeightM(x, z, DEFAULT_SEED);
        if (h > maxH) maxH = h;
        if (h < minH) minH = h;
      }
    }
    expect(maxH).toBeGreaterThan(1500);
    expect(minH).toBeLessThan(-100);
  });

  it('is deterministic across environment instances', () => {
    const a = makeEnv('low', 777).handle;
    const b = makeEnv('high', 777).handle;
    for (const [x, z] of [[1, 2], [33333, -22222], [-51000, 17000]]) {
      expect(a.sampleGroundHeightM(x, z)).toBe(b.sampleGroundHeightM(x, z));
    }
  });
});

describe('terrain rings — coverage, resolution and world alignment', () => {
  it('covers the visible world for every tier with tier-specific triangle budgets', () => {
    const results: Record<string, { triangles: number; drawCalls: number }> = {};
    for (const q of ['high', 'medium', 'low'] as QualityTier[]) {
      const spec = TERRAIN_TIERS[q];
      expect(spec.rings.length).toBe(4);
      // Ring centres snap to their own spacing; worst-case coverage around the camera:
      const snapOffset = spec.rings.map((r) => r.spacingM * Math.SQRT1_2);
      for (let i = 0; i < spec.rings.length; i += 1) {
        const r = spec.rings[i];
        const half = (r.cells * r.spacingM) / 2;
        expect(half - snapOffset[i]).toBeGreaterThan(i === 0 ? 8000 : i === spec.rings.length - 1 ? 60000 : 12000);
        if (i > 0) {
          // Outer rings must be coarser than inner rings.
          expect(r.spacingM).toBeGreaterThan(spec.rings[i - 1].spacingM);
        }
      }
      const { handle } = makeEnv(q);
      const s = handle.getStats();
      const tierSpec = QUALITY_TIER_SPECS[q];
      expect(s.triangles).toBeLessThanOrEqual(tierSpec.envMaxTriangles);
      expect(s.drawCallEstimate).toBeLessThanOrEqual(tierSpec.envMaxDrawCalls);
      results[q] = { triangles: s.triangles, drawCalls: s.drawCallEstimate };
    }
    expect(results.high.triangles).toBeGreaterThan(results.medium.triangles);
    expect(results.medium.triangles).toBeGreaterThan(results.low.triangles);
    expect(results.high.triangles / results.low.triangles).toBeGreaterThan(1.6);
  });

  it('samples every ring vertex from the shared height field (ring 0 exact, outer rings with curvature drop)', () => {
    const { handle } = makeEnv('high');
    // --- ring 0 ---
    const ring0 = findMesh(handle.root, 'env-terrain-ring-0');
    expect(ring0.frustumCulled).toBe(false);
    const p0 = ring0.geometry.getAttribute('position') as THREE.BufferAttribute;
    const n0 = ring0.geometry.getAttribute('normal') as THREE.BufferAttribute;
    expect(p0.count).toBe(161 * 161 + 8 * 160);
    expect(n0.count).toBe(p0.count);
    for (const k of [0, 17, 161 * 80 + 80, 5000, 25920]) {
      const wx = ring0.position.x + p0.getX(k);
      const wz = ring0.position.z + p0.getZ(k);
      const expected = sampleTerrainHeightM(wx, wz, DEFAULT_SEED);
      expect(p0.getY(k)).toBe(Math.fround(expected));
    }
    // normals are unit length and point up-ish
    for (const k of [0, 100, 25920]) {
      const len = Math.hypot(n0.getX(k), n0.getY(k), n0.getZ(k));
      expect(len).toBeCloseTo(1, 4);
      expect(n0.getY(k)).toBeGreaterThan(0);
    }

    // --- ring 2 (has curvature drop) ---
    const ring2 = findMesh(handle.root, 'env-terrain-ring-2');
    const p2 = ring2.geometry.getAttribute('position') as THREE.BufferAttribute;
    const N2 = TERRAIN_TIERS.high.rings[2].cells;
    const W2 = N2 + 1;
    const corner = W2 * W2 - 1;
    const wx = ring2.position.x + p2.getX(corner);
    const wz = ring2.position.z + p2.getZ(corner);
    const base = sampleTerrainHeightM(wx, wz, DEFAULT_SEED);
    const drop = curvatureDropM(Math.hypot(wx - ring2.position.x, wz - ring2.position.z));
    expect(drop).toBeGreaterThan(100);
    expect(p2.getY(corner)).toBeCloseTo(base - drop, 1);
    // Near the centre of the ring there is no drop at all.
    const mid = (W2 * W2 - 1) / 2 - 0.5;
    const midK = Math.floor(mid);
    const mwx = ring2.position.x + p2.getX(midK);
    const mwz = ring2.position.z + p2.getZ(midK);
    const mdrop = curvatureDropM(Math.hypot(mwx - ring2.position.x, mwz - ring2.position.z));
    expect(mdrop).toBe(0);
    expect(p2.getY(midK)).toBeCloseTo(sampleTerrainHeightM(mwx, mwz, DEFAULT_SEED), 1);
  });

  it('cuts outer rings inside the finer ring and never lets two LODs z-fight in the open', () => {
    const { handle } = makeEnv('high');
    const ring0 = findMesh(handle.root, 'env-terrain-ring-0');
    const ring1 = findMesh(handle.root, 'env-terrain-ring-1');
    const mat0 = ring0.material as THREE.ShaderMaterial;
    const mat1 = ring1.material as THREE.ShaderMaterial;
    expect(mat0.uniforms.uCutHalf.value).toBeLessThan(0);
    expect(mat1.uniforms.uCutHalf.value).toBeGreaterThan(5000);
    // The cut square is centred on the finer ring and slightly smaller than its extent.
    expect(mat1.uniforms.uCutCenter.value.x).toBeCloseTo(ring0.position.x, 6);
    expect(mat1.uniforms.uCutCenter.value.y).toBeCloseTo(ring0.position.z, 6);
    expect(mat1.uniforms.uCutHalf.value).toBeLessThan(8800);
    // All terrain materials push outer rings back in depth and use polygon offset + skirts.
    for (const m of [mat0, mat1]) {
      expect(m.polygonOffset).toBe(true);
      expect(m.depthWrite).toBe(true);
      expect(m.uniforms.uShadowMap.value).toBeTruthy();
    }
    // ring 0 has a skirt (more vertices than the bare grid)
    const p0 = ring0.geometry.getAttribute('position') as THREE.BufferAttribute;
    expect(p0.count).toBeGreaterThan(161 * 161);
  });

  it('re-centres rings on the camera and keeps world-space heights after moving/rebase', () => {
    const { handle } = makeEnv('high');
    const cam = new THREE.PerspectiveCamera(50, 1.6, 0.5, 160000);
    const origin = { x: 20000, y: 0, z: -12000 };
    const cameraWorld = { x: 23000, y: 2500, z: -9000 };
    cam.position.set(cameraWorld.x - origin.x, cameraWorld.y, cameraWorld.z - origin.z);
    handle.update(makeInput({ camera: cam, cameraWorld, origin, aircraftWorld: { x: 23100, y: 2400, z: -9000 }, quality: 'high', timeSimS: 1 }));
    const ring0 = findMesh(handle.root, 'env-terrain-ring-0');
    const s0 = TERRAIN_TIERS.high.rings[0].spacingM;
    expect(ring0.position.x).toBe(Math.round(cameraWorld.x / s0) * s0 - origin.x);
    expect(ring0.position.z).toBe(Math.round(cameraWorld.z / s0) * s0 - origin.z);
    const p0 = ring0.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (const k of [0, 4321, 25920]) {
      const wx = ring0.position.x + p0.getX(k) + origin.x;
      const wz = ring0.position.z + p0.getZ(k) + origin.z;
      expect(p0.getY(k)).toBe(Math.fround(sampleTerrainHeightM(wx, wz, DEFAULT_SEED)));
    }
    // Moving by one cell shifts the inner grid without rebuilding its geometry object.
    const geoBefore = ring0.geometry;
    const cameraWorld2 = { x: cameraWorld.x + s0, y: 2500, z: cameraWorld.z };
    cam.position.set(cameraWorld2.x - origin.x, cameraWorld2.y, cameraWorld2.z - origin.z);
    handle.update(makeInput({ camera: cam, cameraWorld: cameraWorld2, origin, aircraftWorld: { x: 23100, y: 2400, z: -9000 }, timeSimS: 1.02 }));
    expect(ring0.geometry).toBe(geoBefore);
    const p0b = ring0.geometry.getAttribute('position') as THREE.BufferAttribute;
    expect(ring0.position.x).toBe(Math.round(cameraWorld2.x / s0) * s0 - origin.x);
    for (const k of [0, 777, 25920]) {
      const wx = ring0.position.x + p0b.getX(k) + origin.x;
      const wz = ring0.position.z + p0b.getZ(k) + origin.z;
      expect(p0b.getY(k)).toBe(Math.fround(sampleTerrainHeightM(wx, wz, DEFAULT_SEED)));
    }
  });

  it('exposes the procedural, non-georeferenced terrain label and an ocean disc at y = 0', () => {
    const { handle } = makeEnv('medium');
    expect(handle.getStats().terrainIsProceduralLabel).toBe(TERRAIN_PROCEDURAL_LABEL);
    expect(TERRAIN_PROCEDURAL_LABEL).toBe('程序化地形 · 非真实地理');
    const ocean = findMesh(handle.root, 'env-ocean-disc');
    expect(ocean.position.y).toBe(0);
    expect(ocean.position.x).toBe(0);
    expect(ocean.position.z).toBe(900);
    const p = ocean.geometry.getAttribute('position') as THREE.BufferAttribute;
    let maxR = 0;
    for (let i = 0; i < p.count; i += 1) maxR = Math.max(maxR, Math.hypot(p.getX(i), p.getZ(i)));
    expect(maxR).toBeCloseTo(130000, 0);
    expect(WATER_LEVEL_M).toBe(0);
  });
});
