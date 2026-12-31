// src/environment/terrain.ts
// Camera-following procedural terrain: four nested world-grid rings sampled from the shared
// sampleTerrainHeightM() height field. Outer rings are cut in the fragment shader where the
// next finer ring already covers the ground (no z-fighting), and every outer edge carries a
// downward skirt so LOD seams cannot open. Far vertices sink by the Earth-curvature proxy.
import * as THREE from 'three';
import type { QualityTier } from '../shared/contracts';
import { sampleTerrainHeightM } from '../shared/terrain';
import { hashInt2 } from '../shared/prng';
import { curvatureDropM } from './pure';
import { TERRAIN_FRAGMENT, TERRAIN_VERTEX } from './shaders';
import { ENV_VISUAL_TUNING, SALT_CRUST_TEXTURE_SIZE, SALT_CRUST_TILE_CELLS } from './visualTuning';
import type { EnvUniforms } from './uniforms';

export interface TerrainRingSpec {
  /** Grid spacing (m). */
  spacingM: number;
  /** Cells per side (even). */
  cells: number;
  /** Downward skirt depth (m) at the outer edge; 0 disables. */
  skirtM: number;
}

export interface TerrainTierSpec {
  rings: TerrainRingSpec[];
  /** Snap spacing of the outermost ring (documentation / tests). */
  snapM: number;
}

/** Ring 0 uses incremental height shifting; rings 1-3 rebuild on their own snap changes. */
export const TERRAIN_TIERS: Readonly<Record<QualityTier, TerrainTierSpec>> = {
  high: {
    snapM: 7040,
    rings: [
      { spacingM: 110, cells: 160, skirtM: 90 },
      { spacingM: 440, cells: 96, skirtM: 140 },
      { spacingM: 1760, cells: 96, skirtM: 240 },
      { spacingM: 7040, cells: 32, skirtM: 0 },
    ],
  },
  medium: {
    snapM: 7040,
    rings: [
      { spacingM: 176, cells: 128, skirtM: 90 },
      { spacingM: 440, cells: 80, skirtM: 140 },
      { spacingM: 1760, cells: 72, skirtM: 240 },
      { spacingM: 7040, cells: 28, skirtM: 0 },
    ],
  },
  low: {
    snapM: 8192,
    rings: [
      { spacingM: 256, cells: 96, skirtM: 90 },
      { spacingM: 512, cells: 56, skirtM: 140 },
      { spacingM: 2048, cells: 44, skirtM: 240 },
      { spacingM: 8192, cells: 20, skirtM: 0 },
    ],
  },
};

/** Shared uniform value objects owned by the environment handle. */
export type TerrainUniformBundle = EnvUniforms;

function computeNormals(hs: Float32Array, N: number, s: number, out: Float32Array): void {
  const W = N + 1;
  for (let j = 0; j <= N; j += 1) {
    const j0 = Math.max(0, j - 1);
    const j1 = Math.min(N, j + 1);
    for (let i = 0; i <= N; i += 1) {
      const i0 = Math.max(0, i - 1);
      const i1 = Math.min(N, i + 1);
      const dhdx = (hs[j * W + i1] - hs[j * W + i0]) / ((i1 - i0) * s);
      const dhdz = (hs[j1 * W + i] - hs[j0 * W + i]) / ((j1 - j0) * s);
      const inv = 1 / Math.hypot(dhdx, 1, dhdz);
      const k = (j * W + i) * 3;
      out[k] = -dhdx * inv;
      out[k + 1] = inv;
      out[k + 2] = -dhdz * inv;
    }
  }
}

/** Ordered perimeter top-vertex pairs (counter-clockwise in the local grid). */
function perimeterSegments(N: number): Array<[number, number]> {
  const segs: Array<[number, number]> = [];
  const idx = (i: number, j: number): number => j * (N + 1) + i;
  for (let i = 0; i < N; i += 1) segs.push([idx(i, 0), idx(i + 1, 0)]);
  for (let j = 0; j < N; j += 1) segs.push([idx(N, j), idx(N, j + 1)]);
  for (let i = N; i > 0; i -= 1) segs.push([idx(i, N), idx(i - 1, N)]);
  for (let j = N; j > 0; j -= 1) segs.push([idx(0, j), idx(0, j - 1)]);
  return segs;
}

function localSmoothstep(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Seamless toroidal Voronoi salt crust packed into RGBA8: R=crack, G=plate id, B=rim.
// CPU pixel arrays are cached by size+seed (bounded 6-entry LRU); each TerrainSystem owns its
// own THREE.DataTexture so normal per-instance dispose semantics and tests stay intact.
const saltPixelCache = new Map<string, Uint8Array>();

function getSaltCrustPixels(seed: number, S: number): Uint8Array {
  const seedInt = seed | 0;
  const key = `${S}:${seedInt}`;
  const cached = saltPixelCache.get(key);
  if (cached) {
    saltPixelCache.delete(key);
    saltPixelCache.set(key, cached);
    return cached;
  }
  const C = SALT_CRUST_TILE_CELLS;
  const texelUV = 1 / S;
  const jx = new Float32Array(C * C);
  const jy = new Float32Array(C * C);
  const ids = new Float32Array(C * C);
  for (let cy = 0; cy < C; cy += 1) {
    for (let cx = 0; cx < C; cx += 1) {
      const k = cy * C + cx;
      jx[k] = 0.12 + 0.76 * hashInt2(cx, cy, seedInt ^ 0x5a17);
      jy[k] = 0.12 + 0.76 * hashInt2(cx + 911, cy - 313, seedInt ^ 0x2f19);
      ids[k] = hashInt2(cx + 17, cy - 29, seedInt ^ 0x7b3d);
    }
  }
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y += 1) {
    const v = (y + 0.5) / S;
    const gy = Math.floor(v * C);
    for (let x = 0; x < S; x += 1) {
      const u = (x + 0.5) / S;
      const gx = Math.floor(u * C);
      let f1 = 1e9;
      let f2 = 1e9;
      let pid = 0;
      for (let oy = -1; oy <= 1; oy += 1) {
        const wy = gy + oy;
        const ry = ((wy % C) + C) % C;
        for (let ox = -1; ox <= 1; ox += 1) {
          const wx = gx + ox;
          const rx = ((wx % C) + C) % C;
          const k = ry * C + rx;
          const dx = (wx + jx[k]) / C - u;
          const dy = (wy + jy[k]) / C - v;
          const d2 = dx * dx + dy * dy;
          if (d2 < f1) { f2 = f1; f1 = d2; pid = ids[k]; }
          else if (d2 < f2) f2 = d2;
        }
      }
      const edge = Math.sqrt(f2) - Math.sqrt(f1);
      // Crack span is defined in texel widths so bilinear + mip filtering never erases it.
      const crack = 1 - localSmoothstep(texelUV * 0.6, texelUV * 2.2, edge);
      const rim = Math.max(0, (1 - localSmoothstep(texelUV * 2.0, texelUV * 6.0, edge)) - crack * 0.5);
      const o = (y * S + x) * 4;
      data[o] = Math.round(crack * 255);
      data[o + 1] = Math.round(pid * 255);
      data[o + 2] = Math.round(rim * 255);
      data[o + 3] = 255;
    }
  }
  if (saltPixelCache.size >= 6) {
    const oldest = saltPixelCache.keys().next().value;
    if (oldest !== undefined) saltPixelCache.delete(oldest);
  }
  saltPixelCache.set(key, data);
  return data;
}

function makeSaltCrustTexture(seed: number, size: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(getSaltCrustPixels(seed, size), size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

function makeTerrainMaterial(shared: TerrainUniformBundle, saltMap: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: TERRAIN_VERTEX,
    fragmentShader: TERRAIN_FRAGMENT,
    uniforms: {
      uSunDir: shared.uSunDir,
      uSunColor: shared.uSunColor,
      uSkyColor: shared.uSkyColor,
      uGroundColor: shared.uGroundColor,
      uHazeColor: shared.uHazeColor,
      uCloudFogColor: shared.uCloudFogColor,
      uSunIntensity: shared.uSunIntensity,
      uHemiIntensity: shared.uHemiIntensity,
      uHazeDensity: shared.uHazeDensity,
      uInCloud: shared.uInCloud,
      uCloudShadowStrength: shared.uCloudShadowStrength,
      uShadowCenter: shared.uShadowCenter,
      uShadowSize: shared.uShadowSize,
      uShadowMap: shared.uShadowMap,
      uSaltMap: { value: saltMap },
      uRenderOrigin: shared.uRenderOrigin,
      uTime: shared.uTime,
      uDetailScale: shared.uDetailScale,
      uBumpStrength: { value: ENV_VISUAL_TUNING.terrain.bumpStrength },
      uCrackCellM: { value: ENV_VISUAL_TUNING.terrain.crackCellM },
      uCrackStrength: { value: ENV_VISUAL_TUNING.terrain.crackStrength },
      uSnowLineM: { value: ENV_VISUAL_TUNING.terrain.snowLineM },
      uWetBandM: { value: ENV_VISUAL_TUNING.terrain.wetShoreBandM },
      uSunInscatter: { value: ENV_VISUAL_TUNING.terrain.sunInscatter },
      uMarkOpacity: { value: ENV_VISUAL_TUNING.terrain.calibrationMarkOpacity },
      uCutHalf: { value: -1 },
      uCutCenter: { value: new THREE.Vector2(0, 0) },
    },
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 2,
    fog: false,
  });
}

interface RingBuildResult {
  geometry: THREE.BufferGeometry;
  triangles: number;
}

/** Build a full grid ring geometry (top + optional outer skirt) for the given snapped centre. */
function buildStaticRingGeometry(
  N: number, s: number, cx: number, cz: number, skirtM: number, seed: number,
  dropCenterX: number | null, dropCenterZ: number | null,
): RingBuildResult {
  const W = N + 1;
  const V = W * W;
  const hs = new Float32Array(V);
  const half = N / 2;
  for (let j = 0; j <= N; j += 1) {
    const wz = cz + (j - half) * s;
    for (let i = 0; i <= N; i += 1) {
      const wx = cx + (i - half) * s;
      let h = sampleTerrainHeightM(wx, wz, seed);
      if (dropCenterX !== null && dropCenterZ !== null) {
        h -= curvatureDropM(Math.hypot(wx - dropCenterX, wz - dropCenterZ));
      }
      hs[j * W + i] = h;
    }
  }
  const normals = new Float32Array(V * 3);
  computeNormals(hs, N, s, normals);

  const segs = skirtM > 0 ? perimeterSegments(N) : [];
  const skirtVerts = segs.length * 2;
  const positions = new Float32Array((V + skirtVerts) * 3);
  const normArr = new Float32Array((V + skirtVerts) * 3);
  for (let j = 0; j <= N; j += 1) {
    for (let i = 0; i <= N; i += 1) {
      const k = j * W + i;
      positions[k * 3] = (i - half) * s;
      positions[k * 3 + 1] = hs[k];
      positions[k * 3 + 2] = (j - half) * s;
      normArr[k * 3] = normals[k * 3];
      normArr[k * 3 + 1] = normals[k * 3 + 1];
      normArr[k * 3 + 2] = normals[k * 3 + 2];
    }
  }
  // Top-grid indices (two triangles per cell, CCW when viewed from above).
  const topTri = N * N * 2;
  const index = new Uint32Array(topTri * 3 + segs.length * 6);
  let p = 0;
  for (let j = 0; j < N; j += 1) {
    for (let i = 0; i < N; i += 1) {
      const a = j * W + i;
      const b = a + 1;
      const c = a + W;
      const d = c + 1;
      index[p++] = a; index[p++] = c; index[p++] = b;
      index[p++] = b; index[p++] = c; index[p++] = d;
    }
  }
  // Skirt strip vertices.
  for (let k = 0; k < segs.length; k += 1) {
    const [a, b] = segs[k];
    for (let e = 0; e < 2; e += 1) {
      const top = e === 0 ? a : b;
      const v = V + k * 2 + e;
      positions[v * 3] = positions[top * 3];
      positions[v * 3 + 1] = positions[top * 3 + 1] - skirtM;
      positions[v * 3 + 2] = positions[top * 3 + 2];
      normArr[v * 3] = normals[top * 3];
      normArr[v * 3 + 1] = normals[top * 3 + 1];
      normArr[v * 3 + 2] = normals[top * 3 + 2];
    }
    const aB = V + k * 2;
    const bB = aB + 1;
    index[p++] = a; index[p++] = b; index[p++] = bB;
    index[p++] = a; index[p++] = bB; index[p++] = aB;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), Math.SQRT2 * half * s + 5000);
  return { geometry, triangles: index.length / 3 };
}

class StaticRing {
  readonly index: number;
  readonly N: number;
  readonly s: number;
  readonly H: number;
  readonly skirtM: number;
  readonly material: THREE.ShaderMaterial;
  readonly mesh: THREE.Mesh;
  centerX = Number.NaN;
  centerZ = Number.NaN;
  dropKey = Number.NaN;
  triangles = 0;
  geometry: THREE.BufferGeometry | null = null;

  constructor(index: number, spec: TerrainRingSpec, shared: TerrainUniformBundle, saltMap: THREE.Texture) {
    this.index = index;
    this.N = spec.cells;
    this.s = spec.spacingM;
    this.H = (spec.cells * spec.spacingM) / 2;
    this.skirtM = spec.skirtM;
    this.material = makeTerrainMaterial(shared, saltMap);
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = true;
    this.mesh.renderOrder = 0;
    this.mesh.name = 'env-terrain-ring-' + index;
  }

  rebuild(cx: number, cz: number, seed: number, dropCx: number | null, dropCz: number | null, dropKey: number): void {
    const res = buildStaticRingGeometry(this.N, this.s, cx, cz, this.skirtM, seed, dropCx, dropCz);
    if (this.geometry) this.geometry.dispose();
    this.geometry = res.geometry;
    this.mesh.geometry = res.geometry;
    this.triangles = res.triangles;
    this.centerX = cx;
    this.centerZ = cz;
    this.dropKey = dropKey;
  }

  dispose(): void {
    if (this.geometry) this.geometry.dispose();
    this.geometry = null;
    this.material.dispose();
  }
}

/**
 * Ring 0: dense inner grid that follows the camera cell-by-cell. Heights are shifted
 * incrementally when the snapped centre moves by one cell, so crossing a cell boundary only
 * samples two new edge rows instead of rebuilding the whole grid.
 */
class InnerRing {
  readonly index = 0;
  readonly N: number;
  readonly s: number;
  readonly H: number;
  readonly skirtM: number;
  readonly material: THREE.ShaderMaterial;
  readonly mesh: THREE.Mesh;
  readonly W: number;
  readonly V: number;
  readonly segs: Array<[number, number]>;
  cellX = 0;
  cellZ = 0;
  initialized = false;
  heights: Float32Array;
  scratch: Float32Array;
  normals: Float32Array;
  positions: Float32Array;
  normArr: Float32Array;
  geometry: THREE.BufferGeometry;
  triangles: number;

  constructor(spec: TerrainRingSpec, shared: TerrainUniformBundle, saltMap: THREE.Texture) {
    this.N = spec.cells;
    this.s = spec.spacingM;
    this.H = (spec.cells * spec.spacingM) / 2;
    this.skirtM = spec.skirtM;
    this.W = this.N + 1;
    this.V = this.W * this.W;
    this.material = makeTerrainMaterial(shared, saltMap);
    this.segs = perimeterSegments(this.N);
    this.heights = new Float32Array(this.V);
    this.scratch = new Float32Array(this.V);
    this.normals = new Float32Array(this.V * 3);
    const skirtVerts = this.segs.length * 2;
    this.positions = new Float32Array((this.V + skirtVerts) * 3);
    this.normArr = new Float32Array((this.V + skirtVerts) * 3);
    const half = this.N / 2;
    for (let j = 0; j <= this.N; j += 1) {
      for (let i = 0; i <= this.N; i += 1) {
        const k = j * this.W + i;
        this.positions[k * 3] = (i - half) * this.s;
        this.positions[k * 3 + 2] = (j - half) * this.s;
      }
    }
    for (let k = 0; k < this.segs.length; k += 1) {
      for (let e = 0; e < 2; e += 1) {
        const top = this.segs[k][e];
        const v = this.V + k * 2 + e;
        this.positions[v * 3] = this.positions[top * 3];
        this.positions[v * 3 + 2] = this.positions[top * 3 + 2];
      }
    }
    const topTri = this.N * this.N * 2;
    const index = new Uint32Array(topTri * 3 + this.segs.length * 6);
    let p = 0;
    for (let j = 0; j < this.N; j += 1) {
      for (let i = 0; i < this.N; i += 1) {
        const a = j * this.W + i;
        const b = a + 1;
        const c = a + this.W;
        const d = c + 1;
        index[p++] = a; index[p++] = c; index[p++] = b;
        index[p++] = b; index[p++] = c; index[p++] = d;
      }
    }
    for (let k = 0; k < this.segs.length; k += 1) {
      const [a, b] = this.segs[k];
      const aB = this.V + k * 2;
      const bB = aB + 1;
      index[p++] = a; index[p++] = b; index[p++] = bB;
      index[p++] = a; index[p++] = bB; index[p++] = aB;
    }
    this.triangles = index.length / 3;
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(this.normArr, 3));
    this.geometry.setIndex(new THREE.BufferAttribute(index, 1));
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), Math.SQRT2 * this.H + 5000);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'env-terrain-ring-0';
  }

  private sampleAll(cellX: number, cellZ: number, seed: number): void {
    const half = this.N / 2;
    for (let j = 0; j <= this.N; j += 1) {
      const wz = (cellZ + j - half) * this.s;
      for (let i = 0; i <= this.N; i += 1) {
        const wx = (cellX + i - half) * this.s;
        this.heights[j * this.W + i] = sampleTerrainHeightM(wx, wz, seed);
      }
    }
  }

  private writeBuffers(): void {
    const V = this.V;
    for (let k = 0; k < V; k += 1) {
      this.positions[k * 3 + 1] = this.heights[k];
      this.normArr[k * 3] = this.normals[k * 3];
      this.normArr[k * 3 + 1] = this.normals[k * 3 + 1];
      this.normArr[k * 3 + 2] = this.normals[k * 3 + 2];
    }
    for (let k = 0; k < this.segs.length; k += 1) {
      for (let e = 0; e < 2; e += 1) {
        const top = this.segs[k][e];
        const v = V + k * 2 + e;
        this.positions[v * 3 + 1] = this.heights[top] - this.skirtM;
        this.normArr[v * 3] = this.normals[top * 3];
        this.normArr[v * 3 + 1] = this.normals[top * 3 + 1];
        this.normArr[v * 3 + 2] = this.normals[top * 3 + 2];
      }
    }
    const posAttr = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    const nrmAttr = this.geometry.getAttribute('normal') as THREE.BufferAttribute;
    posAttr.needsUpdate = true;
    nrmAttr.needsUpdate = true;
  }

  /** Re-centre on the snapped cell containing the camera. Returns true when heights changed. */
  ensure(camX: number, camZ: number, seed: number): boolean {
    const newCx = Math.round(camX / this.s);
    const newCz = Math.round(camZ / this.s);
    if (this.initialized && newCx === this.cellX && newCz === this.cellZ) {
      return false;
    }
    const dx = newCx - this.cellX;
    const dz = newCz - this.cellZ;
    const first = !this.initialized;
    if (first || Math.abs(dx) > this.N || Math.abs(dz) > this.N) {
      this.cellX = newCx;
      this.cellZ = newCz;
      this.initialized = true;
      this.sampleAll(newCx, newCz, seed);
    } else {
      const W = this.W;
      const old = this.heights;
      const next = this.scratch;
      const half = this.N / 2;
      for (let j = 0; j <= this.N; j += 1) {
        for (let i = 0; i <= this.N; i += 1) {
          const oi = i + dx;
          const oj = j + dz;
          if (oi >= 0 && oi <= this.N && oj >= 0 && oj <= this.N) {
            next[j * W + i] = old[oj * W + oi];
          } else {
            const wx = (newCx + i - half) * this.s;
            const wz = (newCz + j - half) * this.s;
            next[j * W + i] = sampleTerrainHeightM(wx, wz, seed);
          }
        }
      }
      this.scratch = old;
      this.heights = next;
      this.cellX = newCx;
      this.cellZ = newCz;
      this.initialized = true;
    }
    computeNormals(this.heights, this.N, this.s, this.normals);
    this.writeBuffers();
    return true;
  }

  get centerX(): number { return this.cellX * this.s; }
  get centerZ(): number { return this.cellZ * this.s; }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** Terrain sub-system: owns ring meshes + materials and updates them to follow the camera. */
export class TerrainSystem {
  readonly group = new THREE.Group();
  readonly inner: InnerRing;
  readonly rings: StaticRing[] = [];
  readonly tier: QualityTier;
  readonly spec: TerrainTierSpec;
  private readonly seed: number;
  private readonly shared: TerrainUniformBundle;
  readonly saltMap: THREE.DataTexture;

  constructor(seed: number, tier: QualityTier, shared: TerrainUniformBundle) {
    this.seed = seed | 0;
    this.tier = tier;
    this.spec = TERRAIN_TIERS[tier];
    this.shared = shared;
    this.saltMap = makeSaltCrustTexture(this.seed, tier === 'low' ? 256 : 512);
    this.group.name = 'env-terrain';
    this.inner = new InnerRing(this.spec.rings[0], shared, this.saltMap);
    this.group.add(this.inner.mesh);
    for (let i = 1; i < this.spec.rings.length; i += 1) {
      const ring = new StaticRing(i, this.spec.rings[i], shared, this.saltMap);
      this.rings.push(ring);
      this.group.add(ring.mesh);
    }
  }

  get triangles(): number {
    let t = this.inner.triangles;
    for (const r of this.rings) t += r.triangles;
    return t;
  }

  /** Follow the camera (world metres) and rebase render positions. */
  update(camX: number, camZ: number, originX: number, originZ: number): void {
    this.inner.ensure(camX, camZ, this.seed);
    this.inner.mesh.position.set(this.inner.centerX - originX, 0, this.inner.centerZ - originZ);

    const c2x = Math.round(camX / this.spec.rings[2].spacingM) * this.spec.rings[2].spacingM;
    const c2z = Math.round(camZ / this.spec.rings[2].spacingM) * this.spec.rings[2].spacingM;
    const dropKey = c2x * 10000000 + c2z;

    for (const ring of this.rings) {
      const s = ring.s;
      const cx = Math.round(camX / s) * s;
      const cz = Math.round(camZ / s) * s;
      const useDrop = ring.index >= 2;
      const needs = ring.geometry === null || ring.centerX !== cx || ring.centerZ !== cz
        || (useDrop && ring.dropKey !== dropKey);
      if (needs) {
        ring.rebuild(cx, cz, this.seed, useDrop ? c2x : null, useDrop ? c2z : null, useDrop ? dropKey : 0);
      }
      ring.mesh.position.set(ring.centerX - originX, 0, ring.centerZ - originZ);
    }

    // Cut uniforms: each outer ring discards inside the next finer ring's square (slightly
    // shrunk so a sliver of overlap remains under the finer ring's edge, covered by skirts).
    for (let i = 1; i <= this.rings.length; i += 1) {
      const innerRing = i === 1 ? this.inner : this.rings[i - 2];
      const mat = this.rings[i - 1].material;
      (mat.uniforms.uCutCenter.value as THREE.Vector2).set(innerRing.centerX, innerRing.centerZ);
      mat.uniforms.uCutHalf.value = innerRing.H - 1.5 * innerRing.s;
    }
  }

  /** The innermost ring centre is the camera proxy used for curvature drop consistency. */
  get curvatureReference(): { x: number; z: number } {
    return { x: this.rings[1]?.centerX ?? 0, z: this.rings[1]?.centerZ ?? 0 };
  }

  dispose(): void {
    this.group.removeFromParent();
    this.inner.dispose();
    for (const r of this.rings) r.dispose();
    this.saltMap.dispose();
    this.group.clear();
  }
}
