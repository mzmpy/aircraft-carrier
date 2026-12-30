// src/environment/clouds.ts
// Layered cloud field: discrete ellipsoidal clusters (pure.ts) expanded into sorted, camera-facing
// instanced puffs with a procedural lit fragment shader, plus a CPU-baked cloud-shadow texture
// produced from the very same clusters / drift / sun geometry.
import * as THREE from 'three';
import type { QualityTier } from '../shared/contracts';
import { hashInt2 } from '../shared/prng';
import {
  CLOUD_LAYERS, clamp01, cloudClustersInRange, smoothstep, sunDirection,
} from './pure';
import { CLOUD_FRAGMENT, CLOUD_VERTEX } from './shaders';
import type { EnvUniforms } from './uniforms';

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
  const tint = layer.id === 'high' ? new THREE.Color(0.92, 0.95, 1.0)
    : layer.id === 'mid' ? new THREE.Color(1.0, 0.985, 0.96)
      : new THREE.Color(1.0, 0.99, 0.97);
  return new THREE.ShaderMaterial({
    vertexShader: CLOUD_VERTEX,
    fragmentShader: CLOUD_FRAGMENT,
    uniforms: {
      uSunDir: shared.uSunDir,
      uSunColor: shared.uSunColor,
      uHazeColor: shared.uHazeColor,
      uCloudFogColor: shared.uCloudFogColor,
      uSunIntensity: shared.uSunIntensity,
      uHemiIntensity: shared.uHemiIntensity,
      uHazeDensity: shared.uHazeDensity,
      uInCloud: shared.uInCloud,
      uTime: shared.uTime,
      uOpacity: { value: opacity },
      uMaxDist: { value: maxDist },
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
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
  geo.setAttribute('aPuff', new THREE.InstancedBufferAttribute(puffs, 1));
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

  // --- cloud shadow texture -------------------------------------------------------
  private shadowSize = 0;
  private shadowRegionM = 0;
  private shadowTexture: THREE.DataTexture | null = null;
  private shadowAccum: Float32Array = new Float32Array(1);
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
      this.shadowBytes = new Uint8Array(4);
    } else {
      this.shadowAccum = new Float32Array(size * size);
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

  private bakeShadow(cx: number, cz: number, sunEl: number, timeSimS: number): void {
    const size = this.shadowSize;
    if (size <= 0) return;
    const accum = this.shadowAccum;
    accum.fill(0);
    const dir = sunDirection(sunEl);
    if (dir.y > 0.06) {
      const half = this.shadowRegionM / 2;
      for (const layerIndex of this.spec.layerIndices) {
        const layer = CLOUD_LAYERS[layerIndex];
        if (layer.shadowWeight <= 0) continue;
        const clusters = cloudClustersInRange(layerIndex, cx, cz, half + layer.radiusMaxM, this.seed, timeSimS);
        const drop = layer.altitudeM / dir.y;
        for (const c of clusters) {
          const wcx = c.x + layer.driftX * timeSimS - dir.x * drop;
          const wcz = c.z + layer.driftZ * timeSimS - dir.z * drop;
          const u = ((wcx - cx) / this.shadowRegionM + 0.5) * size;
          const v = ((wcz - cz) / this.shadowRegionM + 0.5) * size;
          const rpx = (c.radiusM / this.shadowRegionM) * size;
          if (rpx <= 0.01) continue;
          const col0 = Math.max(0, Math.floor(u - rpx));
          const col1 = Math.min(size - 1, Math.ceil(u + rpx));
          const row0 = Math.max(0, Math.floor(v - rpx));
          const row1 = Math.min(size - 1, Math.ceil(v + rpx));
          const weight = c.strength * layer.shadowWeight;
          for (let row = row0; row <= row1; row += 1) {
            const nz = (row + 0.5 - v) / rpx;
            for (let col = col0; col <= col1; col += 1) {
              const nx = (col + 0.5 - u) / rpx;
              const q = nx * nx + nz * nz;
              if (q >= 1) continue;
              const d = (1 - smoothstep(0.32, 1.0, Math.sqrt(q))) * weight;
              if (d <= 0) continue;
              const k = row * size + col;
              accum[k] = 1 - (1 - accum[k]) * (1 - clamp01(d));
            }
          }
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
      const clusters = cloudClustersInRange(rt.layerIndex, camX, camZ, viewR, this.seed, t);
      const perCluster = Math.max(1, Math.round(layer.puffs * this.spec.puffMul));
      const records: PuffRecord[] = [];
      for (const c of clusters) {
        for (let k = 0; k < perCluster; k += 1) {
          const h = (n: number): number => hashInt2(c.ix * 97 + k * 7 + n * 13, c.iz * 61 + k * 3 + n * 29 + rt.layerIndex * 211, this.seed + 7001 + rt.layerIndex * 101);
          const ang = h(1) * Math.PI * 2;
          const rad = Math.sqrt(h(2)) * 0.66;
          const ox = Math.cos(ang) * rad * c.radiusM;
          const oz = Math.sin(ang) * rad * c.radiusM;
          const oy = (h(3) * 2 - 1) * c.thicknessM * (layer.id === 'low' ? 0.62 : layer.id === 'mid' ? 0.5 : 0.42);
          const size = c.radiusM * (0.62 + 0.38 * h(4)) * (layer.id === 'low' ? 0.95 : layer.id === 'mid' ? 0.92 : 0.8);
          let sx = size;
          let sy = size;
          if (layer.id === 'mid') { sx = size * 1.25; sy = size * 0.62; }
          if (layer.id === 'high') { sx = size * 1.9; sy = size * 0.42; }
          records.push({
            bx: c.x + ox,
            by: layer.altitudeM + oy,
            bz: c.z + oz,
            sx, sy,
            seed: h(5),
            puff: h(6),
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
  ): void {
    this.visible = cloudsVisible;
    this.group.visible = cloudsVisible;
    const t = Number.isFinite(timeSimS) ? timeSimS : 0;
    const moved = !this.built || Math.hypot(camWorldX - this.buildX, camWorldZ - this.buildZ) > this.rebuildDistM;
    if (moved || forceRebuild) this.rebuild(camWorldX, camWorldZ, t);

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
      if (stale) this.bakeShadow(cx, cz, el, t);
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
        const ddy = rec.by - 2000; // vertical term is not critical for ordering puffs of one layer
        depth[i] = ddx * ddx + ddz * ddz + ddy * ddy;
      }
      const order = rt.order;
      order.length = n;
      for (let i = 0; i < n; i += 1) order[i] = i;
      order.sort((a, b) => depth[b] - depth[a]);

      const mat = mesh.instanceMatrix.array as Float32Array;
      const seedAttr = geo.getAttribute('aSeed') as THREE.InstancedBufferAttribute;
      const puffAttr = geo.getAttribute('aPuff') as THREE.InstancedBufferAttribute;
      const seedArr = seedAttr.array as Float32Array;
      const puffArr = puffAttr.array as Float32Array;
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
      }
      mesh.instanceMatrix.needsUpdate = true;
      seedAttr.needsUpdate = true;
      puffAttr.needsUpdate = true;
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
