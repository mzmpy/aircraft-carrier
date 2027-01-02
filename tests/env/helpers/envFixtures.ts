// tests/env/helpers/envFixtures.ts — shared builders for environment lane tests (no WebGL).
import * as THREE from 'three';
import type {
  AtmosphereSample, EnvironmentUpdateInput, QualityTier, WindConfig, WindSample,
} from '../../../src/shared/contracts';
import { DEFAULT_WIND_CONFIG, QUALITY_TIER_SPECS } from '../../../src/shared/contracts';
import { sampleWindField } from '../../../src/shared/wind';
import type { WeatherId } from '../../../src/shared/weather';

/** Minimal renderer stub: the environment only touches the renderer behind capability guards. */
export function mockRenderer(): THREE.WebGLRenderer {
  return {
    domElement: { width: 1280, height: 720, style: {} },
    capabilities: { isWebGL2: true },
    info: { render: { calls: 0, triangles: 0 } },
  } as unknown as THREE.WebGLRenderer;
}

export function makeCamera(x = 0, y = 420, z = 900): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(50, 1.6, 0.5, 160000);
  cam.position.set(x, y, z);
  return cam;
}

export function makeAtmosphere(altitudeM: number): AtmosphereSample {
  const t = Math.max(216.65, 288.15 - 0.0065 * altitudeM);
  const p = 101325 * Math.pow(t / 288.15, 5.25588);
  return {
    altitudeM,
    temperatureK: t,
    pressurePa: p,
    densityKgM3: p / (287.05287 * t),
    speedOfSoundMps: Math.sqrt(1.4 * 287.05287 * t),
    dynamicViscosityPaS: 1.458e-6 * Math.pow(t, 1.5) / (t + 110.4),
  };
}

export function mergeWind(partial?: Partial<WindConfig>): WindConfig {
  const m = { ...DEFAULT_WIND_CONFIG, ...(partial ?? {}) };
  return { ...m, turbulence: Math.max(0, Math.min(1, m.turbulence)) };
}

export interface InputOptions {
  camera?: THREE.Camera;
  cameraWorld?: { x: number; y: number; z: number };
  origin?: { x: number; y: number; z: number };
  aircraftWorld?: { x: number; y: number; z: number };
  velocityAir?: { x: number; y: number; z: number };
  windConfig?: Partial<WindConfig>;
  wind?: WindSample;
  timeSimS?: number;
  renderDeltaS?: number;
  quality?: QualityTier;
  sunElevationDeg?: number;
  flags?: { airflow?: boolean; clouds?: boolean; cloudShadows?: boolean };
  weather?: WeatherId;
  altitudeM?: number;
}

export function makeInput(o: InputOptions = {}): EnvironmentUpdateInput {
  const camWorld = o.cameraWorld ?? { x: 0, y: 420, z: 900 };
  const origin = o.origin ?? { x: 0, y: 0, z: 0 };
  const aircraftWorld = o.aircraftWorld ?? { x: 0, y: 140, z: 0 };
  const camera = o.camera ?? makeCamera(camWorld.x - origin.x, camWorld.y - origin.y, camWorld.z - origin.z);
  const timeSimS = o.timeSimS ?? 0;
  const cfg = mergeWind(o.windConfig);
  const wind = o.wind ?? sampleWindField(aircraftWorld, timeSimS, cfg);
  return {
    camera,
    cameraPositionWorldM: { ...camWorld },
    renderOriginWorldM: { ...origin },
    aircraftPositionWorldM: { ...aircraftWorld },
    aircraftVelocityAirMps: o.velocityAir ? { ...o.velocityAir } : { x: 12, y: -3, z: -210 },
    aircraftMach: 0.65,
    alphaRad: 0.06,
    betaRad: 0.01,
    atmosphere: makeAtmosphere(o.altitudeM ?? aircraftWorld.y),
    wind,
    timeSimS,
    renderDeltaS: o.renderDeltaS ?? 1 / 60,
    quality: o.quality ?? 'high',
    sunElevationDeg: o.sunElevationDeg ?? 26,
    flags: {
      airflow: o.flags?.airflow ?? true,
      clouds: o.flags?.clouds ?? true,
      cloudShadows: o.flags?.cloudShadows ?? true,
    },
    ...(o.weather !== undefined ? { weather: o.weather } : {}),
  };
}

/** Assert every numeric leaf of a stats-like object is finite; returns a list of bad paths. */
export function nonFinitePaths(obj: unknown, prefix = ''): string[] {
  const bad: string[] = [];
  if (typeof obj === 'number') {
    if (!Number.isFinite(obj)) bad.push(prefix || '<root>');
  } else if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      bad.push(...nonFinitePaths(v, prefix ? prefix + '.' + k : k));
    }
  }
  return bad;
}

export function tierSpec(q: QualityTier) {
  return QUALITY_TIER_SPECS[q];
}
