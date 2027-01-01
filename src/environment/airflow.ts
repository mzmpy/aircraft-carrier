// src/environment/airflow.ts
// Relative-airflow flow-field visualisation. Each active streak is a camera-facing ribbon
// whose centreline is swept analytically through an illustrative aircraft-relative flow field:
//   uniform mean flow (-velocityAir + local gust at the aircraft) + coherent turbulence eddies
//   + a pair of trailing wing-tip vortices, downwash and a setting wake. Streaks are split into
//   laminar streamlines / vortex-core filaments / wake-eddy tracers so every role stays legible.
// The ribbon vertex shader integrates nothing frame-to-frame, so the visual is continuous with
// no particle wrap pops and no per-frame CPU geometry churn. Mean-flow statistics still follow
// the WindSample exactly: meanRelativeFlow = -velocityAir + gust when turbulence > 0, and
// exactly -velocityAir when turbulence is zero.
import * as THREE from 'three';
import type { Vec3, WindConfig, WindSample } from '../shared/contracts';
import { clamp } from '../shared/math';
import { mulberry32 } from '../shared/prng';
import { sampleWindField } from '../shared/wind';
import { AIRFLOW_FRAGMENT, AIRFLOW_VERTEX } from './shaders';

export const AIRFLOW_MAX_STREAKS = 1600;
export const AIRFLOW_BOX_HALF = { x: 72, y: 26, z: 72 } as const;
/** Segments used to tessellate every streamline ribbon (one instanced draw call). */
export const AIRFLOW_RIBBON_SEGMENTS = 14;

export interface AirflowUpdateParams {
  dtS: number;
  timeSimS: number;
  velocityAirMps: Vec3;
  wind: WindSample;
  aircraftWorldX: number;
  aircraftWorldY: number;
  aircraftWorldZ: number;
  originX: number;
  originY: number;
  originZ: number;
  activeCount: number;
  visible: boolean;
  reset: boolean;
}

const PROBE_COUNT = 24;
const STREAM_SPAN_M = 96;

function clampFinite(v: number, fallback = 0): number {
  return Number.isFinite(v) ? v : fallback;
}

function makeRibbonGeometry(capacity: number): THREE.InstancedBufferGeometry {
  const seg = AIRFLOW_RIBBON_SEGMENTS;
  const positions = new Float32Array((seg + 1) * 2 * 3);
  const uvs = new Float32Array((seg + 1) * 2 * 2);
  const indices: number[] = [];
  for (let j = 0; j <= seg; j += 1) {
    const t = j / seg;
    for (let side = 0; side < 2; side += 1) {
      const v = (j * 2 + side) * 3;
      const u = (j * 2 + side) * 2;
      positions[v] = t;
      positions[v + 1] = side === 0 ? -1 : 1;
      positions[v + 2] = 0;
      uvs[u] = t;
      uvs[u + 1] = side === 0 ? -1 : 1;
    }
    if (j < seg) {
      const a = j * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  const seeds = new Float32Array(capacity * 4);
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  const kinds = new Float32Array(capacity);
  geo.setAttribute('aKind', new THREE.InstancedBufferAttribute(kinds, 1));
  geo.instanceCount = 0;
  return geo;
}

export class AirflowSystem {
  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh;
  private readonly seed: number;
  private readonly windSeed: number;
  private readonly windEnabled: boolean;
  private readonly altGain: number;
  private readonly baseEast: number;
  private readonly baseNorth: number;
  private readonly seedData: Float32Array;
  private readonly kindData: Float32Array;
  private readonly probeX = new Float32Array(PROBE_COUNT);
  private readonly probeY = new Float32Array(PROBE_COUNT);
  private readonly probeZ = new Float32Array(PROBE_COUNT);
  private readonly probeGx = new Float32Array(PROBE_COUNT);
  private readonly probeGy = new Float32Array(PROBE_COUNT);
  private readonly probeGz = new Float32Array(PROBE_COUNT);

  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  activeCount = 0;
  readonly meanRelativeFlow: Vec3 = { x: 0, y: 0, z: 0 };

  /** Ribbon triangles submitted when visible (two triangles per ribbon segment). */
  get triangles(): number {
    return this.mesh.visible ? this.activeCount * AIRFLOW_RIBBON_SEGMENTS * 2 : 0;
  }

  constructor(seed: number, windConfig: WindConfig) {
    this.seed = seed | 0;
    this.windSeed = windConfig.seed | 0;
    this.windEnabled = windConfig.enabled;
    this.altGain = windConfig.altitudeGainPer10km;
    this.baseEast = windConfig.prevailingEastMps;
    this.baseNorth = windConfig.prevailingNorthMps;
    const rng = mulberry32((this.seed ^ 0x9e3779b9) | 0);
    this.seedData = new Float32Array(AIRFLOW_MAX_STREAKS * 4);
    this.kindData = new Float32Array(AIRFLOW_MAX_STREAKS);
    // Three roles interleaved per 10 streaks so every quality tier (400 / 900 / 1600 streaks)
    // keeps the same mix: 6 laminar streamlines, 3 wing-tip vortex filaments, 1 wake-eddy streak.
    for (let i = 0; i < AIRFLOW_MAX_STREAKS; i += 1) {
      const o = i * 4;
      const role = i % 10;
      const kind = role < 6 ? 0 : role < 9 ? 1 : 2;
      let x0: number;
      let y0: number;
      if (kind === 1) {
        // Seed a tight bundle around each wing-tip vortex core (x = +-9.7 m, y = -0.8 m).
        const side = rng() < 0.5 ? -1 : 1;
        const radius = 0.35 + 2.85 * Math.pow(rng(), 1.25);
        const phi = rng() * Math.PI * 2;
        x0 = side * 9.7 + Math.cos(phi) * radius;
        y0 = -0.8 + Math.sin(phi) * radius;
      } else if (kind === 0) {
        x0 = (rng() * 2 - 1) * 18.0;
        y0 = (rng() * 2 - 1) * 8.5;
      } else {
        x0 = (rng() * 2 - 1) * 16.0;
        y0 = (rng() * 2 - 1) * 7.5;
      }
      this.seedData[o] = x0 / 29.0;          // lateral seed coordinate (normalised by shader scale)
      this.seedData[o + 1] = y0 / 12.5;      // vertical seed coordinate
      this.seedData[o + 2] = rng();          // streamwise conveyor phase
      this.seedData[o + 3] = rng();          // length / pulse / width phase
      this.kindData[i] = kind;
    }
    for (let i = 0; i < PROBE_COUNT; i += 1) {
      const a = rng() * Math.PI * 2;
      const r = 8 + rng() * 26;
      this.probeX[i] = Math.cos(a) * r;
      this.probeY[i] = (rng() * 2 - 1) * 10;
      this.probeZ[i] = Math.sin(a) * r;
    }
    this.geometry = makeRibbonGeometry(AIRFLOW_MAX_STREAKS);
    (this.geometry.getAttribute('aSeed') as THREE.InstancedBufferAttribute).array.set(this.seedData);
    (this.geometry.getAttribute('aKind') as THREE.InstancedBufferAttribute).array.set(this.kindData);
    this.material = new THREE.ShaderMaterial({
      vertexShader: AIRFLOW_VERTEX,
      fragmentShader: AIRFLOW_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uFlow: { value: new THREE.Vector3(0, 0, 180) },
        uAircraftWorld: { value: new THREE.Vector3() },
        uTurbulence: { value: 0 },
        uTurbEnergy: { value: 0 },
        uConveyor: { value: 0.4 },
        uOpacity: { value: 0.58 },
        uSeedPhase: { value: (seed % 6283) * 0.001 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
      toneMapped: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 40;
    this.mesh.name = 'env-airflow-streaks';
    this.mesh.visible = false;
    this.group.name = 'env-airflow';
    this.group.add(this.mesh);
  }

  /** Streamlines are stateless functions of time and seeds, so a reset simply keeps them ready. */
  reset(): void {
  }

  update(p: AirflowUpdateParams): void {
    const active = Math.max(0, Math.min(AIRFLOW_MAX_STREAKS, Math.floor(p.activeCount)));
    this.mesh.visible = p.visible && active > 0;
    if (!p.visible || active === 0) {
      this.activeCount = 0;
      this.meanRelativeFlow.x = 0;
      this.meanRelativeFlow.y = 0;
      this.meanRelativeFlow.z = 0;
      this.geometry.instanceCount = 0;
      return;
    }

    const t = Number.isFinite(p.timeSimS) ? p.timeSimS : 0;

    const vax = clampFinite(p.velocityAirMps.x);
    const vay = clampFinite(p.velocityAirMps.y);
    const vaz = clampFinite(p.velocityAirMps.z);
    const turb = clamp(clampFinite(p.wind.turbulenceIntensity), 0, 1);
    const gustAX = clampFinite(p.wind.gustVelocityWorldMps.x);
    const gustAY = clampFinite(p.wind.gustVelocityWorldMps.y);
    const gustAZ = clampFinite(p.wind.gustVelocityWorldMps.z);

    // Anchored mean relative flow: exactly -velocityAir when turbulence is zero, and
    // -velocityAir + gust(at aircraft) when the shared wind field is turbulent.
    const useGust = turb > 0;
    const flowX = -vax + (useGust ? gustAX : 0);
    const flowY = -vay + (useGust ? gustAY : 0);
    const flowZ = -vaz + (useGust ? gustAZ : 0);
    this.meanRelativeFlow.x = flowX;
    this.meanRelativeFlow.y = flowY;
    this.meanRelativeFlow.z = flowZ;

    // Local turbulence energy (normalised gust RMS around the airframe) brightens/warms eddies
    // while leaving the anchored mean untouched.
    let energy = 0;
    if (useGust) {
      const cfg: WindConfig = {
        enabled: this.windEnabled,
        prevailingEastMps: this.baseEast,
        prevailingNorthMps: this.baseNorth,
        turbulence: turb,
        altitudeGainPer10km: this.altGain,
        seed: this.windSeed,
      };
      let mgx = 0; let mgy = 0; let mgz = 0;
      for (let i = 0; i < PROBE_COUNT; i += 1) {
        const g = sampleWindField({
          x: p.aircraftWorldX + this.probeX[i],
          y: p.aircraftWorldY + this.probeY[i],
          z: p.aircraftWorldZ + this.probeZ[i],
        }, t, cfg).gustVelocityWorldMps;
        this.probeGx[i] = g.x; this.probeGy[i] = g.y; this.probeGz[i] = g.z;
        mgx += g.x; mgy += g.y; mgz += g.z;
      }
      mgx /= PROBE_COUNT; mgy /= PROBE_COUNT; mgz /= PROBE_COUNT;
      let rms = 0;
      for (let i = 0; i < PROBE_COUNT; i += 1) {
        const dx = this.probeGx[i] - mgx; const dy = this.probeGy[i] - mgy; const dz = this.probeGz[i] - mgz;
        rms += dx * dx + dy * dy + dz * dz;
      }
      rms = Math.sqrt(rms / PROBE_COUNT);
      energy = this.windEnabled ? clamp(rms / Math.max(1e-3, 12 * turb), 0, 1.5) : 0;
    }

    const speed = Math.hypot(flowX, flowY, flowZ);
    const conveyor = clamp((speed * 0.55) / STREAM_SPAN_M, 0.06, 1.3);
    const u = this.material.uniforms;
    u.uTime.value = t;
    (u.uFlow.value as THREE.Vector3).set(flowX, flowY, flowZ);
    (u.uAircraftWorld.value as THREE.Vector3).set(p.aircraftWorldX, p.aircraftWorldY, p.aircraftWorldZ);
    u.uTurbulence.value = turb;
    u.uTurbEnergy.value = energy;
    u.uConveyor.value = conveyor;
    u.uSeedPhase.value = (this.seed % 6283) * 0.001;

    this.activeCount = active;
    this.geometry.instanceCount = active;
    this.mesh.position.set(
      p.aircraftWorldX - p.originX,
      p.aircraftWorldY - p.originY,
      p.aircraftWorldZ - p.originZ,
    );
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.group.removeFromParent();
    this.group.clear();
  }
}
