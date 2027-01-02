// src/environment/uniforms.ts
// Shared uniform value objects: one object per uniform, referenced by every environment material,
// so a single write per frame updates sky, terrain, water, clouds and airflow consistently.
import * as THREE from 'three';

export interface EnvUniforms {
  uSunDir: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uSkyColor: { value: THREE.Color };
  uGroundColor: { value: THREE.Color };
  uHazeColor: { value: THREE.Color };
  uCloudFogColor: { value: THREE.Color };
  uZenith: { value: THREE.Color };
  uHorizon: { value: THREE.Color };
  uSunIntensity: { value: number };
  uHemiIntensity: { value: number };
  uHazeDensity: { value: number };
  uInCloud: { value: number };
  uTime: { value: number };
  uCloudShadowStrength: { value: number };
  uShadowCenter: { value: THREE.Vector2 };
  uShadowSize: { value: number };
  uShadowMap: { value: THREE.Texture };
  /** World-space render-origin offset (world = render + uRenderOrigin). */
  uRenderOrigin: { value: THREE.Vector3 };
  /** Terrain generator integer seed (shared with sampleTerrainHeightM). */
  uSeed: { value: number };
  /** Quality-tier fragment detail scale (QUALITY_TIER_SPECS.cloudDetailScale). */
  uDetailScale: { value: number };
  /** Wind-adjusted water wave slope multiplier. */
  uWaveSlopeScale: { value: number };
  /** 1 when visible cloud billboards are enabled, 0 when clouds are toggled off. */
  uCloudsVisible: { value: number };
  /** 0..1 extra cloud darkening driven by the active weather preset. */
  uWeatherDarkness: { value: number };
  /** 0..1 short lightning flash envelope shared by sky, clouds and lighting. */
  uLightning: { value: number };
  /** Snow line (m MSL) for the terrain shader; lowered by snow weather. */
  uSnowLineM: { value: number };
  /** Weather opacity multiplier on cloud billboard alpha. */
  uCloudOpacity: { value: number };
}

export function createEnvUniforms(): EnvUniforms {
  return {
    uSunDir: { value: new THREE.Vector3(0.5, 0.44, 0.35).normalize() },
    uSunColor: { value: new THREE.Color(1, 0.96, 0.9) },
    uSkyColor: { value: new THREE.Color(0.35, 0.5, 0.7) },
    uGroundColor: { value: new THREE.Color(0.22, 0.2, 0.17) },
    uHazeColor: { value: new THREE.Color(0.65, 0.75, 0.85) },
    uCloudFogColor: { value: new THREE.Color(0.72, 0.75, 0.78) },
    uZenith: { value: new THREE.Color(0.16, 0.35, 0.62) },
    uHorizon: { value: new THREE.Color(0.7, 0.82, 0.9) },
    uSunIntensity: { value: 2.8 },
    uHemiIntensity: { value: 1.0 },
    uHazeDensity: { value: 3.0e-5 },
    uInCloud: { value: 0 },
    uTime: { value: 0 },
    uCloudShadowStrength: { value: 0 },
    uShadowCenter: { value: new THREE.Vector2(0, 0) },
    uShadowSize: { value: 110000 },
    uShadowMap: { value: new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1) },
    uRenderOrigin: { value: new THREE.Vector3(0, 0, 0) },
    uSeed: { value: 0 },
    uDetailScale: { value: 1 },
    uWaveSlopeScale: { value: 1.15 },
    uCloudsVisible: { value: 1 },
    uWeatherDarkness: { value: 0 },
    uLightning: { value: 0 },
    uSnowLineM: { value: 2140 },
    uCloudOpacity: { value: 1 },
  };
}
