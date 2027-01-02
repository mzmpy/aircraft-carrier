// src/environment/clouds.ts
// Layered cloud field: discrete ellipsoidal clusters (pure.ts) expanded into sorted, camera-facing
// instanced puffs with a procedural lit fragment shader, plus a CPU-baked cloud-shadow texture
// produced from the very same clusters / drift / sun geometry.
import * as THREE from 'three';
import type { QualityTier } from '../shared/contracts';
import { hashInt2 } from '../shared/prng';
import {
  CLOUD_LAYERS, CLOUD_SPECIES, NEUTRAL_CLOUD_FIELD, clamp01, cloudClustersInRange, smoothstep,
  sunDirection, valueNoise2, type CloudFieldModifier,
} from './pure';
import { CLOUD_FRAGMENT, CLOUD_VERTEX } from './shaders';
import type { EnvUniforms } from './uniforms';
import { ENV_VISUAL_TUNING } from './visualTuning';

export interface CloudTierSpec {
  /** Active altitude layers, ordered low -> high. Low tier drops the mid layer (2 layers). */
  layerIndices: number[];
  puffMul: number;
  viewMul: number;
  /** Cloud-shadow texture edge (0 = shadows unavailable on this tier). */
  shadowSize: number;
  shadowRegionM: number;
}

export const CLOUD_TIERS: Readonly<Record<QualityTier, CloudTierSpec>> = {
  high: { layerIndices: [0, 1, 2], puffMul: 1.0, viewMul: 1.0, shadowSize: 256, shadowRegionM: 110000 },
  medium: { layerIndices: [0, 1, 2], puffMul: 0.72, viewMul: 0.82, shadowSize: 128, shadowRegionM: 90000 },
  low: { layerIndices: [0, 2], puffMul: 0.45, viewMul: 0.66, shadowSize: 0, shadowRegionM: 0 },
};

interface PuffRecord {
  bx: number; by: number; bz: number;
  sx: number; sy: number;
  seed: number; puff: number;
  density: number;
  /** Owning cluster species envelope (time-0 centre) shared by every puff of the same cloud. */
  ccx: number; ccy: number; ccz: number; crad: number; cthick: number;
  /** Species shape: along-wind stretch, downwind shear, flat-base cut, noise phase. */
  fStretch: number; fShear: number; fBaseCut: number; fPhase: number;
  species: number;
}

interface LayerRuntime {
  layerIndex: number;
  records: PuffRecord[];
  capacity: number;
  mesh: THREE.InstancedMesh | null;
  geometry: THREE.BufferGeometry | null;
  material: THREE.ShaderMaterial | null;
  wx: Float32Array;
  wy: Float32Array;
  wz: Float32Array;
  depth: Float32Array;
  order: number[];
  renderOrder: number;
}

const QUAD_POSITIONS = new Float32Array([
  -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
]);
const QUAD_UVS = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);
const QUAD_INDEX = new Uint16Array([0, 1, 2, 0, 2, 3]);

function makeCloudMaterial(shared: EnvUniforms, layerIndex: number, opacity: number, maxDist: number): THREE.ShaderMaterial {
  const layer = CLOUD_LAYERS[layerIndex];
  const streakLen = Math.max(1e-4, Math.hypot(layer.driftX, layer.driftZ));
  const streakDir = new THREE.Vector3(layer.driftX / streakLen, 0, layer.driftZ / streakLen);
  const tint = layer.id === 'high' ? new THREE.Color(0.96, 0.97, 1.0)
    : layer.id === 'mid' ? new THREE.Color(1.0, 0.99, 0.97)
      : new THREE.Color(1.0, 0.995, 0.985);
  const ct = ENV_VISUAL_TUNING.clouds;
  return new THREE.ShaderMaterial({
    vertexShader: CLOUD_VERTEX,
    fragmentShader: CLOUD_FRAGMENT,
    uniforms: {
      uSunDir: shared.uSunDir,
      uSunColor: shared.uSunColor,
      uSkyColor: shared.uSkyColor,
      uGroundColor: shared.uGroundColor,
      uHazeColor: shared.uHazeColor,
      uCloudFogColor: shared.uCloudFogColor,
      uZenith: shared.uZenith,
      uHorizon: shared.uHorizon,
      uRenderOrigin: shared.uRenderOrigin,
      uSunIntensity: shared.uSunIntensity,
      uHemiIntensity: shared.uHemiIntensity,
      uHazeDensity: shared.uHazeDensity,
      uInCloud: shared.uInCloud,
      uTime: shared.uTime,
      uDetailScale: shared.uDetailScale,
      uWeatherDarkness: shared.uWeatherDarkness,
      uLightning: shared.uLightning,
      uCloudOpacity: shared.uCloudOpacity,
      uStreakDir: { value: streakDir },
      uDrift: { value: new THREE.Vector2(layer.driftX, layer.driftZ) },
      uOpacity: { value: opacity * ct.opacityScale[layerIndex] },
      uMaxDist: { value: maxDist },
      uNearFadeM: { value: ct.nearFadeMeters[layerIndex] },
      uSelfShadow: { value: ct.selfShadowStrength },
      uClusterShadow: { value: ct.clusterShadowStrength },
      uRelief: { value: ct.reliefStrength },
      uMotion: { value: ct.motionScale },
      uDensityExtinction: { value: ct.densityExtinction[layerIndex] },
      uSilverLining: { value: ct.silverLining },
      uHorizonFusion: { value: ct.horizonFusion },
      uLayerKind: { value: layerIndex },
      uTint: { value: tint },
      uSeedBase: { value: 11.7 + layerIndex * 23.1 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    fog: false,
  });
}

function makeQuadGeometry(capacity: number): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(QUAD_POSITIONS, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(QUAD_UVS, 2));
  geo.setIndex(new THREE.BufferAttribute(QUAD_INDEX, 1));
  const seeds = new Float32Array(Math.max(1, capacity));
  const puffs = new Float32Array(Math.max(1, capacity));
  const densities = new Float32Array(Math.max(1, capacity));
  const clusters = new Float32Array(Math.max(1, capacity) * 4);
  const thicks = new Float32Array(Math.max(1, capacity));
  const forms = new Float32Array(Math.max(1, capacity) * 4);
  const species = new Float32Array(Math.max(1, capacity));
  densities.fill(1);
  forms.fill(1);
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
  geo.setAttribute('aPuff', new THREE.InstancedBufferAttribute(puffs, 1));
  geo.setAttribute('aDensity', new THREE.InstancedBufferAttribute(densities, 1));
  geo.setAttribute('aCluster', new THREE.InstancedBufferAttribute(clusters, 4));
  geo.setAttribute('aThick', new THREE.InstancedBufferAttribute(thicks, 1));
  geo.setAttribute('aForm', new THREE.InstancedBufferAttribute(forms, 4));
  geo.setAttribute('aSpecies', new THREE.InstancedBufferAttribute(species, 1));
  return geo;
}

export class CloudSystem {
  readonly group = new THREE.Group();
  readonly tier: QualityTier;
  spec: CloudTierSpec;
  private readonly seed: number;
  private readonly shared: EnvUniforms;
  private layers: LayerRuntime[] = [];
  private built = false;
  private buildX = Number.NaN;
  private buildZ = Number.NaN;
  private rebuildDistM = 9000;
  private visible = true;
  private field: CloudFieldModifier = NEUTRAL_CLOUD_FIELD;

  // --- cloud shadow texture -------------------------------------------------------
  private shadowSize = 0;
  private shadowRegionM = 0;
  private shadowTexture: THREE.DataTexture | null = null;
  private shadowAccum: Float32Array = new Float32Array(1);
  private shadowTmp: Float32Array = new Float32Array(1);
  private shadowBytes: Uint8Array = new Uint8Array(4);
  private shadowCenterX = Number.NaN;
  private shadowCenterZ = Number.NaN;
  private shadowSunEl = Number.NaN;
  private shadowTime = Number.NEGATIVE_INFINITY;

  constructor(seed: number, tier: QualityTier, shared: EnvUniforms) {
    this.seed = seed | 0;
    this.tier = tier;
    this.spec = CLOUD_TIERS[tier];
    this.shared = shared;
    this.group.name = 'env-clouds';
    this.createShadowTexture();
    this.rebuildLayers();
  }

  // ---------------------------------------------------------------------------------
  // Shadow texture
  // ---------------------------------------------------------------------------------
  private createShadowTexture(): void {
    if (this.shadowTexture) {
      this.shared.uShadowMap.value = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
      this.shadowTexture.dispose();
      this.shadowTexture = null;
    }
    const size = this.spec.shadowSize;
    this.shadowSize = size;
    this.shadowRegionM = this.spec.shadowRegionM;
    if (size <= 0) {
      const tex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
      tex.needsUpdate = true;
      this.shadowTexture = tex;
      this.shadowAccum = new Float32Array(1);
      this.shadowTmp = new Float32Array(1);
      this.shadowBytes = new Uint8Array(4);
    } else {
      this.shadowAccum = new Float32Array(size * size);
      this.shadowTmp = new Float32Array(size * size);
      this.shadowBytes = new Uint8Array(size * size * 4);
      for (let i = 0; i < size * size; i += 1) this.shadowBytes[i * 4 + 3] = 255;
      const tex = new THREE.DataTexture(this.shadowBytes, size, size, THREE.RGBAFormat);
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearFilter;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.generateMipmaps = false;
      tex.flipY = false;
      tex.needsUpdate = true;
      this.shadowTexture = tex;
    }
    this.shared.uShadowMap.value = this.shadowTexture;
    this.shadowCenterX = Number.NaN;
    this.shadowCenterZ = Number.NaN;
    this.shadowSunEl = Number.NaN;
    this.shadowTime = Number.NEGATIVE_INFINITY;
  }

  private bakeShadow(cx: number, cz: number, sunEl: number, timeSimS: number, field: CloudFieldModifier): void {
    const size = this.shadowSize;
    if (size <= 0) return;
    const accum = this.shadowAccum;
    accum.fill(0);
    const dir = sunDirection(sunEl);
    if (dir.y > 0.06) {
      const half = this.shadowRegionM / 2;
      const horiz = Math.max(1e-4, Math.hypot(dir.x, dir.z));
      const sux = dir.x / horiz;
      const suz = dir.z / horiz;
      // Finite cloud thickness projects longer along the sun azimuth at low elevations.
      const elong = Math.min(2.1, 1 + 0.32 * (1 / Math.max(dir.y, 0.08) - 1));
      for (const layerIndex of this.spec.layerIndices) {
        const layer = CLOUD_LAYERS[layerIndex];
        if (layer.shadowWeight <= 0) continue;
        const clusters = cloudClustersInRange(layerIndex, cx, cz, half + layer.radiusMaxM * field.width * 2, this.seed, timeSimS, field);
        const drop = layer.altitudeM / dir.y;
        for (const c of clusters) {
          const wcx = c.x + layer.driftX * timeSimS - dir.x * drop;
          const wcz = c.z + layer.driftZ * timeSimS - dir.z * drop;
          const u = ((wcx - cx) / this.shadowRegionM + 0.5) * size;
          const v = ((wcz - cz) / this.shadowRegionM + 0.5) * size;
          const rpx = (c.radiusM * 0.86 / this.shadowRegionM) * size;
          if (rpx <= 0.01) continue;
          const rAlong = rpx * elong;
          const rAcross = rpx / Math.sqrt(elong);
          const rBound = Math.max(rAlong, rAcross);
          const col0 = Math.max(0, Math.floor(u - rBound));
          const col1 = Math.min(size - 1, Math.ceil(u + rBound));
          const row0 = Math.max(0, Math.floor(v - rBound));
          const row1 = Math.min(size - 1, Math.ceil(v + rBound));
          const weight = c.strength * layer.shadowWeight * 0.86;
          for (let row = row0; row <= row1; row += 1) {
            const dz = row + 0.5 - v;
            for (let col = col0; col <= col1; col += 1) {
              const dx = col + 0.5 - u;
              const a = (dx * sux + dz * suz) / rAlong;
              const b = (-dx * suz + dz * sux) / rAcross;
              const q = a * a + b * b;
              if (q >= 1) continue;
              // Wide soft penumbra instead of hard-edged ellipses on the ground.
              const d = Math.pow(1 - smoothstep(0.06, 1.0, Math.sqrt(q)), 0.85) * weight;
              if (d <= 0) continue;
              const k = row * size + col;
              accum[k] = 1 - (1 - accum[k]) * (1 - clamp01(d));
            }
          }
        }
      }
      // Separable [1,2,1]/4 blur softens residual splat edges (CPU-only, once per bake).
      const tmp = this.shadowTmp;
      for (let row = 0; row < size; row += 1) {
        const off = row * size;
        for (let col = 0; col < size; col += 1) {
          const l = accum[off + Math.max(0, col - 1)];
          const m = accum[off + col];
          const r = accum[off + Math.min(size - 1, col + 1)];
          tmp[off + col] = (l + 2 * m + r) * 0.25;
        }
      }
      for (let row = 0; row < size; row += 1) {
        const off = row * size;
        for (let col = 0; col < size; col += 1) {
          const u0 = Math.max(0, row - 1) * size + col;
          const u1 = off + col;
          const u2 = Math.min(size - 1, row + 1) * size + col;
          accum[u1] = (tmp[u0] + 2 * tmp[u1] + tmp[u2]) * 0.25;
        }
      }
    }
    const bytes = this.shadowBytes;
    const n = size * size;
    for (let i = 0; i < n; i += 1) {
      const v = Math.round(clamp01(accum[i]) * 255);
      bytes[i * 4] = v;
      bytes[i * 4 + 1] = v;
      bytes[i * 4 + 2] = v;
      bytes[i * 4 + 3] = 255;
    }
    if (this.shadowTexture) this.shadowTexture.needsUpdate = true;
    this.shadowCenterX = cx;
    this.shadowCenterZ = cz;
    this.shadowSunEl = sunEl;
    this.shadowTime = timeSimS;
  }

  // ---------------------------------------------------------------------------------
  // Layer meshes
  // ---------------------------------------------------------------------------------
  private disposeLayers(): void {
    for (const rt of this.layers) {
      if (rt.mesh) {
        this.group.remove(rt.mesh);
        rt.mesh.dispose();
      }
      rt.geometry?.dispose();
      rt.material?.dispose();
    }
    this.layers = [];
  }

  private rebuildLayers(): void {
    this.disposeLayers();
    const active = this.spec.layerIndices;
    for (let pos = 0; pos < active.length; pos += 1) {
      const layerIndex = active[pos];
      const rt: LayerRuntime = {
        layerIndex,
        records: [],
        capacity: 0,
        mesh: null,
        geometry: null,
        material: null,
        wx: new Float32Array(0),
        wy: new Float32Array(0),
        wz: new Float32Array(0),
        depth: new Float32Array(0),
        order: [],
        renderOrder: 20 + (active.length - 1 - pos),
      };
      this.layers.push(rt);
    }
    this.built = false;
  }

  private ensureCapacity(rt: LayerRuntime, needed: number): void {
    if (rt.mesh && rt.capacity >= needed) return;
    const capacity = Math.max(16, Math.ceil(needed * 1.45));
    const layer = CLOUD_LAYERS[rt.layerIndex];
    const viewR = layer.viewRadiusM * this.spec.viewMul;
    if (rt.mesh) {
      this.group.remove(rt.mesh);
      rt.mesh.dispose();
    }
    rt.geometry?.dispose();
    rt.material?.dispose();
    const geo = makeQuadGeometry(capacity);
    const mat = makeCloudMaterial(this.shared, rt.layerIndex, layer.opacity, viewR);
    const mesh = new THREE.InstancedMesh(geo, mat, capacity);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.renderOrder = rt.renderOrder;
    mesh.name = 'env-cloud-layer-' + layer.id;
    this.group.add(mesh);
    rt.geometry = geo;
    rt.material = mat;
    rt.mesh = mesh;
    rt.capacity = capacity;
    rt.wx = new Float32Array(capacity);
    rt.wy = new Float32Array(capacity);
    rt.wz = new Float32Array(capacity);
    rt.depth = new Float32Array(capacity);
  }

  /** Recompute the cluster -> puff instance list around the camera. */
  rebuild(camX: number, camZ: number, timeSimS: number): void {
    this.buildX = camX;
    this.buildZ = camZ;
    this.built = true;
    const t = Number.isFinite(timeSimS) ? timeSimS : 0;
    for (const rt of this.layers) {
      const layer = CLOUD_LAYERS[rt.layerIndex];
      const viewR = layer.viewRadiusM * this.spec.viewMul;
      const clusters = cloudClustersInRange(rt.layerIndex, camX, camZ, viewR, this.seed, t, this.field);
      const perCluster = Math.max(1, Math.round(layer.puffs * this.spec.puffMul));
      const windLen = Math.max(1e-4, Math.hypot(layer.driftX, layer.driftZ));
      const wdx = layer.driftX / windLen;
      const wdz = layer.driftZ / windLen;
      const records: PuffRecord[] = [];
      const gold = 2.399963229728653;
      // More, smaller round lobes: cumulus reads as one interlocking cauliflower body (instead of
      // ~18 separate balls) and altocumulus breaks into patchy cloudlets rather than a few giant
      // cards smearing across the screen when flying near the mid layer's altitude.
      const puffSizeK = layer.id === 'low' ? 0.44 : layer.id === 'mid' ? 0.44 : 0.66;
      for (const c of clusters) {
        // Large-scale weather modulation: cloud fields come in vigorous banks (taller, denser,
        // wider towers) and thin outliers (flat heaps, ragged veils) instead of one uniform size.
        const weather = valueNoise2(c.x / 46000 + 3.7, c.z / 46000 - 9.1, this.seed + 9001 + rt.layerIndex * 37);
        const spec = CLOUD_SPECIES[rt.layerIndex][c.species] ?? CLOUD_SPECIES[rt.layerIndex][0];
        const envR = Math.max(1, c.envRadiusM);
        const envT = Math.max(1, c.envThicknessM);
        const stretch = c.alongStretch;
        // Puff centres live inside the species envelope; the shared cluster field then carves the
        // actual silhouette, so the cloud reads as one billowing mass rather than a ring of cards.
        const yLo = c.baseCut < -1.2 ? -0.52 : Math.max(-0.84, c.baseCut + 0.14);
        const yHi = layer.id === 'high' ? 0.62 : 0.80;
        const ySpan = yHi - yLo;
        for (let k = 0; k < perCluster; k += 1) {
          const h = (n: number): number => hashInt2(c.ix * 97 + k * 7 + n * 13, c.iz * 61 + k * 3 + n * 29 + rt.layerIndex * 211, this.seed + 7001 + rt.layerIndex * 101);
          // Stratified Fibonacci distribution: evenly spread in height, golden angle in azimuth,
          // radius stratified inside the ellipsoid cross-section.
          const tY = (k + 0.5) / perCluster;
          const yN = clamp01((tY + (h(2) - 0.5) * (0.7 / perCluster))) * ySpan + yLo;
          const ang = k * gold + h(1) * 0.9;
          const slice = Math.sqrt(Math.max(0.05, 1 - Math.min(0.95, yN * yN)));
          const rho = slice * (0.34 + 0.56 * Math.sqrt(h(3)));
          const alongN = Math.cos(ang) * rho;
          const acrossN = Math.sin(ang) * rho;
          // Wind-aligned shear: upper lobes lean downwind, matching the shader's cluster frame.
          const alongWorld = alongN * envR * stretch + c.shear * yN * envR;
          const acrossWorld = acrossN * envR;
          const ox = alongWorld * wdx + acrossWorld * wdz;
          const oz = alongWorld * wdz - acrossWorld * wdx;
          const by = layer.altitudeM + yN * envT;
          // Round lobes with slight random aspect; generous overlap keeps the body solid.
          const puffR = envR * puffSizeK * (0.84 + 0.32 * h(4)) * (0.94 + 0.12 * weather);
          const sx = puffR * 2;
          const sy = puffR * 2 * (0.88 + 0.18 * h(6));
          const density = c.strength * spec.densityFactor * (0.84 + 0.22 * h(7)) * (0.94 + 0.10 * weather);
          records.push({
            bx: c.x + ox,
            by,
            bz: c.z + oz,
            sx, sy,
            seed: h(5),
            puff: h(6),
            density: clamp01(density),
            ccx: c.x,
            ccy: layer.altitudeM,
            ccz: c.z,
            crad: envR,
            cthick: envT,
            fStretch: stretch,
            fShear: c.shear,
            fBaseCut: c.baseCut,
            fPhase: c.phase,
            species: c.species,
          });
        }
      }
      rt.records = records;
      rt.order = records.map((_, i) => i);
      this.ensureCapacity(rt, records.length);
      if (rt.mesh) rt.mesh.count = records.length;
    }
    this.rebuildDistM = 9000;
  }

  setQuality(tier: QualityTier): void {
    this.spec = CLOUD_TIERS[tier];
    this.createShadowTexture();
    this.rebuildLayers();
  }

  /** Per-frame update: drift, sort far->near and write instance matrices + per-instance attrs. */
  update(
    camWorldX: number, camWorldZ: number, originX: number, originZ: number,
    timeSimS: number, forceRebuild: boolean, cloudsVisible: boolean,
    shadowRequested: boolean, shadowAvailable: boolean, sunElevationDeg: number,
    camWorldY = 2000,
    field: CloudFieldModifier = NEUTRAL_CLOUD_FIELD,
  ): void {
    this.visible = cloudsVisible;
    this.group.visible = cloudsVisible;
    const t = Number.isFinite(timeSimS) ? timeSimS : 0;
    const prev = this.field;
    const fieldChanged = prev.width !== field.width || prev.density !== field.density
      || prev.thickness !== field.thickness || prev.speciesBias !== field.speciesBias
      || prev.coverage[0] !== field.coverage[0] || prev.coverage[1] !== field.coverage[1]
      || prev.coverage[2] !== field.coverage[2];
    if (fieldChanged) {
      this.field = field;
      // Cloud shadows were baked from the previous deck: force a fresh bake promptly.
      this.shadowTime = Number.NEGATIVE_INFINITY;
      this.shadowCenterX = Number.NaN;
      this.shadowCenterZ = Number.NaN;
    }
    const moved = !this.built || Math.hypot(camWorldX - this.buildX, camWorldZ - this.buildZ) > this.rebuildDistM;
    if (moved || forceRebuild || fieldChanged) this.rebuild(camWorldX, camWorldZ, t);

    // --- cloud shadows -----------------------------------------------------------
    const shadowOn = shadowRequested && shadowAvailable && this.shadowSize > 0;
    this.shared.uCloudShadowStrength.value = shadowOn ? 1 : 0;
    if (shadowOn) {
      const snap = 4000;
      const cx = Math.round(camWorldX / snap) * snap;
      const cz = Math.round(camWorldZ / snap) * snap;
      const el = Math.max(-4, Math.min(75, sunElevationDeg));
      const stale = !Number.isFinite(this.shadowCenterX) || this.shadowCenterX !== cx || this.shadowCenterZ !== cz
        || Math.abs(el - this.shadowSunEl) > 1.2 || t < this.shadowTime || (t - this.shadowTime) > 0.75;
      if (stale) this.bakeShadow(cx, cz, el, t, this.field);
      this.shared.uShadowCenter.value.set(this.shadowCenterX, this.shadowCenterZ);
      this.shared.uShadowSize.value = this.shadowRegionM;
    }
    if (!cloudsVisible) return;

    for (const rt of this.layers) {
      const mesh = rt.mesh;
      const geo = rt.geometry;
      if (!mesh || !geo) continue;
      const layer = CLOUD_LAYERS[rt.layerIndex];
      const n = rt.records.length;
      mesh.count = n;
      if (n === 0) continue;
      const wx = rt.wx;
      const wy = rt.wy;
      const wz = rt.wz;
      const depth = rt.depth;
      for (let i = 0; i < n; i += 1) {
        const rec = rt.records[i];
        const x = rec.bx + layer.driftX * t;
        const z = rec.bz + layer.driftZ * t;
        wx[i] = x;
        wy[i] = rec.by;
        wz[i] = z;
        const ddx = x - camWorldX;
        const ddz = z - camWorldZ;
        const ddy = rec.by - camWorldY;
        depth[i] = ddx * ddx + ddz * ddz + ddy * ddy;
      }
      const order = rt.order;
      order.length = n;
      for (let i = 0; i < n; i += 1) order[i] = i;
      order.sort((a, b) => depth[b] - depth[a]);

      const mat = mesh.instanceMatrix.array as Float32Array;
      const seedAttr = geo.getAttribute('aSeed') as THREE.InstancedBufferAttribute;
      const puffAttr = geo.getAttribute('aPuff') as THREE.InstancedBufferAttribute;
      const densityAttr = geo.getAttribute('aDensity') as THREE.InstancedBufferAttribute;
      const clusterAttr = geo.getAttribute('aCluster') as THREE.InstancedBufferAttribute;
      const thickAttr = geo.getAttribute('aThick') as THREE.InstancedBufferAttribute;
      const formAttr = geo.getAttribute('aForm') as THREE.InstancedBufferAttribute;
      const speciesAttr = geo.getAttribute('aSpecies') as THREE.InstancedBufferAttribute;
      const seedArr = seedAttr.array as Float32Array;
      const puffArr = puffAttr.array as Float32Array;
      const densityArr = densityAttr.array as Float32Array;
      const clusterArr = clusterAttr.array as Float32Array;
      const thickArr = thickAttr.array as Float32Array;
      const formArr = formAttr.array as Float32Array;
      const speciesArr = speciesAttr.array as Float32Array;
      for (let slot = 0; slot < n; slot += 1) {
        const i = order[slot];
        const rec = rt.records[i];
        const o = slot * 16;
        mat[o] = rec.sx; mat[o + 1] = 0; mat[o + 2] = 0; mat[o + 3] = 0;
        mat[o + 4] = 0; mat[o + 5] = rec.sy; mat[o + 6] = 0; mat[o + 7] = 0;
        mat[o + 8] = 0; mat[o + 9] = 0; mat[o + 10] = 1; mat[o + 11] = 0;
        mat[o + 12] = wx[i] - originX; mat[o + 13] = wy[i]; mat[o + 14] = wz[i] - originZ; mat[o + 15] = 1;
        seedArr[slot] = rec.seed;
        puffArr[slot] = rec.puff;
        densityArr[slot] = rec.density;
        // Live species envelope in render space: the shader derives the shared silhouette, Normal
        // field and sun chord of the whole cloud from it, so puffs merge into one body.
        const co = slot * 4;
        clusterArr[co] = rec.ccx + layer.driftX * t - originX;
        clusterArr[co + 1] = rec.ccy;
        clusterArr[co + 2] = rec.ccz + layer.driftZ * t - originZ;
        clusterArr[co + 3] = rec.crad;
        thickArr[slot] = rec.cthick;
        formArr[co] = rec.fStretch;
        formArr[co + 1] = rec.fShear;
        formArr[co + 2] = rec.fBaseCut;
        formArr[co + 3] = rec.fPhase;
        speciesArr[slot] = rec.species;
      }
      mesh.instanceMatrix.needsUpdate = true;
      seedAttr.needsUpdate = true;
      puffAttr.needsUpdate = true;
      densityAttr.needsUpdate = true;
      clusterAttr.needsUpdate = true;
      thickAttr.needsUpdate = true;
      formAttr.needsUpdate = true;
      speciesAttr.needsUpdate = true;
    }
  }

  get activeLayerCount(): number {
    return this.visible ? this.layers.length : 0;
  }

  get billboardCount(): number {
    if (!this.visible) return 0;
    let n = 0;
    for (const rt of this.layers) n += rt.records.length;
    return n;
  }

  /** Triangle count of the cloud billboards (2 per instance). */
  get triangles(): number {
    return this.billboardCount * 2;
  }

  dispose(): void {
    this.disposeLayers();
    this.group.removeFromParent();
    if (this.shadowTexture) {
      this.shadowTexture.dispose();
      this.shadowTexture = null;
    }
    this.group.clear();
  }
}
