// Central, dependency-free tuning knobs for the natural environment shaders.
// Colours are LINEAR RGB (they feed linear-light radiance before ACES tone mapping).
// Edit these defaults before calling createEnvironment, or override the corresponding
// material.uniforms fields on the environment meshes at runtime.

/** Seamless salt-crust texture tile parameters (shared by CPU baker and GLSL UV scale). */
export const SALT_CRUST_TEXTURE_SIZE = 256;
export const SALT_CRUST_TILE_CELLS = 14;

export interface EnvironmentVisualTuning {
  terrain: {
    /** Fragment micro-relief normal strength (0 disables bump, 1 default). */
    bumpStrength: number;
    /** Mean salt-polygon spacing on the dry lake (m). */
    crackCellM: number;
    /** Desiccation crack visibility multiplier. */
    crackStrength: number;
    /** Nominal snow line in metres MSL (modulated by slope/noise/aspect). */
    snowLineM: number;
    /** Height above sea level (m) over which wet-shore darkening fades. */
    wetShoreBandM: number;
    /** Warm Mie in-scattering strength toward the sun in aerial perspective (0..1). */
    sunInscatter: number;
    /** Weathered dry-lake calibration paint opacity multiplier (0..1). */
    calibrationMarkOpacity: number;
  };
  water: {
    /** Overall capillary/wind-wave slope multiplier. */
    waveSlopeScale: number;
    /** Wind-speed contribution to wave slopes: factor = clamp(0.72 + speed*gain, 0.7, 1.6). */
    windSlopeGain: number;
    /** Strength of horizontal underwater refraction displacement (0..2). */
    refractionStrength: number;
    /** Multiplier on RGB Beer-Lambert absorption coefficients (1/m). */
    absorptionScale: number;
    /** Linear RGB extinction coefficients [red, green, blue] per metre. */
    absorptionRgb: readonly [number, number, number];
    /** Shallow water in-scattered colour (linear RGB). */
    shallowColorRgb: readonly [number, number, number];
    /** Deep water in-scattered colour (linear RGB). */
    deepColorRgb: readonly [number, number, number];
    /** Depth band (m) where lapping shore foam and surf streaks appear. */
    foamDepthM: number;
    /** Shore foam opacity multiplier (0 disables foam). */
    foamIntensity: number;
    /** Sun-glitter microfacet roughness (0.08 crisp sparkles .. 0.28 broad sheen). */
    glintRoughness: number;
    /** Multiplier on the physical Fresnel sky/cloud reflection blend. */
    reflectionStrength: number;
  };
  clouds: {
    /** Optical-depth self-shadow strength inside puff clusters (0..2). */
    selfShadowStrength: number;
    /** Cluster-scale sun occlusion from the CPU chord through the whole cloud (0..1). */
    clusterShadowStrength: number;
    /** Relief-lighting strength of the erosion gradient on the puff normal (0..1.5). */
    reliefStrength: number;
    /** Convective evolution speed of the shape/detail noise fields (0 freezes the clouds). */
    motionScale: number;
    /** Per-puff extinction densities: [low, mid, high]; higher = more solid body. */
    densityExtinction: readonly [number, number, number];
    /** Forward-scattered silver-rim brightness multiplier. */
    silverLining: number;
    /** Horizon haze fusion strength on distant/grazing clouds (0..1). */
    horizonFusion: number;
    /** Camera-to-puff-centre near fade distance (m) per layer [low, mid, high]. */
    nearFadeMeters: readonly [number, number, number];
    /** Opacity multiplier relative to CLOUD_LAYERS opacity, per [low, mid, high]. */
    opacityScale: readonly [number, number, number];
  };
}

export const ENV_VISUAL_TUNING: EnvironmentVisualTuning = {
  terrain: {
    bumpStrength: 1.0,
    crackCellM: 3.2,
    crackStrength: 1.0,
    snowLineM: 2140,
    wetShoreBandM: 7.5,
    sunInscatter: 0.28,
    calibrationMarkOpacity: 0.3,
  },
  water: {
    waveSlopeScale: 1.15,
    windSlopeGain: 0.035,
    refractionStrength: 1.0,
    absorptionScale: 1.0,
    absorptionRgb: [0.3, 0.078, 0.048],
    shallowColorRgb: [0.028, 0.145, 0.125],
    deepColorRgb: [0.006, 0.036, 0.058],
    foamDepthM: 7.0,
    foamIntensity: 0.9,
    glintRoughness: 0.15,
    reflectionStrength: 1.0,
  },
  clouds: {
    selfShadowStrength: 1.05,
    clusterShadowStrength: 0.9,
    reliefStrength: 0.9,
    motionScale: 1.0,
    densityExtinction: [3.6, 2.8, 1.9],
    silverLining: 0.9,
    horizonFusion: 0.36,
    nearFadeMeters: [240, 280, 360],
    opacityScale: [1.0, 0.95, 1.0],
  },
};
