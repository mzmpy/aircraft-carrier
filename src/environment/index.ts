// src/environment/index.ts — public barrel for the environment lane (t6).
// createEnvironment is the frozen contract export; the pure helpers are re-exported for tests,
// integrators and documentation (docs/contracts.md section E).
export { createEnvironment, TERRAIN_PROCEDURAL_LABEL } from './createEnvironment';
export {
  computeSkySample,
  sampleCloudDensityWorld,
  inCloudFactorFromDensity,
  sampleCloudShadowWorld,
  sunDirection,
  horizonDipRad,
  curvatureDropM,
  cloudClusterAt,
  cloudClustersInRange,
  cloudClusterCenterAtTime,
  CLOUD_LAYERS,
  CLOUD_SPECIES,
  EARTH_RADIUS_M,
  SUN_AZIMUTH_RAD,
  SCALE_HEIGHT_M,
  HAZE_BASE_EXTINCTION,
  IN_CLOUD_EXTINCTION,
  CURVATURE_START_M,
} from './pure';
export type { SkySample, CloudLayerSpec, CloudSpeciesSpec, CloudCluster } from './pure';
export { CLOUD_TIERS } from './clouds';
export { TERRAIN_TIERS } from './terrain';
export { AIRFLOW_MAX_STREAKS, AIRFLOW_BOX_HALF, AIRFLOW_RIBBON_SEGMENTS } from './airflow';
export { ENV_VISUAL_TUNING } from './visualTuning';
export type { EnvironmentVisualTuning } from './visualTuning';
