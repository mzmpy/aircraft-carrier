// src/environment/createEnvironment.ts
// RANGE-02 environment handle: assembles sky/lighting, procedural terrain, ocean, layered
// clouds (with baked cloud shadows) and shared-wind-driven relative-airflow tracers.
import * as THREE from 'three';
import type {
  AtmosphereSample, CreateEnvironmentOptions, EnvironmentFlags, EnvironmentHandle,
  EnvironmentRenderStats, EnvironmentUpdateInput, QualityTier, Vec3, WindConfig, WindSample,
} from '../shared/contracts';
import {
  DEFAULT_ENVIRONMENT_FLAGS, DEFAULT_SEED, DEFAULT_WIND_CONFIG, QUALITY_TIER_SPECS,
} from '../shared/contracts';
import { clamp } from '../shared/math';
import { sampleTerrainHeightM } from '../shared/terrain';
import { sampleWindField } from '../shared/wind';
import {
  DEFAULT_WEATHER_ID, isWeatherId, lightningFlashAt, weatherPreset,
} from '../shared/weather';
import type { PrecipitationKind, WeatherId } from '../shared/weather';
import { AirflowSystem } from './airflow';
import { CloudSystem } from './clouds';
import {
  applyWeatherToCloudFog, applyWeatherToSky, cloudFieldForWeather, computeSkySample,
  inCloudFactorFromDensity, mixHex, sampleCloudDensityWorld, sunDirection,
  type CloudFieldModifier, type SkySample,
} from './pure';
import { PrecipitationSystem } from './precipitation';
import { SkySystem } from './sky';
import { TerrainSystem } from './terrain';
import { createEnvUniforms, type EnvUniforms } from './uniforms';
import { WaterSystem } from './water';
import { ENV_VISUAL_TUNING } from './visualTuning';

/** Fixed by contract (docs/contracts.md section E). */
export const TERRAIN_PROCEDURAL_LABEL = '程序化地形 · 非真实地理';

const ZERO3: Vec3 = { x: 0, y: 0, z: 0 };

function finiteOr(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

function sanitizeVec(v: Vec3 | undefined | null, fallback: Vec3): Vec3 {
  if (!v) return { ...fallback };
  return {
    x: finiteOr(v.x, fallback.x),
    y: finiteOr(v.y, fallback.y),
    z: finiteOr(v.z, fallback.z),
  };
}

function sanitizeWind(w: WindSample | undefined): WindSample {
  const velocity = sanitizeVec(w?.velocityWorldMps, ZERO3);
  const gust = sanitizeVec(w?.gustVelocityWorldMps, ZERO3);
  const turbulence = clamp(finiteOr(w?.turbulenceIntensity ?? 0, 0), 0, 1);
  return { velocityWorldMps: velocity, gustVelocityWorldMps: gust, turbulenceIntensity: turbulence };
}

function sanitizeAtmosphere(a: AtmosphereSample | undefined): AtmosphereSample {
  return {
    altitudeM: clamp(finiteOr(a?.altitudeM ?? 0, 0), -500, 32000),
    temperatureK: Math.max(1, finiteOr(a?.temperatureK ?? 288.15, 288.15)),
    pressurePa: Math.max(1, finiteOr(a?.pressurePa ?? 101325, 101325)),
    densityKgM3: Math.max(0, finiteOr(a?.densityKgM3 ?? 1.225, 1.225)),
    speedOfSoundMps: Math.max(1, finiteOr(a?.speedOfSoundMps ?? 340.294, 340.294)),
    dynamicViscosityPaS: Math.max(0, finiteOr(a?.dynamicViscosityPaS ?? 1.7894e-5, 1.7894e-5)),
  };
}

function mergeWindConfig(partial: Partial<WindConfig> | undefined): WindConfig {
  const merged: WindConfig = { ...DEFAULT_WIND_CONFIG, ...(partial ?? {}) };
  return {
    enabled: merged.enabled !== false,
    prevailingEastMps: finiteOr(merged.prevailingEastMps, DEFAULT_WIND_CONFIG.prevailingEastMps),
    prevailingNorthMps: finiteOr(merged.prevailingNorthMps, DEFAULT_WIND_CONFIG.prevailingNorthMps),
    turbulence: clamp(finiteOr(merged.turbulence, DEFAULT_WIND_CONFIG.turbulence), 0, 1),
    altitudeGainPer10km: finiteOr(merged.altitudeGainPer10km, DEFAULT_WIND_CONFIG.altitudeGainPer10km),
    seed: (finiteOr(merged.seed, DEFAULT_SEED) | 0),
  };
}

function defaultCamera(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(50, 1.6, 0.5, 160000);
  cam.position.set(0, 420, 900);
  return cam;
}

/** Cloud-whiteout colour: dark blue-grey at night, warm grey at dusk, cool white by day. */
function cloudFogHex(sunEl: number): string {
  const toDusk = clamp((sunEl + 4) / 6, 0, 1);
  const toDay = clamp((sunEl - 2) / 14, 0, 1);
  const s1 = toDusk * toDusk * (3 - 2 * toDusk);
  const s2 = toDay * toDay * (3 - 2 * toDay);
  let c = mixHex('#141A26', '#8E93A2', s1);
  c = mixHex(c, '#E2E6EA', s2);
  return c;
}

export function createEnvironment(options: CreateEnvironmentOptions): EnvironmentHandle {
  const scene = options.scene;
  if (!scene) throw new Error('createEnvironment requires a THREE.Scene');
  const seed = (Number.isFinite(options.seed) ? (options.seed as number) : DEFAULT_SEED) | 0;
  let qualityCurrent: QualityTier = options.quality ?? 'high';
  const windConfig = mergeWindConfig(options.windConfig);
  const renderer = options.renderer;
  let weatherId: WeatherId = isWeatherId(options.weather) ? options.weather : DEFAULT_WEATHER_ID;
  let weather = weatherPreset(weatherId);
  let cloudField: CloudFieldModifier = cloudFieldForWeather(weatherId);

  // Save the scene-owned state we temporarily replace (restored verbatim on dispose).
  const previousFog = scene.fog;
  const previousEnvironment = scene.environment;
  const previousBackground = scene.background;

  const root = new THREE.Group();
  root.name = 'env-root';
  scene.add(root);

  const shared: EnvUniforms = createEnvUniforms();
  shared.uSeed.value = seed;
  shared.uDetailScale.value = QUALITY_TIER_SPECS[qualityCurrent].cloudDetailScale;
  const fallbackShadowTexture = shared.uShadowMap.value as THREE.DataTexture;

  let sky = new SkySystem({ renderer, scene, shared, quality: qualityCurrent });
  let terrain = new TerrainSystem(seed, qualityCurrent, shared);
  const water = new WaterSystem(shared);
  let clouds = new CloudSystem(seed, qualityCurrent, shared);
  const airflow = new AirflowSystem(seed, windConfig);
  const precipitation = new PrecipitationSystem(shared);
  root.add(sky.group);
  root.add(terrain.group);
  root.add(water.group);
  root.add(clouds.group);
  root.add(precipitation.group);
  root.add(airflow.group);

  const fog = new THREE.FogExp2(0xb8c6d6, 5e-5);
  scene.fog = fog;

  let disposed = false;
  let lastTimeSimS = Number.NaN;
  let inCloudFactor = 0;
  let lastSky: SkySample = computeSkySample(0, 26, qualityCurrent);
  let lastInput: EnvironmentUpdateInput | null = null;
  let lastSunEl = 26;
  let lastQualityTier: QualityTier = qualityCurrent;
  let weatherClockS = 0;
  let lightningFlash = 0;
  const forwardTemp = new THREE.Vector3();
  const lightningTint = new THREE.Color(0.72, 0.82, 1.0);

  function computeStats(): EnvironmentRenderStats {
    const spec = QUALITY_TIER_SPECS[qualityCurrent];
    const cloudDraws = clouds.activeLayerCount;
    const airflowOn = airflow.activeCount > 0;
    const precipOn = precipitation.activeCount > 0;
    const precipKind: PrecipitationKind = precipitation.kind;
    const drawCallEstimate = 1 /* sky dome */ + (1 + terrain.rings.length) /* terrain rings */
      + 1 /* ocean */ + cloudDraws + (precipOn ? 1 : 0) + (airflowOn ? 1 : 0);
    const triangles = sky.domeTriangles + terrain.triangles + water.triangles + clouds.triangles
      + precipitation.triangles + airflow.triangles;
    const mean = airflow.meanRelativeFlow;
    return {
      quality: qualityCurrent,
      drawCallEstimate,
      triangles,
      cloudLayers: clouds.activeLayerCount,
      cloudBillboards: clouds.billboardCount,
      airflowStreaks: airflow.activeCount,
      meanRelativeFlowWorldMps: { x: mean.x, y: mean.y, z: mean.z },
      inCloudFactor,
      skyZenithHex: lastSky.zenithHex,
      skyHorizonHex: lastSky.horizonHex,
      starVisibility: lastSky.starVisibility,
      weather: weatherId,
      precipitationType: precipKind,
      precipitationIntensity: precipKind === 'none' ? 0 : weather.precipitation.intensity,
      lightningFlash,
      snowCover: weather.snowCover,
      terrainIsProceduralLabel: TERRAIN_PROCEDURAL_LABEL,
    };
  }

  function cloneInput(input: EnvironmentUpdateInput): EnvironmentUpdateInput {
    return {
      camera: input.camera,
      cameraPositionWorldM: { ...input.cameraPositionWorldM },
      renderOriginWorldM: { ...input.renderOriginWorldM },
      aircraftPositionWorldM: { ...input.aircraftPositionWorldM },
      aircraftVelocityAirMps: { ...input.aircraftVelocityAirMps },
      aircraftMach: input.aircraftMach,
      alphaRad: input.alphaRad,
      betaRad: input.betaRad,
      atmosphere: { ...input.atmosphere },
      wind: {
        velocityWorldMps: { ...input.wind.velocityWorldMps },
        gustVelocityWorldMps: { ...input.wind.gustVelocityWorldMps },
        turbulenceIntensity: input.wind.turbulenceIntensity,
      },
      timeSimS: input.timeSimS,
      renderDeltaS: input.renderDeltaS,
      quality: input.quality,
      sunElevationDeg: input.sunElevationDeg,
      flags: { ...input.flags },
      weather: input.weather,
    };
  }

  function applyUpdate(input: EnvironmentUpdateInput): void {
    if (input.weather !== undefined && isWeatherId(input.weather) && input.weather !== weatherId) {
      weatherId = input.weather;
      weather = weatherPreset(weatherId);
      cloudField = cloudFieldForWeather(weatherId);
    }
    const spec = QUALITY_TIER_SPECS[qualityCurrent];
    const flags: EnvironmentFlags = {
      airflow: input.flags ? input.flags.airflow !== false : DEFAULT_ENVIRONMENT_FLAGS.airflow,
      clouds: input.flags ? input.flags.clouds !== false : DEFAULT_ENVIRONMENT_FLAGS.clouds,
      cloudShadows: input.flags ? input.flags.cloudShadows !== false : DEFAULT_ENVIRONMENT_FLAGS.cloudShadows,
    };
    const camWorld = sanitizeVec(input.cameraPositionWorldM, ZERO3);
    const origin = sanitizeVec(input.renderOriginWorldM, ZERO3);
    const aircraftWorld = sanitizeVec(input.aircraftPositionWorldM, ZERO3);
    const velocityAir = sanitizeVec(input.aircraftVelocityAirMps, ZERO3);
    const wind = sanitizeWind(input.wind);
    sanitizeAtmosphere(input.atmosphere);

    const timeSimS = finiteOr(input.timeSimS, 0);
    const timeReset = Number.isFinite(lastTimeSimS) && timeSimS < lastTimeSimS - 1e-9;
    lastTimeSimS = timeSimS;

    const sunEl = clamp(finiteOr(input.sunElevationDeg, 26), -4, 75);
    lastSunEl = sunEl;
    lastQualityTier = qualityCurrent;

    // Camera render-space position (authoritative from camera.position when available).
    const camera = input.camera;
    const camRender = {
      x: camera && Number.isFinite(camera.position?.x) ? camera.position.x : camWorld.x - origin.x,
      y: camera && Number.isFinite(camera.position?.y) ? camera.position.y : camWorld.y - origin.y,
      z: camera && Number.isFinite(camera.position?.z) ? camera.position.z : camWorld.z - origin.z,
    };
    const camAlt = clamp(camWorld.y, 0, 32000);
    const dt = clamp(finiteOr(input.renderDeltaS, 0), 0, 0.1);

    // --- atmosphere / light ----------------------------------------------------------------
    const skySample = applyWeatherToSky(computeSkySample(camAlt, sunEl, qualityCurrent), weatherId, sunEl);
    lastSky = skySample;
    shared.uZenith.value.set(skySample.zenithHex);
    shared.uHorizon.value.set(skySample.horizonHex);
    shared.uHazeColor.value.set(skySample.horizonHex);
    shared.uSunColor.value.set(skySample.sunLightColorHex);
    weatherClockS += dt;
    lightningFlash = weather.lightning > 0 ? clamp(weather.lightning * lightningFlashAt(weatherClockS, seed), 0, 1) : 0;
    shared.uLightning.value = lightningFlash;
    shared.uSunColor.value.lerp(lightningTint, lightningFlash * 0.55);
    shared.uSunIntensity.value = skySample.sunLightIntensity * (1 + 1.8 * lightningFlash);
    shared.uHemiIntensity.value = skySample.hemiIntensity * (1 + 1.1 * lightningFlash);
    shared.uHazeDensity.value = skySample.hazeDensity;
    shared.uTime.value = timeSimS;
    const sun = sunDirection(sunEl);
    shared.uSunDir.value.set(sun.x, sun.y, sun.z);
    shared.uSkyColor.value.copy(shared.uZenith.value).lerp(shared.uHorizon.value, 0.5);
    shared.uGroundColor.value.copy(shared.uHazeColor.value).multiplyScalar(0.42);
    shared.uCloudFogColor.value.set(applyWeatherToCloudFog(cloudFogHex(sunEl), weatherId, sunEl));
    shared.uRenderOrigin.value.set(origin.x, origin.y, origin.z);
    shared.uDetailScale.value = spec.cloudDetailScale;
    shared.uCloudsVisible.value = flags.clouds ? 1 : 0;
    shared.uWeatherDarkness.value = weather.clouds.darkness;
    shared.uCloudOpacity.value = weather.clouds.opacity;
    shared.uSnowLineM.value = ENV_VISUAL_TUNING.terrain.snowLineM * (1 - weather.snowCover) - 260 * weather.snowCover;
    const windSpeed = Math.hypot(wind.velocityWorldMps.x, wind.velocityWorldMps.z);
    shared.uWaveSlopeScale.value = ENV_VISUAL_TUNING.water.waveSlopeScale
      * clamp(0.72 + windSpeed * ENV_VISUAL_TUNING.water.windSlopeGain, 0.7, 1.6);

    // --- in-cloud factor at the camera (same analytic field as the billboard clusters) -----
    const density = flags.clouds
      ? sampleCloudDensityWorld(camWorld.x, camWorld.y, camWorld.z, timeSimS, seed, cloudField)
      : 0;
    inCloudFactor = clamp(inCloudFactorFromDensity(density), 0, 1);
    shared.uInCloud.value = inCloudFactor;

    // --- scene fog (for non-environment materials; own shaders use Beer-Lambert) -----------
    const fogColor = shared.uHazeColor.value.clone().lerp(shared.uCloudFogColor.value, inCloudFactor);
    fog.color.copy(fogColor);
    const clearDensity = Math.sqrt(Math.max(1e-9, skySample.hazeDensity) / 10000);
    fog.density = clearDensity + (0.012 - clearDensity) * inCloudFactor;

    // --- terrain / ocean / clouds / sky -----------------------------------------------------
    terrain.update(camWorld.x, camWorld.z, origin.x, origin.z);
    water.update(camRender.x, camRender.z);
    clouds.update(
      camWorld.x, camWorld.z, origin.x, origin.z, timeSimS, timeReset,
      flags.clouds, flags.cloudShadows, spec.cloudShadowsEnabled, sunEl, camWorld.y, cloudField,
    );
    const sunDisk = clamp((sunEl + 1.5) / 2.0, 0, 1) * weather.sky.sunDisk;
    sky.update(
      sunEl, camAlt, qualityCurrent,
      camRender.x, camRender.y, camRender.z,
      aircraftWorld.x - origin.x, aircraftWorld.y - origin.y, aircraftWorld.z - origin.z,
      skySample.starVisibility, sunDisk,
    );

    // --- precipitation (rain streaks / snow flakes around the camera) ----------------------
    forwardTemp.set(0, 0, -1);
    if (camera && typeof camera.getWorldDirection === 'function') {
      try { camera.getWorldDirection(forwardTemp); } catch { forwardTemp.set(0, 0, -1); }
    }
    if (!Number.isFinite(forwardTemp.x) || !Number.isFinite(forwardTemp.y) || !Number.isFinite(forwardTemp.z)
      || (forwardTemp.x === 0 && forwardTemp.y === 0 && forwardTemp.z === 0)) forwardTemp.set(0, 0, -1);
    precipitation.update({
      kind: weather.precipitation.type,
      intensity: weather.precipitation.intensity,
      quality: qualityCurrent,
      cameraRenderX: camRender.x,
      cameraRenderY: camRender.y,
      cameraRenderZ: camRender.z,
      forwardX: forwardTemp.x,
      forwardY: forwardTemp.y,
      forwardZ: forwardTemp.z,
      windEastMps: wind.velocityWorldMps.x,
      windNorthMps: -wind.velocityWorldMps.z,
      dtS: dt,
    });

    // --- airflow tracers --------------------------------------------------------------------
    airflow.update({
      dtS: dt,
      timeSimS,
      velocityAirMps: velocityAir,
      wind,
      aircraftWorldX: aircraftWorld.x,
      aircraftWorldY: aircraftWorld.y,
      aircraftWorldZ: aircraftWorld.z,
      originX: origin.x,
      originY: origin.y,
      originZ: origin.z,
      activeCount: spec.airflowStreaks,
      visible: flags.airflow,
      reset: timeReset,
    });
  }

  function disposeTerrain(): void {
    root.remove(terrain.group);
    terrain.dispose();
  }

  function rebuildTerrain(): void {
    disposeTerrain();
    terrain = new TerrainSystem(seed, qualityCurrent, shared);
    root.add(terrain.group);
  }

  function applyQuality(tier: QualityTier): void {
    qualityCurrent = tier;
    rebuildTerrain();
    clouds.setQuality(tier);
    sky.setQuality(tier);
    airflow.reset();
    // Repopulate tier-dependent buffers immediately using the last known input, if any.
    if (lastInput) applyUpdate(lastInput);
  }

  const handle: EnvironmentHandle = {
    root,
    get quality(): QualityTier {
      return qualityCurrent;
    },
    update(input: EnvironmentUpdateInput): void {
      if (disposed) return;
      const wanted = input.quality ?? qualityCurrent;
      if (wanted !== qualityCurrent) applyQuality(wanted);
      lastInput = cloneInput(input);
      applyUpdate(input);
    },
    setQuality(tier: QualityTier): void {
      if (disposed) return;
      if (tier !== qualityCurrent) applyQuality(tier);
    },
    setWeather(next: WeatherId): void {
      if (disposed || !isWeatherId(next)) return;
      if (next === weatherId) return;
      weatherId = next;
      weather = weatherPreset(weatherId);
      cloudField = cloudFieldForWeather(weatherId);
      if (lastInput) {
        lastInput = { ...lastInput, weather: weatherId, renderDeltaS: 0 };
        applyUpdate(lastInput);
      }
    },
    sampleGroundHeightM(worldXM: number, worldZM: number): number {
      return sampleTerrainHeightM(worldXM, worldZM, seed);
    },
    getInCloudFactor(): number {
      return inCloudFactor;
    },
    getStats(): EnvironmentRenderStats {
      return computeStats();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      root.removeFromParent();
      sky.dispose();
      terrain.dispose();
      water.dispose();
      clouds.dispose();
      precipitation.dispose();
      airflow.dispose();
      fallbackShadowTexture.dispose();
      // Restore the scene-owned properties saved at creation.
      scene.fog = previousFog;
      scene.environment = previousEnvironment;
      scene.background = previousBackground;
      root.clear();
    },
  };

  // Populate all world buffers once so getStats() is meaningful even before the first update.
  const cam0 = defaultCamera();
  const defaultInput: EnvironmentUpdateInput = {
    camera: cam0,
    cameraPositionWorldM: { x: 0, y: 420, z: 900 },
    renderOriginWorldM: { x: 0, y: 0, z: 0 },
    aircraftPositionWorldM: { x: 0, y: 140, z: 0 },
    aircraftVelocityAirMps: { x: 0, y: 0, z: -180 },
    aircraftMach: 0.55,
    alphaRad: 0.05,
    betaRad: 0,
    atmosphere: {
      altitudeM: 140, temperatureK: 288.15, pressurePa: 101325, densityKgM3: 1.225,
      speedOfSoundMps: 340.294, dynamicViscosityPaS: 1.7894e-5,
    },
    wind: sampleWindField({ x: 0, y: 140, z: 0 }, 0, windConfig),
    timeSimS: 0,
    renderDeltaS: 0.016,
    quality: qualityCurrent,
    sunElevationDeg: 26,
    flags: { ...DEFAULT_ENVIRONMENT_FLAGS },
    weather: weatherId,
  };
  lastInput = cloneInput(defaultInput);
  applyUpdate(defaultInput);

  return handle;
}
