import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CLOUD_LAYERS, CLOUD_SPECIES, cloudClusterAt, createEnvironment,
} from '../../src/environment/index';
import type { EnvironmentHandle } from '../../src/shared/contracts';
import { DEFAULT_SEED } from '../../src/shared/contracts';
import { makeInput, mockRenderer } from './helpers/envFixtures';

const handles: EnvironmentHandle[] = [];
afterEach(() => { for (const h of handles.splice(0)) h.dispose(); });

function makeEnv() {
  const handle = createEnvironment({ scene: new THREE.Scene(), renderer: mockRenderer(), quality: 'high', seed: DEFAULT_SEED });
  handles.push(handle);
  return handle;
}

describe('cloud species variety and species-shaped envelopes', () => {
  it('defines distinct cumulus / altocumulus / cirrus species with finite shape factors', () => {
    expect(CLOUD_SPECIES.map((t) => t.length)).toEqual([4, 3, 3]);
    const names = CLOUD_SPECIES.flat().map((s) => s.name);
    expect(new Set(names).size).toBe(names.length);
    for (const table of CLOUD_SPECIES) {
      for (const s of table) {
        for (const v of [s.envRadiusFactor, s.envThicknessFactor, s.alongStretch, s.shear, s.baseCut, s.densityFactor]) {
          expect(Number.isFinite(v)).toBe(true);
        }
        expect(s.envRadiusFactor).toBeGreaterThan(0.4);
        expect(s.envThicknessFactor).toBeGreaterThan(0.2);
        expect(s.alongStretch).toBeGreaterThan(0.8);
        expect(s.densityFactor).toBeGreaterThan(0.5);
      }
    }
    // Distinct silhouettes inside each family: tall narrow towers vs flat wide banks vs smooth lenses.
    const low = CLOUD_SPECIES[0];
    const congestus = low.find((s) => s.name === 'congestus')!;
    const humilis = low.find((s) => s.name === 'humilis')!;
    const bank = low.find((s) => s.name === 'stratiformis')!;
    expect(congestus.envThicknessFactor).toBeGreaterThan(humilis.envThicknessFactor);
    expect(congestus.envRadiusFactor).toBeLessThan(humilis.envRadiusFactor);
    expect(congestus.shear).toBeGreaterThan(humilis.shear);
    expect(bank.alongStretch).toBeGreaterThan(1.2);
    const mid = CLOUD_SPECIES[1];
    const floccus = mid.find((s) => s.name === 'altocumulus-floccus')!;
    const lens = mid.find((s) => s.name === 'altocumulus-lenticularis')!;
    expect(lens.envThicknessFactor).toBeLessThan(floccus.envThicknessFactor);
    expect(lens.alongStretch).toBeGreaterThan(floccus.alongStretch);
    const high = CLOUD_SPECIES[2];
    const fibratus = high.find((s) => s.name === 'cirrus-fibratus')!;
    const uncinus = high.find((s) => s.name === 'cirrus-uncinus')!;
    expect(fibratus.alongStretch).toBeGreaterThan(1.4);
    expect(uncinus.shear).toBeGreaterThan(fibratus.shear);
  });

  it('assigns several deterministic species across the field of every layer', () => {
    for (let layerIndex = 0; layerIndex < CLOUD_LAYERS.length; layerIndex += 1) {
      const speciesSeen = new Set<number>();
      let clusters = 0;
      for (let iz = -14; iz <= 14; iz += 1) {
        for (let ix = -14; ix <= 14; ix += 1) {
          const a = cloudClusterAt(layerIndex, ix, iz, DEFAULT_SEED);
          const b = cloudClusterAt(layerIndex, ix, iz, DEFAULT_SEED);
          expect(a === null).toBe(b === null);
          if (!a) continue;
          clusters += 1;
          expect(a.species).toBe(b.species);
          expect(a.phase).toBe(b.phase);
          expect(a.species).toBeGreaterThanOrEqual(0);
          expect(a.species).toBeLessThan(CLOUD_SPECIES[layerIndex].length);
          expect(a.envRadiusM).toBeGreaterThan(0);
          expect(a.envThicknessM).toBeGreaterThan(0);
          expect(Number.isFinite(a.alongStretch)).toBe(true);
          expect(Number.isFinite(a.shear)).toBe(true);
          expect(Number.isFinite(a.baseCut)).toBe(true);
          speciesSeen.add(a.species);
        }
      }
      expect(clusters).toBeGreaterThan(40);
      // Every layer must show most of its species across a modest patch of sky.
      expect(speciesSeen.size).toBeGreaterThanOrEqual(CLOUD_SPECIES[layerIndex].length - 1);
    }
  });

  it('passes species envelope and form attributes to every cloud instance', () => {
    const handle = makeEnv();
    handle.update(makeInput({ quality: 'high' }));
    for (const name of ['env-cloud-layer-low', 'env-cloud-layer-mid', 'env-cloud-layer-high']) {
      const im = handle.root.getObjectByName(name) as THREE.InstancedMesh;
      expect(im).toBeTruthy();
      const layerIndex = name.endsWith('low') ? 0 : name.endsWith('mid') ? 1 : 2;
      const geo = im.geometry as THREE.BufferGeometry;
      const form = geo.getAttribute('aForm') as THREE.InstancedBufferAttribute;
      const species = geo.getAttribute('aSpecies') as THREE.InstancedBufferAttribute;
      const cluster = geo.getAttribute('aCluster') as THREE.InstancedBufferAttribute;
      const thick = geo.getAttribute('aThick') as THREE.InstancedBufferAttribute;
      expect(form.itemSize).toBe(4);
      expect(species.itemSize).toBe(1);
      const seen = new Set<number>();
      for (let i = 0; i < im.count; i += 1) {
        const sp = species.getX(i);
        expect(sp).toBeGreaterThanOrEqual(0);
        expect(sp).toBeLessThan(CLOUD_SPECIES[layerIndex].length);
        expect(Number.isFinite(sp)).toBe(true);
        seen.add(Math.round(sp));
        for (let k = 0; k < 4; k += 1) expect(Number.isFinite(form.array[i * 4 + k])).toBe(true);
        // form = [stretch, shear, baseCut, phase] matches the species table (modulo phase)
        const spec = CLOUD_SPECIES[layerIndex][Math.round(sp)];
        expect(form.array[i * 4]).toBeCloseTo(spec.alongStretch, 4);
        expect(form.array[i * 4 + 1]).toBeCloseTo(spec.shear, 4);
        expect(form.array[i * 4 + 2]).toBeCloseTo(spec.baseCut, 4);
        expect(form.array[i * 4 + 3]).toBeGreaterThanOrEqual(0);
        expect(form.array[i * 4 + 3]).toBeLessThan(1);
        expect(cluster.array[i * 4 + 3]).toBeGreaterThan(100);
        expect(thick.array[i]).toBeGreaterThan(100);
      }
      expect(seen.size).toBeGreaterThanOrEqual(2);
      const mat = im.material as THREE.ShaderMaterial;
      expect(mat.vertexShader).toContain('attribute vec4 aForm;');
      expect(mat.vertexShader).toContain('attribute float aSpecies;');
      expect(mat.fragmentShader).toContain('vec2 cloudWindDir()');
      expect(mat.fragmentShader).toContain('vec4 envNoiseGrad3(vec3 p)');
    }
  });
});
