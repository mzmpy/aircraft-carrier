import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AIRFLOW_RIBBON_SEGMENTS, createEnvironment, ENV_VISUAL_TUNING, TERRAIN_PROCEDURAL_LABEL, TERRAIN_TIERS,
} from '../../src/environment/index';
import type { EnvironmentHandle, QualityTier } from '../../src/shared/contracts';
import { QUALITY_TIER_SPECS } from '../../src/shared/contracts';
import { makeInput, mockRenderer } from './helpers/envFixtures';

const handles: EnvironmentHandle[] = [];
afterEach(() => {
  for (const h of handles.splice(0)) h.dispose();
});

function makeEnv(quality: QualityTier = 'high', seed = 20251028) {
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

function terrainMaterials(root: THREE.Object3D): THREE.ShaderMaterial[] {
  const mats: THREE.ShaderMaterial[] = [];
  root.traverse((o) => {
    if (o.name.startsWith('env-terrain-ring-')) {
      mats.push((o as THREE.Mesh).material as THREE.ShaderMaterial);
    }
  });
  return mats;
}

describe('natural environment rendering — coordinates and contract invariants', () => {
  it('shares one world-origin uniform across terrain/water without per-frame vector allocation', () => {
    const { handle } = makeEnv('high');
    const ocean = findMesh(handle.root, 'env-ocean-disc');
    const oceanMat = ocean.material as THREE.ShaderMaterial;
    const mats = terrainMaterials(handle.root);
    expect(mats.length).toBe(4);

    const originVec = mats[0].uniforms.uRenderOrigin.value as THREE.Vector3;
    for (const m of mats) expect(m.uniforms.uRenderOrigin.value).toBe(originVec);
    expect(oceanMat.uniforms.uRenderOrigin.value).toBe(originVec);

    handle.update(makeInput({
      cameraWorld: { x: 23000, y: 1800, z: -9000 },
      origin: { x: 20000, y: 0, z: -12000 },
    }));
    expect(originVec.toArray()).toEqual([20000, 0, -12000]);

    // World-space shaders use true world position (vWorldPos / wxz) for cut squares and shadows.
    for (const m of mats) {
      expect(m.fragmentShader).toContain('abs(vWorldPos.x - uCutCenter.x)');
      expect(m.fragmentShader).toContain('(wxz - uShadowCenter)');
    }
    expect(oceanMat.fragmentShader).toContain('vWorldPos');
    expect(oceanMat.vertexShader).toContain('vWorldPos = wp.xyz + uRenderOrigin');

    // Another rebase mutates the same Vector3 in place (zero per-frame GC object churn).
    handle.update(makeInput({
      cameraWorld: { x: 30500, y: 2200, z: 11000 },
      origin: { x: 30000, y: 0, z: 10000 },
    }));
    expect(mats[0].uniforms.uRenderOrigin.value).toBe(originVec);
    expect(originVec.toArray()).toEqual([30000, 0, 10000]);
    expect(handle.getStats().terrainIsProceduralLabel).toBe(TERRAIN_PROCEDURAL_LABEL);
  });

  it('keeps ocean geometry, draw-call and triangle budgets unchanged while wiring water optics', () => {
    for (const q of ['high', 'medium', 'low'] as QualityTier[]) {
      const { handle } = makeEnv(q, 424242);
      const stats = handle.getStats();
      const spec = QUALITY_TIER_SPECS[q];
      expect(stats.drawCallEstimate).toBeLessThanOrEqual(spec.envMaxDrawCalls);
      expect(stats.triangles).toBeLessThanOrEqual(spec.envMaxTriangles);
      // Exact non-cloud geometry accounting: geometry rings were not subdivided or enlarged.
      const terrainTris = TERRAIN_TIERS[q].rings.reduce(
        (sum, r, idx) => sum + r.cells * r.cells * 2 + (r.skirtM > 0 ? 8 * r.cells : 0), 0,
      );
      const dome = findMesh(handle.root, 'env-sky-dome').geometry;
      const domeTris = dome.index!.count / 3;
      expect(stats.triangles).toBe(
        terrainTris + 64 + domeTris + stats.cloudBillboards * 2 + stats.airflowStreaks * AIRFLOW_RIBBON_SEGMENTS * 2,
      );

      const ocean = findMesh(handle.root, 'env-ocean-disc');
      const mat = ocean.material as THREE.ShaderMaterial;
      expect(mat.transparent).toBe(false);
      expect(mat.depthWrite).toBe(true);
      expect(mat.uniforms.uSeed.value).toBe(424242);
      expect(ocean.geometry.getAttribute('position').count).toBe(66); // 64-segment CircleGeometry: centre + 65 ring (closed seam)
      expect(ocean.geometry.index!.count / 3).toBe(64);
      expect(ocean.position.y).toBe(0);

      const absorption = mat.uniforms.uAbsorption.value as THREE.Vector3;
      // Red light is absorbed faster than green, and green faster than blue in coastal water.
      expect(absorption.x).toBeGreaterThan(absorption.y);
      expect(absorption.y).toBeGreaterThan(absorption.z);
      expect(mat.uniforms.uRefractionStrength.value).toBeGreaterThan(0);
      expect(mat.uniforms.uShadowMap.value).toBeTruthy();
    }
  });

  it('drives water cloud reflections, cloud shadows and wind-driven wave scale from update input', () => {
    const { handle } = makeEnv('high');
    const mat = (findMesh(handle.root, 'env-ocean-disc').material) as THREE.ShaderMaterial;
    const terrainMat = terrainMaterials(handle.root)[0];

    handle.update(makeInput({ flags: { clouds: true, cloudShadows: true, airflow: false } }));
    expect(mat.uniforms.uCloudsVisible.value).toBe(1);
    expect(terrainMat.uniforms.uCloudShadowStrength.value).toBe(1);

    handle.update(makeInput({ flags: { clouds: false, cloudShadows: false, airflow: false } }));
    expect(mat.uniforms.uCloudsVisible.value).toBe(0);
    expect(terrainMat.uniforms.uCloudShadowStrength.value).toBe(0);

    handle.update(makeInput({
      wind: { velocityWorldMps: { x: 28, y: 0, z: 18 }, gustVelocityWorldMps: { x: 0, y: 0, z: 0 }, turbulenceIntensity: 0 },
    }));
    const windyScale = mat.uniforms.uWaveSlopeScale.value as number;
    handle.update(makeInput({
      wind: { velocityWorldMps: { x: 0, y: 0, z: 0 }, gustVelocityWorldMps: { x: 0, y: 0, z: 0 }, turbulenceIntensity: 0 },
    }));
    const calmScale = mat.uniforms.uWaveSlopeScale.value as number;
    expect(windyScale).toBeGreaterThan(calmScale);
  });
});

describe('natural clouds and visual tuning parameters', () => {
  it('uses non-rotating world-up cloud instances, per-instance density and one volume field pass', () => {
    const { handle } = makeEnv('high');
    const names = ['env-cloud-layer-low', 'env-cloud-layer-mid', 'env-cloud-layer-high'];
    for (const name of names) {
      const im = handle.root.getObjectByName(name) as THREE.InstancedMesh;
      expect(im).toBeTruthy();
      expect(im.count).toBeGreaterThan(0);
      const mat = im.material as THREE.ShaderMaterial;
      expect(mat.transparent).toBe(true);
      expect(mat.depthWrite).toBe(false);
      expect(mat.blending).toBe(THREE.NormalBlending);
      expect(mat.vertexShader).toContain('viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)');
      // Exactly one definition + one call: no second noise field evaluation per shaded pixel.
      const fsMatches = mat.fragmentShader.match(/cloudVolume\(/g) ?? [];
      expect(fsMatches.length).toBe(2);

      const density = im.geometry.getAttribute('aDensity');
      expect(density).toBeTruthy();
      expect(density.itemSize).toBe(1);
      for (let i = 0; i < im.count; i += 1) {
        const d = density.getX(i);
        expect(d).toBeGreaterThan(0);
        expect(d).toBeLessThanOrEqual(1);
        const e = im.instanceMatrix.array as Float32Array;
        const o = i * 16;
        // Pure diagonal scale + translation: no per-seed pinwheel rotation in the basis.
        expect(e[o + 1]).toBe(0);
        expect(e[o + 4]).toBe(0);
        expect(e[o + 2]).toBe(0);
        expect(e[o + 6]).toBe(0);
        expect(e[o]).toBeGreaterThan(0);
        expect(e[o + 5]).toBeGreaterThan(0);
      }
    }
  });

  it('keeps quality-tier layer counts and cloud-shadow switches unchanged', () => {
    for (const q of ['high', 'medium', 'low'] as QualityTier[]) {
      const { handle } = makeEnv(q);
      const s = handle.getStats();
      expect(s.cloudLayers).toBe(q === 'low' ? 2 : 3);
      expect(s.quality).toBe(q);
      const oceanMat = (findMesh(handle.root, 'env-ocean-disc').material) as THREE.ShaderMaterial;
      expect(oceanMat.uniforms.uDetailScale.value).toBe(QUALITY_TIER_SPECS[q].cloudDetailScale);
    }
  });

  it('exposes finite tuning defaults and applies edited defaults when constructing an environment', () => {
    const t = ENV_VISUAL_TUNING;
    for (const v of [
      t.terrain.bumpStrength, t.terrain.crackCellM, t.terrain.wetShoreBandM,
      t.water.waveSlopeScale, t.water.foamDepthM, t.water.glintRoughness,
      t.clouds.selfShadowStrength, t.clouds.silverLining,
    ]) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThan(0);
    }

    const previous = t.water.foamDepthM;
    try {
      t.water.foamDepthM = 11.25;
      const { handle } = makeEnv('medium');
      const mat = (findMesh(handle.root, 'env-ocean-disc').material) as THREE.ShaderMaterial;
      expect(mat.uniforms.uFoamDepthM.value).toBe(11.25);
    } finally {
      t.water.foamDepthM = previous;
    }
  });
});
