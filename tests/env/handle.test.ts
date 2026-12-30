import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CLOUD_LAYERS, cloudClusterAt, computeSkySample, createEnvironment, inCloudFactorFromDensity,
  sampleCloudDensityWorld, TERRAIN_PROCEDURAL_LABEL,
} from '../../src/environment/index';
import type { EnvironmentHandle, QualityTier } from '../../src/shared/contracts';
import { DEFAULT_SEED, DEFAULT_WIND_CONFIG, QUALITY_TIER_SPECS } from '../../src/shared/contracts';
import { sampleWindField } from '../../src/shared/wind';
import { makeInput, mergeWind, mockRenderer, nonFinitePaths } from './helpers/envFixtures';

const handles: EnvironmentHandle[] = [];
afterEach(() => {
  for (const h of handles.splice(0)) h.dispose();
  vi.restoreAllMocks();
});

function makeEnv(quality: QualityTier = 'high', seed = DEFAULT_SEED, scene = new THREE.Scene(), windConfig?: Parameters<typeof createEnvironment>[0]['windConfig']) {
  const handle = createEnvironment({ scene, renderer: mockRenderer(), quality, seed, windConfig });
  handles.push(handle);
  return { scene, handle };
}

function allFiniteInScene(root: THREE.Object3D): string[] {
  const bad: string[] = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      for (const name of Object.keys(mesh.geometry.attributes)) {
        const attr = mesh.geometry.getAttribute(name) as THREE.BufferAttribute;
        const arr = attr.array as ArrayLike<number>;
        for (let i = 0; i < arr.length; i += 997) {
          if (!Number.isFinite(arr[i])) { bad.push(obj.name + '.' + name + '[' + i + ']'); break; }
        }
      }
    }
    const im = (obj as THREE.InstancedMesh).instanceMatrix;
    if (im && im.array) {
      const arr = im.array as ArrayLike<number>;
      for (let i = 0; i < arr.length; i += 101) {
        if (!Number.isFinite(arr[i])) { bad.push(obj.name + '.instanceMatrix[' + i + ']'); break; }
      }
    }
    if (!Number.isFinite(obj.position.x) || !Number.isFinite(obj.position.y) || !Number.isFinite(obj.position.z)) {
      bad.push(obj.name + '.position');
    }
  });
  return bad;
}

function findLowCluster(seed = DEFAULT_SEED) {
  for (let iz = -8; iz <= 8; iz += 1) {
    for (let ix = -8; ix <= 8; ix += 1) {
      const c = cloudClusterAt(0, ix, iz, seed);
      if (c) return c;
    }
  }
  throw new Error('no low cluster');
}

describe('createEnvironment handle — ownership and initial state', () => {
  it('adds root to the scene and returns valid, finite stats before any external update', () => {
    const scene = new THREE.Scene();
    const { handle } = makeEnv('high', DEFAULT_SEED, scene);
    expect(handle.root.parent).toBe(scene);
    expect(handle.root.name).toBe('env-root');
    expect(handle.quality).toBe('high');
    const s = handle.getStats();
    expect(nonFinitePaths(s)).toEqual([]);
    expect(s.quality).toBe('high');
    expect(s.terrainIsProceduralLabel).toBe(TERRAIN_PROCEDURAL_LABEL);
    expect(s.cloudLayers).toBe(3);
    expect(s.cloudBillboards).toBeGreaterThan(200);
    expect(s.airflowStreaks).toBe(QUALITY_TIER_SPECS.high.airflowStreaks);
    expect(s.triangles).toBeGreaterThan(20000);
    expect(s.drawCallEstimate).toBeLessThanOrEqual(QUALITY_TIER_SPECS.high.envMaxDrawCalls);
    expect(s.inCloudFactor).toBeGreaterThanOrEqual(0);
    expect(s.inCloudFactor).toBeLessThanOrEqual(1);
    expect(s.skyZenithHex).toMatch(/^#[0-9a-f]{6}$/);
    expect(scene.fog).toBeInstanceOf(THREE.FogExp2);
    expect(scene.fog).not.toBeNull();
    // Stats are a defensive copy.
    s.cloudBillboards = -1;
    expect(handle.getStats().cloudBillboards).toBeGreaterThan(0);
  });

  it('saves and restores scene.fog / environment / background on dispose', () => {
    const scene = new THREE.Scene();
    const prevFog = new THREE.Fog(0x112233, 10, 500);
    const prevEnv = new THREE.Texture();
    scene.fog = prevFog;
    scene.environment = prevEnv;
    scene.background = null;
    const handle = createEnvironment({ scene, renderer: mockRenderer(), quality: 'medium', seed: DEFAULT_SEED });
    handles.push(handle);
    expect(scene.fog).not.toBe(prevFog);
    expect(scene.environment).toBe(prevEnv);
    handle.dispose();
    handles.pop();
    expect(scene.fog).toBe(prevFog);
    expect(scene.environment).toBe(prevEnv);
    expect(scene.background).toBeNull();
    expect(handle.root.parent).toBeNull();
  });
});

describe('update invariants and flags', () => {
  it('takes camera / flight / time / quality inputs and reflects sky sample at camera altitude', () => {
    const { handle } = makeEnv('high');
    const input = makeInput({
      cameraWorld: { x: 1500, y: 11000, z: -2500 },
      aircraftWorld: { x: 1500, y: 11200, z: -2400 },
      velocityAir: { x: 40, y: 2, z: -260 },
      timeSimS: 12.5,
      sunElevationDeg: 34,
    });
    handle.update(input);
    const s = handle.getStats();
    expect(nonFinitePaths(s)).toEqual([]);
    // sky sample is evaluated at the camera altitude (11 km) and requested sun elevation
    const expected = computeSkySample(11000, 34, 'high');
    expect(s.skyZenithHex).toBe(expected.zenithHex);
    expect(s.skyHorizonHex).toBe(expected.horizonHex);
    expect(s.starVisibility).toBeCloseTo(expected.starVisibility, 9);
    expect(s.inCloudFactor).toBeCloseTo(handle.getInCloudFactor(), 9);
    expect(s.airflowStreaks).toBe(QUALITY_TIER_SPECS.high.airflowStreaks);
  });

  it('toggles airflow, clouds and cloud shadows via flags without NaN', () => {
    const { handle } = makeEnv('high');
    handle.update(makeInput({ flags: { airflow: false, clouds: false, cloudShadows: false } }));
    let s = handle.getStats();
    expect(s.airflowStreaks).toBe(0);
    expect(s.cloudLayers).toBe(0);
    expect(s.cloudBillboards).toBe(0);
    expect(s.meanRelativeFlowWorldMps).toEqual({ x: 0, y: 0, z: 0 });
    expect(nonFinitePaths(s)).toEqual([]);
    handle.update(makeInput({ flags: { airflow: true, clouds: true, cloudShadows: false } }));
    s = handle.getStats();
    expect(s.airflowStreaks).toBe(1600);
    expect(s.cloudLayers).toBe(3);
    expect(s.cloudBillboards).toBeGreaterThan(200);
    expect(nonFinitePaths(s)).toEqual([]);
    handle.update(makeInput({ flags: { airflow: true, clouds: true, cloudShadows: true } }));
    expect(handle.getStats().cloudLayers).toBe(3);
  });

  it('auto-switches quality from input.quality, keeps buffers idempotent, and exposes the quality getter', () => {
    const { handle } = makeEnv('high');
    handle.update(makeInput({ quality: 'high' }));
    const high = handle.getStats();
    const ring0 = handle.root.getObjectByName('env-terrain-ring-0') as THREE.Mesh;
    const geoHigh = ring0.geometry;
    handle.update(makeInput({ quality: 'high' }));
    expect((handle.root.getObjectByName('env-terrain-ring-0') as THREE.Mesh).geometry).toBe(geoHigh);

    handle.update(makeInput({ quality: 'low' }));
    const low = handle.getStats();
    expect(handle.quality).toBe('low');
    expect(low.quality).toBe('low');
    expect(low.triangles).toBeLessThan(high.triangles);
    expect(low.cloudBillboards).toBeLessThan(high.cloudBillboards);
    expect(low.cloudLayers).toBe(2);
    expect(low.airflowStreaks).toBe(QUALITY_TIER_SPECS.low.airflowStreaks);
    expect(low.drawCallEstimate).toBeLessThanOrEqual(QUALITY_TIER_SPECS.low.envMaxDrawCalls);
    expect(low.triangles).toBeLessThanOrEqual(QUALITY_TIER_SPECS.low.envMaxTriangles);
    expect((handle.root.getObjectByName('env-terrain-ring-0') as THREE.Mesh).geometry).not.toBe(geoHigh);

    handle.setQuality('medium');
    const med = handle.getStats();
    expect(handle.quality).toBe('medium');
    expect(med.quality).toBe('medium');
    expect(med.triangles).toBeGreaterThan(low.triangles);
    expect(med.triangles).toBeLessThan(high.triangles);
    expect(med.cloudBillboards).toBeGreaterThan(low.cloudBillboards);
    expect(med.cloudBillboards).toBeLessThan(high.cloudBillboards);
    expect(med.airflowStreaks).toBe(QUALITY_TIER_SPECS.medium.airflowStreaks);
    expect(med.drawCallEstimate).toBeLessThanOrEqual(QUALITY_TIER_SPECS.medium.envMaxDrawCalls);
    expect(nonFinitePaths(med)).toEqual([]);
    // Calling setQuality with the same tier is a no-op.
    const geoMed = (handle.root.getObjectByName('env-terrain-ring-0') as THREE.Mesh).geometry;
    handle.setQuality('medium');
    expect((handle.root.getObjectByName('env-terrain-ring-0') as THREE.Mesh).geometry).toBe(geoMed);
  });

  it('stays finite and within tier budgets across the altitude / sun / quality envelope', () => {
    const { handle } = makeEnv('high');
    const alts = [0, 2500, 10000, 20000, 30000];
    const suns = [-4, 0, 12, 30, 75];
    for (const q of ['high', 'medium', 'low'] as QualityTier[]) {
      for (const alt of alts) {
        for (const sun of suns) {
          const cameraWorld = { x: alt * 3 + 500, y: alt + 60, z: alt * -2 + 900 };
          handle.update(makeInput({
            cameraWorld,
            origin: { x: 0, y: 0, z: 0 },
            aircraftWorld: { x: cameraWorld.x + 80, y: cameraWorld.y - 30, z: cameraWorld.z - 120 },
            velocityAir: { x: 20, y: 0, z: -300 },
            timeSimS: alt * 0.01 + sun * 0.1 + 1,
            sunElevationDeg: sun,
            quality: q,
          }));
          const s = handle.getStats();
          expect(nonFinitePaths(s)).toEqual([]);
          expect(s.quality).toBe(q);
          expect(s.inCloudFactor).toBeGreaterThanOrEqual(0);
          expect(s.inCloudFactor).toBeLessThanOrEqual(1);
          expect(s.starVisibility).toBeGreaterThanOrEqual(0);
          expect(s.starVisibility).toBeLessThanOrEqual(1);
          expect(s.airflowStreaks).toBe(QUALITY_TIER_SPECS[q].airflowStreaks);
          expect(s.cloudLayers).toBe(q === 'low' ? 2 : 3);
          expect(s.triangles).toBeLessThanOrEqual(QUALITY_TIER_SPECS[q].envMaxTriangles);
          expect(s.drawCallEstimate).toBeLessThanOrEqual(QUALITY_TIER_SPECS[q].envMaxDrawCalls);
          expect(s.cloudBillboards).toBeLessThan(2500);
        }
      }
    }
    expect(allFiniteInScene(handle.root)).toEqual([]);
  });

  it('handles a backward time jump (sim reset) deterministically without NaN', () => {
    const inputs = (t: number) => makeInput({
      cameraWorld: { x: 400, y: 2300, z: 300 }, aircraftWorld: { x: 420, y: 2280, z: 280 },
      velocityAir: { x: 15, y: -2, z: -190 }, timeSimS: t, sunElevationDeg: 26,
    });
    const a = makeEnv('high').handle;
    const b = makeEnv('high').handle;
    const c = makeEnv('high').handle;
    a.update(inputs(0));
    const fresh = a.getStats();
    b.update(inputs(55));
    b.update(inputs(0));
    c.update(inputs(55));
    c.update(inputs(0));
    const resetA = b.getStats();
    const resetB = c.getStats();
    expect(nonFinitePaths(resetA)).toEqual([]);
    expect(resetA.meanRelativeFlowWorldMps).toEqual(resetB.meanRelativeFlowWorldMps);
    expect(resetA.meanRelativeFlowWorldMps.x).toBeCloseTo(fresh.meanRelativeFlowWorldMps.x, 5);
    expect(resetA.meanRelativeFlowWorldMps.y).toBeCloseTo(fresh.meanRelativeFlowWorldMps.y, 5);
    expect(resetA.meanRelativeFlowWorldMps.z).toBeCloseTo(fresh.meanRelativeFlowWorldMps.z, 5);
    expect(resetA.cloudBillboards).toBe(resetB.cloudBillboards);
    expect(resetA.cloudBillboards).toBeGreaterThan(0);
    b.update(inputs(0.016));
    expect(nonFinitePaths(b.getStats())).toEqual([]);
  });

  it('reports in-cloud whiteout and thickens scene fog when the camera sits in a cloud', () => {
    const { scene, handle } = makeEnv('high');
    const c = findLowCluster();
    const layer = CLOUD_LAYERS[0];
    const camWorld = { x: c.x, y: layer.altitudeM, z: c.z };
    const input = makeInput({
      cameraWorld: camWorld, aircraftWorld: { x: c.x + 100, y: layer.altitudeM + 20, z: c.z },
      altitudeM: layer.altitudeM, velocityAir: { x: 10, y: 0, z: -160 },
    });
    handle.update(input);
    const density = sampleCloudDensityWorld(camWorld.x, camWorld.y, camWorld.z, 0, DEFAULT_SEED);
    expect(density).toBeGreaterThan(0.5);
    const s = handle.getStats();
    expect(s.inCloudFactor).toBeCloseTo(inCloudFactorFromDensity(density), 9);
    expect(s.inCloudFactor).toBeGreaterThan(0.5);
    expect(handle.getInCloudFactor()).toBeGreaterThan(0.5);
    const fogInCloud = scene.fog as THREE.FogExp2;
    expect(fogInCloud.density).toBeGreaterThan(0.005);

    // Find a clear point at the same altitude and verify the factor collapses.
    let clear: { x: number; y: number; z: number } | null = null;
    for (let ix = -30; ix <= 30 && !clear; ix += 1) {
      for (let iz = -30; iz <= 30 && !clear; iz += 1) {
        const x = ix * 1500, z = iz * 1500;
        if (sampleCloudDensityWorld(x, layer.altitudeM, z, 0, DEFAULT_SEED) < 0.05) clear = { x, y: layer.altitudeM, z };
      }
    }
    expect(clear).not.toBeNull();
    handle.update(makeInput({
      cameraWorld: clear!, aircraftWorld: { x: clear!.x + 100, y: clear!.y + 20, z: clear!.z },
      altitudeM: layer.altitudeM, velocityAir: { x: 10, y: 0, z: -160 },
    }));
    expect(handle.getStats().inCloudFactor).toBeLessThan(0.1);
    expect((scene.fog as THREE.FogExp2).density).toBeLessThan(0.001);
  });
});

describe('airflow consistency with the shared wind field', () => {
  const vAir = { x: 12.5, y: -3.25, z: -215 };
  const aircraftWorld = { x: 500, y: 2400, z: -700 };

  it('mean relative flow equals -velocityAir exactly when turbulence is zero', () => {
    const cfg = mergeWind({ turbulence: 0 });
    const { handle } = makeEnv('high', DEFAULT_SEED, new THREE.Scene(), cfg);
    const wind = sampleWindField(aircraftWorld, 3, cfg);
    expect(wind.gustVelocityWorldMps).toEqual({ x: 0, y: 0, z: 0 });
    handle.update(makeInput({ aircraftWorld, velocityAir: vAir, wind, windConfig: cfg, timeSimS: 3 }));
    const m = handle.getStats().meanRelativeFlowWorldMps;
    expect(m.x).toBeCloseTo(-vAir.x, 6);
    expect(m.y).toBeCloseTo(-vAir.y, 6);
    expect(m.z).toBeCloseTo(-vAir.z, 6);
    // Direction flips with the velocity, proving the tracers are not decorative.
    handle.update(makeInput({ aircraftWorld, velocityAir: { x: -vAir.x, y: -vAir.y, z: -vAir.z }, wind, windConfig: cfg, timeSimS: 3.016 }));
    const m2 = handle.getStats().meanRelativeFlowWorldMps;
    expect(m2.x).toBeCloseTo(vAir.x, 6);
    expect(m2.z).toBeCloseTo(vAir.z, 6);
  });

  it('mean relative flow equals -velocityAir + wind gust at the aircraft when turbulence is on', () => {
    const cfg = mergeWind({ turbulence: 0.4 });
    const { handle } = makeEnv('high', DEFAULT_SEED, new THREE.Scene(), cfg);
    for (const t of [0, 2.5, 17.25]) {
      const wind = sampleWindField(aircraftWorld, t, cfg);
      expect(Math.hypot(wind.gustVelocityWorldMps.x, wind.gustVelocityWorldMps.y, wind.gustVelocityWorldMps.z)).toBeGreaterThan(0.01);
      handle.update(makeInput({ aircraftWorld, velocityAir: vAir, wind, windConfig: cfg, timeSimS: t }));
      const m = handle.getStats().meanRelativeFlowWorldMps;
      expect(m.x).toBeCloseTo(-vAir.x + wind.gustVelocityWorldMps.x, 4);
      expect(m.y).toBeCloseTo(-vAir.y + wind.gustVelocityWorldMps.y, 4);
      expect(m.z).toBeCloseTo(-vAir.z + wind.gustVelocityWorldMps.z, 4);
      expect(nonFinitePaths(m)).toEqual([]);
    }
  });

  it('uses the shared wind config seed and supports a disabled wind (zero gust)', () => {
    const cfg = mergeWind({ enabled: false, turbulence: 0.8 });
    const { handle } = makeEnv('high', DEFAULT_SEED, new THREE.Scene(), cfg);
    const wind = sampleWindField(aircraftWorld, 1, cfg);
    expect(wind).toEqual({ velocityWorldMps: { x: 0, y: 0, z: 0 }, gustVelocityWorldMps: { x: 0, y: 0, z: 0 }, turbulenceIntensity: 0 });
    handle.update(makeInput({ aircraftWorld, velocityAir: vAir, wind, windConfig: cfg, timeSimS: 1 }));
    const m = handle.getStats().meanRelativeFlowWorldMps;
    expect(m.x).toBeCloseTo(-vAir.x, 6);
    expect(m.y).toBeCloseTo(-vAir.y, 6);
    expect(m.z).toBeCloseTo(-vAir.z, 6);
    expect(handle.getStats().airflowStreaks).toBe(1600);
  });

  it('reports exactly the tier streak budget when on and zero when off', () => {
    for (const q of ['high', 'medium', 'low'] as QualityTier[]) {
      const { handle } = makeEnv(q);
      handle.update(makeInput({ quality: q }));
      expect(handle.getStats().airflowStreaks).toBe(QUALITY_TIER_SPECS[q].airflowStreaks);
      handle.update(makeInput({ quality: q, flags: { airflow: false } }));
      expect(handle.getStats().airflowStreaks).toBe(0);
    }
    expect(DEFAULT_WIND_CONFIG.turbulence).toBeGreaterThan(0);
  });
});

describe('deterministic generation and disposal', () => {
  it('two environments with the same seed and input sequence report identical stats', () => {
    const a = makeEnv('high', 13579).handle;
    const b = makeEnv('high', 13579).handle;
    for (let i = 0; i < 4; i += 1) {
      const inp = makeInput({
        cameraWorld: { x: 300 * i, y: 800 + i * 1200, z: 900 - 200 * i },
        aircraftWorld: { x: 300 * i + 50, y: 900 + i * 1200, z: 800 - 200 * i },
        timeSimS: i * 0.25 + 0.5, sunElevationDeg: 20 + i * 5, quality: 'high',
      });
      a.update(inp);
      b.update(inp);
      expect(b.getStats()).toEqual(a.getStats());
    }
  });

  it('disposes all current geometries, materials and textures, is idempotent, and survives post-dispose updates', () => {
    const { scene, handle } = makeEnv('high');
    // Rebuild once at another tier so disposal must cover the rebuilt resources too.
    handle.update(makeInput({ quality: 'medium', cameraWorld: { x: 12345, y: 800, z: -4321 } }));
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    const texs = new Set<THREE.Texture>();
    handle.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) geos.add(mesh.geometry);
      const mat = (mesh as unknown as { material?: THREE.Material | THREE.Material[] }).material;
      if (Array.isArray(mat)) mat.forEach((m) => mats.add(m));
      else if (mat) mats.add(mat);
    });
    for (const m of mats) {
      const uniforms = (m as THREE.ShaderMaterial).uniforms;
      if (uniforms) {
        for (const u of Object.values(uniforms)) {
          if (u && u.value instanceof THREE.Texture) texs.add(u.value);
        }
      }
    }
    expect(geos.size).toBeGreaterThan(5);
    expect(mats.size).toBeGreaterThan(5);
    expect(texs.size).toBeGreaterThan(0);

    const geoSeen = new Set<number>();
    const matSeen = new Set<number>();
    const texSeen = new Set<number>();
    const geoOrig = THREE.BufferGeometry.prototype.dispose;
    const matOrig = THREE.Material.prototype.dispose;
    const texOrig = THREE.Texture.prototype.dispose;
    vi.spyOn(THREE.BufferGeometry.prototype, 'dispose').mockImplementation(function (this: THREE.BufferGeometry) { geoSeen.add(this.id); geoOrig.call(this); });
    vi.spyOn(THREE.Material.prototype, 'dispose').mockImplementation(function (this: THREE.Material) { matSeen.add(this.id); matOrig.call(this); });
    vi.spyOn(THREE.Texture.prototype, 'dispose').mockImplementation(function (this: THREE.Texture) { texSeen.add(this.id); texOrig.call(this); });

    handle.dispose();
    for (const g of geos) expect(geoSeen.has(g.id)).toBe(true);
    for (const m of mats) expect(matSeen.has(m.id)).toBe(true);
    for (const t of texs) expect(texSeen.has(t.id)).toBe(true);
    expect(handle.root.parent).toBeNull();
    expect(scene.fog).toBeNull();
    const counts = [geoSeen.size, matSeen.size, texSeen.size];

    // Idempotent second dispose and harmless post-dispose calls.
    handle.dispose();
    expect([geoSeen.size, matSeen.size, texSeen.size]).toEqual(counts);
    expect(() => handle.update(makeInput({ timeSimS: 99 }))).not.toThrow();
    expect(() => handle.setQuality('low')).not.toThrow();
    expect(nonFinitePaths(handle.getStats())).toEqual([]);
    expect(handle.quality).toBe('medium');
  });
});

