// src/environment/airflow.ts
// Relative-airflow tracers: every streak is integrated in the aircraft-relative frame with
//   d(rel)/dt = -velocityAir + gustOffset
// where gustOffset is the local gust from the shared sampleWindField() field, mean-centred and
// anchored to the WindSample handed to the environment (so the mean flow is exactly
// -velocityAir + wind.gustVelocityWorldMps, and exactly -velocityAir when turbulence is zero).
import * as THREE from 'three';
import type { Vec3, WindConfig, WindSample } from '../shared/contracts';
import { clamp } from '../shared/math';
import { mulberry32 } from '../shared/prng';
import { sampleWindField } from '../shared/wind';
import { AIRFLOW_FRAGMENT, AIRFLOW_VERTEX } from './shaders';

export const AIRFLOW_MAX_STREAKS = 1600;
export const AIRFLOW_BOX_HALF = { x: 72, y: 26, z: 72 } as const;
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

function wrap(value: number, half: number): number {
  const span = half * 2;
  let v = (value + half) % span;
  if (v < 0) v += span;
  return v - half;
}

export class AirflowSystem {
  readonly group = new THREE.Group();
  readonly mesh: THREE.LineSegments;
  private readonly seed: number;
  private readonly windSeed: number;
  private readonly windEnabled: boolean;
  private readonly altGain: number;
  private readonly baseEast: number;
  private readonly baseNorth: number;

  private readonly relX = new Float32Array(AIRFLOW_MAX_STREAKS);
  private readonly relY = new Float32Array(AIRFLOW_MAX_STREAKS);
  private readonly relZ = new Float32Array(AIRFLOW_MAX_STREAKS);
  private readonly initX = new Float32Array(AIRFLOW_MAX_STREAKS);
  private readonly initY = new Float32Array(AIRFLOW_MAX_STREAKS);
  private readonly initZ = new Float32Array(AIRFLOW_MAX_STREAKS);
  private readonly gustX = new Float32Array(AIRFLOW_MAX_STREAKS);
  private readonly gustY = new Float32Array(AIRFLOW_MAX_STREAKS);
  private readonly gustZ = new Float32Array(AIRFLOW_MAX_STREAKS);
  private readonly relVx = new Float32Array(AIRFLOW_MAX_STREAKS);
  private readonly relVy = new Float32Array(AIRFLOW_MAX_STREAKS);
  private readonly relVz = new Float32Array(AIRFLOW_MAX_STREAKS);

  private readonly positions: Float32Array;
  private readonly alphas: Float32Array;
  private readonly tints: Float32Array;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;

  private initialized = false;
  private lastTime = Number.NaN;
  activeCount = 0;
  readonly meanRelativeFlow: Vec3 = { x: 0, y: 0, z: 0 };

  constructor(seed: number, windConfig: WindConfig) {
    this.seed = seed | 0;
    this.windSeed = windConfig.seed | 0;
    this.windEnabled = windConfig.enabled;
    this.altGain = windConfig.altitudeGainPer10km;
    this.baseEast = windConfig.prevailingEastMps;
    this.baseNorth = windConfig.prevailingNorthMps;
    const rng = mulberry32((this.seed ^ 0x9e3779b9) | 0);
    for (let i = 0; i < AIRFLOW_MAX_STREAKS; i += 1) {
      this.initX[i] = (rng() * 2 - 1) * AIRFLOW_BOX_HALF.x;
      this.initY[i] = (rng() * 2 - 1) * AIRFLOW_BOX_HALF.y;
      this.initZ[i] = (rng() * 2 - 1) * AIRFLOW_BOX_HALF.z;
    }
    this.relX.set(this.initX);
    this.relY.set(this.initY);
    this.relZ.set(this.initZ);

    this.positions = new Float32Array(AIRFLOW_MAX_STREAKS * 2 * 3);
    this.alphas = new Float32Array(AIRFLOW_MAX_STREAKS * 2);
    this.tints = new Float32Array(AIRFLOW_MAX_STREAKS * 2 * 3);
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    this.geometry.setAttribute('aTint', new THREE.BufferAttribute(this.tints, 3));
    this.geometry.setDrawRange(0, 0);
    this.material = new THREE.ShaderMaterial({
      vertexShader: AIRFLOW_VERTEX,
      fragmentShader: AIRFLOW_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      fog: false,
    });
    this.mesh = new THREE.LineSegments(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 40;
    this.mesh.name = 'env-airflow-streaks';
    this.mesh.visible = false;
    this.group.name = 'env-airflow';
    this.group.add(this.mesh);
  }

  /** Deterministic reset of every tracer to its seeded initial position. */
  reset(): void {
    this.relX.set(this.initX);
    this.relY.set(this.initY);
    this.relZ.set(this.initZ);
    this.initialized = false;
  }

  update(p: AirflowUpdateParams): void {
    const active = Math.max(0, Math.min(AIRFLOW_MAX_STREAKS, Math.floor(p.activeCount)));
    this.mesh.visible = p.visible && active > 0;
    if (!p.visible || active === 0) {
      this.activeCount = 0;
      this.meanRelativeFlow.x = 0;
      this.meanRelativeFlow.y = 0;
      this.meanRelativeFlow.z = 0;
      this.geometry.setDrawRange(0, 0);
      this.lastTime = p.timeSimS;
      return;
    }

    const t = Number.isFinite(p.timeSimS) ? p.timeSimS : 0;
    if (!this.initialized || p.reset || t < this.lastTime) {
      this.relX.set(this.initX);
      this.relY.set(this.initY);
      this.relZ.set(this.initZ);
      this.initialized = true;
      this.lastTime = t;
    }
    const dt = clamp(Number.isFinite(p.dtS) ? p.dtS : 0, 0, 0.1);
    this.lastTime = t;

    const vax = Number.isFinite(p.velocityAirMps.x) ? p.velocityAirMps.x : 0;
    const vay = Number.isFinite(p.velocityAirMps.y) ? p.velocityAirMps.y : 0;
    const vaz = Number.isFinite(p.velocityAirMps.z) ? p.velocityAirMps.z : 0;
    const turb = clamp(p.wind.turbulenceIntensity, 0, 1);
    const gustAX = Number.isFinite(p.wind.gustVelocityWorldMps.x) ? p.wind.gustVelocityWorldMps.x : 0;
    const gustAY = Number.isFinite(p.wind.gustVelocityWorldMps.y) ? p.wind.gustVelocityWorldMps.y : 0;
    const gustAZ = Number.isFinite(p.wind.gustVelocityWorldMps.z) ? p.wind.gustVelocityWorldMps.z : 0;

    // Shared wind config for the local gust pattern. Turbulence always follows the WindSample
    // handed in by the simulation; prevailing components/seed come from the environment config.
    const cfg: WindConfig = {
      enabled: this.windEnabled,
      prevailingEastMps: this.baseEast,
      prevailingNorthMps: this.baseNorth,
      turbulence: turb,
      altitudeGainPer10km: this.altGain,
      seed: this.windSeed,
    };

    // Pass 1: sample the shared gust field at each tracer's world position and take its mean.
    let mgx = 0;
    let mgy = 0;
    let mgz = 0;
    if (turb > 0) {
      for (let i = 0; i < active; i += 1) {
        const pos = {
          x: p.aircraftWorldX + this.relX[i],
          y: p.aircraftWorldY + this.relY[i],
          z: p.aircraftWorldZ + this.relZ[i],
        };
        const g = sampleWindField(pos, t, cfg).gustVelocityWorldMps;
        this.gustX[i] = g.x;
        this.gustY[i] = g.y;
        this.gustZ[i] = g.z;
        mgx += g.x;
        mgy += g.y;
        mgz += g.z;
      }
      mgx /= active; mgy /= active; mgz /= active;
    } else {
      for (let i = 0; i < active; i += 1) { this.gustX[i] = 0; this.gustY[i] = 0; this.gustZ[i] = 0; }
    }
    // Anchoring bias so that the particle-mean gust equals the WindSample gust at the aircraft.
    const biasX = gustAX - mgx;
    const biasY = gustAY - mgy;
    const biasZ = gustAZ - mgz;

    const maxGust = 12 * turb;
    const positions = this.positions;
    const alphas = this.alphas;
    const tints = this.tints;
    const baseR = 0.22, baseG = 0.72, baseB = 0.95;
    const warmR = 1.0, warmG = 0.62, warmB = 0.22;

    let sumVx = 0, sumVy = 0, sumVz = 0;
    for (let i = 0; i < active; i += 1) {
      const gx = turb > 0 ? this.gustX[i] + biasX : 0;
      const gy = turb > 0 ? this.gustY[i] + biasY : 0;
      const gz = turb > 0 ? this.gustZ[i] + biasZ : 0;
      const rvx = -vax + gx;
      const rvy = -vay + gy;
      const rvz = -vaz + gz;
      this.relVx[i] = rvx;
      this.relVy[i] = rvy;
      this.relVz[i] = rvz;
      sumVx += rvx; sumVy += rvy; sumVz += rvz;

      // Advance and wrap in the aircraft-relative box.
      this.relX[i] = wrap(this.relX[i] + rvx * dt, AIRFLOW_BOX_HALF.x);
      this.relY[i] = wrap(this.relY[i] + rvy * dt, AIRFLOW_BOX_HALF.y);
      this.relZ[i] = wrap(this.relZ[i] + rvz * dt, AIRFLOW_BOX_HALF.z);

      const speed = Math.hypot(rvx, rvy, rvz);
      const inv = speed > 1e-6 ? 1 / speed : 0;
      const len = clamp(speed * 0.06, 1.5, 18);
      const dx = rvx * inv, dy = rvy * inv, dz = rvz * inv;
      const hx = this.relX[i], hy = this.relY[i], hz = this.relZ[i];
      const tx = hx - dx * len, ty = hy - dy * len, tz = hz - dz * len;
      const o = i * 6;
      // tail vertex
      positions[o] = tx; positions[o + 1] = ty; positions[o + 2] = tz;
      // head vertex
      positions[o + 3] = hx; positions[o + 4] = hy; positions[o + 5] = hz;
      const a = i * 2;
      alphas[a] = 0.02;
      alphas[a + 1] = 1.0;

      // Gust legibility: streaks warm toward amber when the local gust is strong.
      const gm = maxGust > 0 ? clamp(Math.hypot(gx - gustAX, gy - gustAY, gz - gustAZ) / (maxGust * 0.8), 0, 1) : 0;
      const tr = baseR + (warmR - baseR) * gm;
      const tg = baseG + (warmG - baseG) * gm;
      const tb = baseB + (warmB - baseB) * gm;
      const c = i * 6;
      tints[c] = tr * 0.25; tints[c + 1] = tg * 0.25; tints[c + 2] = tb * 0.25;
      tints[c + 3] = tr; tints[c + 4] = tg; tints[c + 5] = tb;
    }

    this.activeCount = active;
    this.meanRelativeFlow.x = sumVx / active;
    this.meanRelativeFlow.y = sumVy / active;
    this.meanRelativeFlow.z = sumVz / active;

    this.geometry.setDrawRange(0, active * 2);
    (this.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('aTint') as THREE.BufferAttribute).needsUpdate = true;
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

