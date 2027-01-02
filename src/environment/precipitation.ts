// src/environment/precipitation.ts
// Camera-following instanced precipitation: rain streaks and snow flakes are animated in the
// vertex shader inside a wrapped world-space box, drawn only while a weather preset asks for it.
import * as THREE from 'three';
import type { QualityTier } from '../shared/contracts';
import { clamp } from '../shared/math';
import { mulberry32 } from '../shared/prng';
import type { PrecipitationKind } from '../shared/weather';
import type { EnvUniforms } from './uniforms';

export const PRECIPITATION_MAX_PARTICLES = 2400;
export const PRECIPITATION_COUNTS: Readonly<Record<QualityTier, Readonly<Record<'rain' | 'snow', number>>>> = {
  high: { rain: 2400, snow: 1700 },
  medium: { rain: 1500, snow: 1100 },
  low: { rain: 700, snow: 550 },
};

export interface PrecipitationUpdate {
  kind: PrecipitationKind;
  intensity: number;
  quality: QualityTier;
  cameraRenderX: number;
  cameraRenderY: number;
  cameraRenderZ: number;
  forwardX: number;
  forwardY: number;
  forwardZ: number;
  windEastMps: number;
  windNorthMps: number;
  dtS: number;
}

const QUAD_POS = new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]);
const QUAD_UV = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);
const QUAD_INDEX = new Uint16Array([0, 1, 2, 0, 2, 3]);
const BOX_SIZE = new THREE.Vector3(110, 66, 110);

export const PRECIPITATION_VERTEX = /* glsl */ `
attribute vec4 aSeed;
uniform float uWeatherTime;
uniform float uSnowMode;
uniform vec3 uBoxSize;
uniform vec3 uCenter;
uniform vec2 uWind;
varying vec2 vUv;
varying float vDist;
varying float vShade;
void main() {
  vUv = uv;
  vShade = aSeed.x;
  float pSeed = aSeed.w;
  vec3 base = aSeed.xyz * uBoxSize;
  float fall = mix(20.0 + 8.0 * pSeed, 1.2 + 1.5 * pSeed, uSnowMode);
  float driftK = mix(0.10, 0.09, uSnowMode);
  vec3 p = base;
  p.y -= fall * uWeatherTime;
  p.x += uWind.x * driftK * uWeatherTime;
  p.z += uWind.y * driftK * uWeatherTime;
  float flutter = uSnowMode * (0.7 + 0.6 * pSeed);
  p.x += sin(uWeatherTime * (0.8 + 1.1 * pSeed) + aSeed.w * 43.0) * flutter;
  p.z += cos(uWeatherTime * (0.6 + 0.9 * aSeed.x) + aSeed.y * 37.0) * flutter;
  p = mod(p - uCenter, uBoxSize) - 0.5 * uBoxSize + uCenter;
  vec3 toCam = cameraPosition - p;
  float dist = length(toCam);
  vec3 viewDir = toCam / max(dist, 0.001);
  vec3 fallDir = normalize(vec3(uWind.x * driftK, -fall, uWind.y * driftK));
  vec3 rainSide = normalize(cross(fallDir, viewDir) + vec3(1e-5, 0.0, 0.0));
  vec3 snowRight = normalize(cross(vec3(0.0, 1.0, 0.0), viewDir) + vec3(1e-5, 0.0, 0.0));
  vec3 snowUp = normalize(cross(viewDir, snowRight));
  float rainWidth = 0.024 + 0.032 * pSeed;
  float rainLength = 1.3 + 1.3 * pSeed;
  float snowSize = 0.09 + 0.13 * fract(pSeed * 7.3 + aSeed.x * 5.1);
  vec3 sideVec = mix(rainSide, snowRight, uSnowMode);
  vec3 upVec = mix(fallDir, snowUp, uSnowMode);
  float width = mix(rainWidth, snowSize, uSnowMode);
  float lengthV = mix(rainLength, snowSize, uSnowMode);
  vec3 worldPos = p + sideVec * position.x * width + upVec * position.y * lengthV;
  vDist = dist;
  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

export const PRECIPITATION_FRAGMENT = /* glsl */ `
precision highp float;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform float uHemiIntensity;
uniform vec3 uHazeColor;
uniform float uLightning;
uniform float uSnowMode;
uniform float uOpacity;
varying vec2 vUv;
varying float vDist;
varying float vShade;
void main() {
  float mask;
  if (uSnowMode > 0.5) {
    vec2 q = vUv * 2.0 - 1.0;
    float r = length(q);
    float core = 1.0 - smoothstep(0.30, 1.0, r);
    float grain = 0.78 + 0.22 * sin((q.x + q.y) * 9.0 + vShade * 21.0);
    mask = core * grain;
  } else {
    float across = 1.0 - abs(vUv.x * 2.0 - 1.0);
    float along = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.70, 1.0, vUv.y));
    mask = smoothstep(0.0, 0.80, across) * along;
  }
  if (mask < 0.012) discard;
  float nearFade = smoothstep(0.45, 1.8, vDist);
  float alpha = clamp(mask * uOpacity * nearFade, 0.0, 1.0);
  vec3 lightCol = mix(uHazeColor * 0.95, uSunColor * (0.42 + 0.20 * uSunIntensity), 0.5);
  lightCol += vec3(0.12, 0.15, 0.19) * uHemiIntensity;
  lightCol += vec3(0.55, 0.70, 1.0) * uLightning * 1.25;
  vec3 col = mix(lightCol * vec3(0.72, 0.82, 0.96), vec3(0.95, 0.97, 1.0), uSnowMode);
  col *= mix(0.82, 1.04, vShade);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class PrecipitationSystem {
  readonly group = new THREE.Group();
  private readonly shared: EnvUniforms;
  private readonly seeds: Float32Array;
  private geometry: THREE.InstancedBufferGeometry | null = null;
  private material: THREE.ShaderMaterial | null = null;
  private mesh: THREE.Mesh | null = null;
  private timeS = 0;
  private active = 0;
  private activeKind: PrecipitationKind = 'none';

  constructor(shared: EnvUniforms) {
    this.shared = shared;
    this.group.name = 'env-precipitation';
    const rng = mulberry32(0x51f15e);
    this.seeds = new Float32Array(PRECIPITATION_MAX_PARTICLES * 4);
    for (let i = 0; i < this.seeds.length; i += 1) this.seeds[i] = rng();
  }

  private createResources(): void {
    if (this.mesh) return;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(QUAD_POS, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(QUAD_UV, 2));
    geo.setIndex(new THREE.BufferAttribute(QUAD_INDEX, 1));
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(this.seeds, 4));
    geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      vertexShader: PRECIPITATION_VERTEX,
      fragmentShader: PRECIPITATION_FRAGMENT,
      uniforms: {
        uWeatherTime: { value: 0 },
        uSnowMode: { value: 0 },
        uBoxSize: { value: BOX_SIZE.clone() },
        uCenter: { value: new THREE.Vector3() },
        uWind: { value: new THREE.Vector2() },
        uOpacity: { value: 0 },
        uSunColor: this.shared.uSunColor,
        uSunIntensity: this.shared.uSunIntensity,
        uHemiIntensity: this.shared.uHemiIntensity,
        uHazeColor: this.shared.uHazeColor,
        uLightning: this.shared.uLightning,
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
      fog: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'env-precipitation-mesh';
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = 30;
    this.group.add(mesh);
    this.geometry = geo;
    this.material = mat;
    this.mesh = mesh;
  }

  update(o: PrecipitationUpdate): void {
    const dt = clamp(Number.isFinite(o.dtS) ? o.dtS : 0, 0, 0.1);
    this.timeS += dt;
    if (o.kind === 'none' || !(o.intensity > 0.001)) {
      this.group.visible = false;
      if (this.mesh) this.mesh.visible = false;
      this.active = 0;
      this.activeKind = 'none';
      return;
    }
    this.createResources();
    const geo = this.geometry!;
    const mat = this.material!;
    const counts = PRECIPITATION_COUNTS[o.quality] ?? PRECIPITATION_COUNTS.high;
    const strength = clamp(o.intensity, 0, 1);
    const base = o.kind === 'snow' ? counts.snow : counts.rain;
    const count = Math.max(1, Math.round(base * (0.35 + 0.65 * strength)));
    geo.instanceCount = count;
    this.active = count;
    this.activeKind = o.kind;
    this.group.visible = true;
    if (this.mesh) this.mesh.visible = true;
    const u = mat.uniforms;
    u.uWeatherTime.value = this.timeS;
    u.uSnowMode.value = o.kind === 'snow' ? 1 : 0;
    u.uOpacity.value = (o.kind === 'snow' ? 0.92 : 0.66) * (0.45 + 0.55 * strength);
    (u.uWind.value as THREE.Vector2).set(
      clamp(Number.isFinite(o.windEastMps) ? o.windEastMps : 0, -40, 40),
      -clamp(Number.isFinite(o.windNorthMps) ? o.windNorthMps : 0, -40, 40),
    );
    const cx = o.cameraRenderX + o.forwardX * BOX_SIZE.z * 0.28;
    const cy = o.cameraRenderY + o.forwardY * BOX_SIZE.z * 0.28 + 3;
    const cz = o.cameraRenderZ + o.forwardZ * BOX_SIZE.z * 0.28;
    const center = u.uCenter.value as THREE.Vector3;
    if (Number.isFinite(cx) && Number.isFinite(cy) && Number.isFinite(cz)) center.set(cx, cy, cz);
  }

  get activeCount(): number {
    return this.group.visible ? this.active : 0;
  }

  get kind(): PrecipitationKind {
    return this.group.visible ? this.activeKind : 'none';
  }

  get triangles(): number {
    return this.activeCount * 2;
  }

  dispose(): void {
    this.group.visible = false;
    this.active = 0;
    this.group.clear();
    if (this.mesh) this.group.remove(this.mesh);
    this.geometry?.dispose();
    this.material?.dispose();
    this.geometry = null;
    this.material = null;
    this.mesh = null;
    this.group.removeFromParent();
  }
}
