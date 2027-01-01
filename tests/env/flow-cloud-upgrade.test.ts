import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AIRFLOW_RIBBON_SEGMENTS, CLOUD_LAYERS, createEnvironment,
} from '../../src/environment/index';
import type { EnvironmentHandle, QualityTier } from '../../src/shared/contracts';
import { QUALITY_TIER_SPECS } from '../../src/shared/contracts';
import { makeInput, mockRenderer } from './helpers/envFixtures';

const handles: EnvironmentHandle[] = [];
afterEach(() => { for (const h of handles.splice(0)) h.dispose(); });

function makeEnv(quality: QualityTier = 'high') {
  const handle = createEnvironment({ scene: new THREE.Scene(), renderer: mockRenderer(), quality, seed: 20251028 });
  handles.push(handle);
  return handle;
}

describe('airflow ribbon field', () => {
  it('renders one instanced ribbon strip per active streak with curved flow-field shader', () => {
    const handle = makeEnv('high');
    const mesh = handle.root.getObjectByName('env-airflow-streaks') as THREE.Mesh;
    expect(mesh).toBeTruthy();
    const geo = mesh.geometry as THREE.InstancedBufferGeometry;
    expect(geo.isInstancedBufferGeometry).toBe(true);
    expect(geo.instanceCount).toBe(QUALITY_TIER_SPECS.high.airflowStreaks);
    expect(geo.getAttribute('position').count).toBe((AIRFLOW_RIBBON_SEGMENTS + 1) * 2);
    expect(geo.getIndex()!.count).toBe(AIRFLOW_RIBBON_SEGMENTS * 6);
    const seeds = geo.getAttribute('aSeed') as THREE.InstancedBufferAttribute;
    expect(seeds.itemSize).toBe(4);
    expect(seeds.count).toBe(1600);
    const kinds = geo.getAttribute('aKind') as THREE.InstancedBufferAttribute;
    expect(kinds.count).toBe(1600);
    const hist = [0, 0, 0];
    for (let i = 0; i < 1600; i += 1) hist[Math.round(kinds.getX(i))] += 1;
    // 6 laminar streamlines, 3 wing-tip vortex filaments, 1 wake-eddy tracer out of every 10.
    expect(hist).toEqual([960, 480, 160]);
    const mat = mesh.material as THREE.ShaderMaterial;
    expect(mat.vertexShader).toContain('airflowCenter');
    expect(mat.vertexShader).toContain('attribute float aKind');
    expect(mat.vertexShader).toContain('float theta = sideCore * wakeAmt * vortexGain');
    expect(mat.vertexShader).toContain('uTurbulence');
    expect(mat.vertexShader).toContain('float isVortex = step(0.5, aKind)');
    expect(mat.uniforms.uFlow.value).toBeInstanceOf(THREE.Vector3);
    expect(mat.transparent).toBe(true);
    expect(mat.depthWrite).toBe(false);
    expect(mat.blending).toBe(THREE.NormalBlending);
  });

  it('tracks tier streak and instance budgets and updates flow uniforms from the wind sample', () => {
    for (const q of ['high', 'medium', 'low'] as QualityTier[]) {
      const handle = makeEnv(q);
      const mesh = handle.root.getObjectByName('env-airflow-streaks') as THREE.Mesh;
      const geo = mesh.geometry as THREE.InstancedBufferGeometry;
      const mat = mesh.material as THREE.ShaderMaterial;
      expect(geo.instanceCount).toBe(QUALITY_TIER_SPECS[q].airflowStreaks);
      const kinds = geo.getAttribute('aKind') as THREE.InstancedBufferAttribute;
      let vortexCount = 0;
      for (let i = 0; i < geo.instanceCount; i += 1) if (kinds.getX(i) === 1) vortexCount += 1;
      expect(vortexCount).toBe(Math.round(geo.instanceCount * 0.3));
      handle.update(makeInput({
        quality: q, velocityAir: { x: 5, y: 2, z: -260 },
        wind: { velocityWorldMps: { x: 10, y: 0, z: -6 }, gustVelocityWorldMps: { x: 3, y: -1, z: 2 }, turbulenceIntensity: 0.4 },
      }));
      expect((mat.uniforms.uFlow.value as THREE.Vector3).toArray()).toEqual([-2, -3, 262]);
      expect(mat.uniforms.uTurbulence.value).toBe(0.4);
      expect(Number.isFinite(mat.uniforms.uTurbEnergy.value)).toBe(true);
      expect(mat.uniforms.uConveyor.value).toBeGreaterThan(0);
      handle.update(makeInput({ quality: q, flags: { airflow: false } }));
      expect(geo.instanceCount).toBe(0);
      expect(mesh.visible).toBe(false);
      const withoutAirflow = handle.getStats().triangles;
      expect(withoutAirflow).toBeLessThanOrEqual(QUALITY_TIER_SPECS[q].envMaxTriangles);
      expect((mesh.material as THREE.ShaderMaterial).vertexShader).toContain('airflowCenter');
    }
  });
});

describe('cloud puff distribution and shading upgrades', () => {
  it('uses more, smaller puffs and keeps density/scale attributes finite on every tier', () => {
    expect(CLOUD_LAYERS[0].puffs).toBeGreaterThanOrEqual(12);
    expect(CLOUD_LAYERS[1].puffs).toBeGreaterThanOrEqual(8);
    for (const q of ['high', 'medium', 'low'] as QualityTier[]) {
      const handle = makeEnv(q);
      const counts = handle.getStats();
      expect(counts.cloudBillboards).toBeLessThan(2500);
      expect(counts.cloudBillboards).toBeGreaterThan(100);
      for (const name of ['env-cloud-layer-low', 'env-cloud-layer-mid', 'env-cloud-layer-high']) {
        const im = handle.root.getObjectByName(name) as THREE.InstancedMesh | undefined;
        if (!im) continue;
        const mat = im.material as THREE.ShaderMaterial;
        expect(mat.uniforms.uStreakDir.value).toBeInstanceOf(THREE.Vector3);
        expect(Math.hypot(mat.uniforms.uStreakDir.value.x, mat.uniforms.uStreakDir.value.z)).toBeCloseTo(1, 6);
        const density = im.geometry.getAttribute('aDensity') as THREE.InstancedBufferAttribute;
        for (let i = 0; i < im.count; i += Math.max(1, Math.floor(im.count / 24))) {
          const d = density.getX(i);
          expect(d).toBeGreaterThan(0);
          expect(d).toBeLessThanOrEqual(1);
        }
        // Boundary fade in the fragment shader guarantees no flat quad-edge cut offs.
        expect(mat.fragmentShader).toContain('float boundary = 1.0 - smoothstep(0.82, 1.0, length(p));');
        expect(mat.fragmentShader).toContain('float along = dot(vPlaneOffsetW, uStreakDir);');
      }
    }
  });
});
