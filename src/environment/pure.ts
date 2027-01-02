// src/environment/pure.ts
// Deterministic, renderer-free atmosphere / cloud-field helpers for the RANGE-02 environment lane.
// Everything here is a pure function of its arguments (no THREE, no DOM, no Math.random, no clock).
import type { QualityTier } from '../shared/contracts';
import { clamp } from '../shared/math';
import { hashInt2 } from '../shared/prng';
import { weatherPreset } from '../shared/weather';

// ---------------------------------------------------------------------------
// Sky sample (contract: docs/contracts.md section E)
// ---------------------------------------------------------------------------
export interface SkySample {
  zenithHex: string;            // '#rrggbb' sRGB
  horizonHex: string;           // '#rrggbb' sRGB
  hazeDensity: number;          // >= 0 extinction proxy (1/m, Beer-Lambert style)
  sunLightIntensity: number;    // > 0
  sunLightColorHex: string;     // '#rrggbb' sRGB
  hemiIntensity: number;        // >= 0
  starVisibility: number;       // 0..1
  skyOpticalDepthScale: number; // decreases with altitude (relative to sea level)
}

/** Earth radius used for the horizon dip and the far-terrain curvature drop. */
export const EARTH_RADIUS_M = 6_371_000;
/** Fixed solar azimuth (radians from +X toward +Z). Only elevation is user-controlled. */
export const SUN_AZIMUTH_RAD = 0.62;
/** Curvature drop only starts beyond this horizontal distance from the camera proxy. */
export const CURVATURE_START_M = 25_000;
/** Altitude scale of the exponential optical-depth proxy (m). */
export const SCALE_HEIGHT_M = 8_500;
/** Sea-level haze extinction coefficient (1/m). */
export const HAZE_BASE_EXTINCTION = 3.0e-5;
/** In-cloud extinction added on top of haze at inCloudFactor = 1 (1/m). */
export const IN_CLOUD_EXTINCTION = 0.014;

export type Rgb = readonly [number, number, number];

export function clamp01(x: number): number {
  return clamp(x, 0, 1);
}

export function smoothstep(a: number, b: number, x: number): number {
  if (a === b) return x < a ? 0 : 1;
  const u = clamp((x - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
}

export function parseHex(hex: string): Rgb {
  const h = hex.startsWith('#') ? hex.slice(1) : hex;
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  if (!Number.isFinite(n)) return [0, 0, 0];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function toHex(rgb: Rgb): string {
  const c = (v: number): string => clamp(Math.round(v * 255), 0, 255).toString(16).padStart(2, '0');
  return '#' + c(rgb[0]) + c(rgb[1]) + c(rgb[2]);
}

export function mixHex(a: string, b: string, t: number): string {
  const ca = parseHex(a);
  const cb = parseHex(b);
  const u = clamp01(t);
  return toHex([ca[0] + (cb[0] - ca[0]) * u, ca[1] + (cb[1] - ca[1]) * u, ca[2] + (cb[2] - ca[2]) * u]);
}

/** Direction from the world origin toward the sun (unit vector, +Y up, +X east, -Z north). */
export function sunDirection(sunElevationDeg: number): { x: number; y: number; z: number } {
  const el = (clamp(sunElevationDeg, -4, 75) * Math.PI) / 180;
  const ce = Math.cos(el);
  return { x: ce * Math.cos(SUN_AZIMUTH_RAD), y: Math.sin(el), z: ce * Math.sin(SUN_AZIMUTH_RAD) };
}

/** Apparent horizon dip below the horizontal for an eye at altitudeM (radians). */
export function horizonDipRad(altitudeM: number): number {
  const h = Math.max(0, altitudeM);
  return Math.acos(EARTH_RADIUS_M / (EARTH_RADIUS_M + h));
}

/** Curvature sink (metres, >= 0) applied to far terrain vertices; zero within CURVATURE_START_M. */
export function curvatureDropM(distanceFromCameraProxyM: number): number {
  const d = Math.max(0, distanceFromCameraProxyM - CURVATURE_START_M);
  return (d * d) / (2 * EARTH_RADIUS_M);
}

/**
 * Altitude- and sun-dependent sky / haze / light sample. Pure and deterministic.
 * Physical motivation (documented in docs/environment-notes.md): Rayleigh optical depth decays
 * exponentially with height (scale height 8.5 km); a night -> civil twilight -> day palette is
 * blended by solar elevation; stars appear at night and faintly above 12-22 km.
 */
export function computeSkySample(altitudeM: number, sunElevationDeg: number, quality: QualityTier): SkySample {
  const alt = clamp(Number.isFinite(altitudeM) ? altitudeM : 0, 0, 32000);
  const sunEl = clamp(Number.isFinite(sunElevationDeg) ? sunElevationDeg : 20, -4, 75);
  const opticalDepth = Math.exp(-alt / SCALE_HEIGHT_M);
  const altF = smoothstep(0, 20000, alt);

  // --- palette keyframes (sRGB hex) ------------------------------------------------
  const nightZenith = '#050912';
  const nightHorizon = '#0E1726';
  const duskZenith = mixHex('#1A2547', '#0C1730', altF);
  const duskHorizon = mixHex('#E58A52', '#D8A47C', altF);
  const dayZenith = mixHex('#2A5F9E', '#0B2350', altF);
  const dayHorizon = mixHex('#B9D3E8', '#8FB2D6', altF);

  const toDusk = smoothstep(-4, 0.5, sunEl);
  const toDay = smoothstep(2.0, 16.0, sunEl);

  let zenith = mixHex(nightZenith, duskZenith, toDusk);
  zenith = mixHex(zenith, dayZenith, toDay);
  let horizon = mixHex(nightHorizon, duskHorizon, toDusk);
  horizon = mixHex(horizon, dayHorizon, toDay);

  // --- haze (extinction 1/m) -------------------------------------------------------
  const tierHaze = quality === 'low' ? 1.08 : quality === 'medium' ? 1.03 : 1.0;
  const hazeDensity = HAZE_BASE_EXTINCTION * opticalDepth * (1.0 + 0.3 * (1 - toDay)) * tierHaze;

  // --- sun light -------------------------------------------------------------------
  const sunBase = smoothstep(-4, 18, sunEl);
  const highBoost = 0.92 + 0.12 * (1 - opticalDepth);
  const sunLightIntensity = (0.04 + 3.0 * Math.pow(sunBase, 1.2)) * highBoost;
  let sunLightColor = mixHex('#FFF7EC', '#FFB36B', 1 - smoothstep(0, 20, sunEl));
  sunLightColor = mixHex(sunLightColor, '#8CA0C8', 1 - smoothstep(-4, 0, sunEl));

  // --- hemisphere sky light ----------------------------------------------------------
  const hemiIntensity = (0.1 + 0.95 * smoothstep(-4, 20, sunEl) + 0.1 * (1 - opticalDepth)) * 1.0;

  // --- stars -------------------------------------------------------------------------
  const nightStars = 1 - smoothstep(-4, 3, sunEl);
  const altStars = smoothstep(12000, 22000, alt) * 0.35 * (1 - 0.6 * smoothstep(20, 60, sunEl));
  const starVisibility = clamp(Math.max(nightStars, altStars), 0, 1);

  return {
    zenithHex: zenith,
    horizonHex: horizon,
    hazeDensity,
    sunLightIntensity,
    sunLightColorHex: sunLightColor,
    hemiIntensity,
    starVisibility,
    skyOpticalDepthScale: opticalDepth,
  };
}

/** Clamp helper for environment fields that is local to weather application. */
function clampField(value: number, fallback: number, min: number, max: number): number {
  return clamp(Number.isFinite(value) ? value : fallback, min, max);
}

/**
 * Weather layer applied on top of the clear-sky sample. Keeping this pure and separate means
 * the base sky model (and its tests) stays untouched, while the neutral 'partly-cloudy' preset
 * returns the exact input reference.
 */
export function applyWeatherToSky(base: SkySample, weatherId: unknown, sunElevationDeg: number): SkySample {
  const sky = weatherPreset(weatherId).sky;
  const neutral = sky.blend <= 0 && sky.sunTintBlend <= 0 && sky.hazeMultiplier === 1
    && sky.sunIntensity === 1 && sky.hemiIntensity === 1 && sky.starMultiplier === 1;
  if (neutral) return base;
  const sunEl = clamp(Number.isFinite(sunElevationDeg) ? sunElevationDeg : 26, -4, 75);
  const toDay = smoothstep(2.0, 16.0, sunEl);
  const targetZenith = mixHex(sky.zenithNightHex, sky.zenithDayHex, toDay);
  const targetHorizon = mixHex(sky.horizonNightHex, sky.horizonDayHex, toDay);
  const zenithHex = mixHex(base.zenithHex, targetZenith, sky.blend);
  const horizonHex = mixHex(base.horizonHex, targetHorizon, sky.blend);
  const sunTint = clamp01(sky.sunTintBlend * sky.blend);
  const sunLightColorHex = mixHex(base.sunLightColorHex, sky.sunTintHex, sunTint);
  return {
    zenithHex,
    horizonHex,
    hazeDensity: base.hazeDensity * Math.max(0, sky.hazeMultiplier),
    sunLightIntensity: base.sunLightIntensity * Math.max(0, sky.sunIntensity),
    sunLightColorHex,
    hemiIntensity: base.hemiIntensity * Math.max(0, sky.hemiIntensity),
    starVisibility: clamp01(base.starVisibility * Math.max(0, sky.starMultiplier)),
    skyOpticalDepthScale: base.skyOpticalDepthScale,
  };
}

/** Cloud-deck whiteout colour after applying the weather palette. */
export function applyWeatherToCloudFog(baseCloudFogHex: string, weatherId: unknown, sunElevationDeg: number): string {
  const sky = weatherPreset(weatherId).sky;
  if (sky.blend <= 0) return baseCloudFogHex;
  const sunEl = clamp(Number.isFinite(sunElevationDeg) ? sunElevationDeg : 26, -4, 75);
  const toDay = smoothstep(2.0, 16.0, sunEl);
  const target = mixHex(sky.cloudFogNightHex, sky.cloudFogDayHex, toDay);
  return mixHex(baseCloudFogHex, target, sky.blend);
}

// ---------------------------------------------------------------------------
// Procedural cloud field: discrete ellipsoidal clusters on jittered grids.
// The same cluster list drives the analytic density (in-cloud factor), the billboard
// placement and the CPU-baked cloud-shadow texture.
// ---------------------------------------------------------------------------
export interface CloudLayerSpec {
  readonly id: 'low' | 'mid' | 'high';
  readonly altitudeM: number;
  readonly halfThicknessM: number;
  readonly cellM: number;
  readonly coverage: number;
  readonly radiusMinM: number;
  readonly radiusMaxM: number;
  readonly driftX: number;
  readonly driftZ: number;
  /** Core density of a cluster (0..1). */
  readonly strength: number;
  /** How strongly this layer darkens the ground (shadow pass weight). */
  readonly shadowWeight: number;
  /** Puffs emitted per cluster at high quality. */
  readonly puffs: number;
  /** Opacity multiplier for its billboards. */
  readonly opacity: number;
  /** View distance (m) at high quality. */
  readonly viewRadiusM: number;
}

/** Low: cumulus / stratus (1.2-3.5 km), mid: altocumulus sheets (4.5-6.5 km), high: cirrus (9-11 km). */
export const CLOUD_LAYERS: readonly CloudLayerSpec[] = [
  {
    id: 'low', altitudeM: 2300, halfThicknessM: 1050, cellM: 9000, coverage: 0.5,
    radiusMinM: 2200, radiusMaxM: 4200, driftX: 7, driftZ: -3,
    strength: 0.9, shadowWeight: 0.85, puffs: 22, opacity: 0.92, viewRadiusM: 52000,
  },
  {
    id: 'mid', altitudeM: 5500, halfThicknessM: 720, cellM: 14000, coverage: 0.42,
    radiusMinM: 4200, radiusMaxM: 7800, driftX: 11, driftZ: -5,
    strength: 0.74, shadowWeight: 0.45, puffs: 12, opacity: 0.72, viewRadiusM: 72000,
  },
  {
    id: 'high', altitudeM: 10000, halfThicknessM: 440, cellM: 26000, coverage: 0.42,
    radiusMinM: 7000, radiusMaxM: 13000, driftX: 16, driftZ: -8,
    strength: 0.62, shadowWeight: 0.14, puffs: 6, opacity: 0.5, viewRadiusM: 98000,
  },
];

/**
 * Per-species shape of a cloud cluster. The same factors drive both the analytic density (in-cloud
 * whiteout / shadows) and the billboard shader (via aCluster / aThick / aForm), so what you see and
 * what you fly through stay consistent.
 *   envRadiusFactor     horizontal semi-axis (across wind) relative to radiusM
 *   envThicknessFactor  vertical semi-axis relative to thicknessM (cluster centre stays at layer altitude)
 *   alongStretch        wind-aligned semi-axis relative to envRadiusFactor
 *   shear               downwind lean at yN = 1, in units of envRadius
 *   baseCut             normalised y (in [-1, 1]) of the flat cloud base; <= -2 disables it
 *   densityFactor       opacity / density multiplier for this species
 */
export interface CloudSpeciesSpec {
  readonly name: string;
  readonly envRadiusFactor: number;
  readonly envThicknessFactor: number;
  readonly alongStretch: number;
  readonly shear: number;
  readonly baseCut: number;
  readonly densityFactor: number;
}

/**
 * Species tables per layer, ordered by species index:
 *   low  (cumulus family):   0 humilis, 1 mediocris, 2 congestus, 3 stratiformis
 *   mid  (altocumulus):      0 stratiformis, 1 floccus, 2 lenticularis
 *   high (cirrus family):    0 fibratus, 1 uncinus, 2 spissatus
 */
export const CLOUD_SPECIES: readonly (readonly CloudSpeciesSpec[])[] = [
  [
    { name: 'humilis', envRadiusFactor: 0.95, envThicknessFactor: 0.55, alongStretch: 1.12, shear: 0.04, baseCut: -0.87, densityFactor: 0.92 },
    { name: 'mediocris', envRadiusFactor: 0.86, envThicknessFactor: 0.72, alongStretch: 1.00, shear: 0.10, baseCut: -0.67, densityFactor: 1.00 },
    { name: 'congestus', envRadiusFactor: 0.68, envThicknessFactor: 0.86, alongStretch: 0.92, shear: 0.26, baseCut: -0.56, densityFactor: 1.06 },
    // Rolling stratocumulus bank: wide and lower than the cumulus towers, but thick enough (and
    // carved by the shader's vertical undulation) not to read as a paper-thin pancake edge-on.
    { name: 'stratiformis', envRadiusFactor: 0.86, envThicknessFactor: 0.56, alongStretch: 1.30, shear: 0.05, baseCut: -0.72, densityFactor: 0.96 },
  ],
  [
    { name: 'altocumulus-stratiformis', envRadiusFactor: 0.88, envThicknessFactor: 0.72, alongStretch: 1.15, shear: 0.04, baseCut: -1.00, densityFactor: 1.00 },
    { name: 'altocumulus-floccus', envRadiusFactor: 0.66, envThicknessFactor: 0.85, alongStretch: 0.95, shear: 0.08, baseCut: -0.72, densityFactor: 1.02 },
    { name: 'altocumulus-lenticularis', envRadiusFactor: 0.74, envThicknessFactor: 0.66, alongStretch: 1.22, shear: 0.00, baseCut: -1.00, densityFactor: 1.04 },
  ],
  [
    { name: 'cirrus-fibratus', envRadiusFactor: 0.90, envThicknessFactor: 0.85, alongStretch: 1.65, shear: 0.08, baseCut: -2.00, densityFactor: 0.96 },
    { name: 'cirrus-uncinus', envRadiusFactor: 0.66, envThicknessFactor: 0.90, alongStretch: 1.30, shear: 0.18, baseCut: -2.00, densityFactor: 1.00 },
    { name: 'cirrus-spissatus', envRadiusFactor: 0.55, envThicknessFactor: 0.78, alongStretch: 1.05, shear: 0.04, baseCut: -2.00, densityFactor: 1.08 },
  ],
];

/** Deterministically pick the species index of a cluster from its hash roll and weather bank. */
export function cloudSpeciesIndex(layerIndex: number, roll: number, weather: number): number {
  const specs = CLOUD_SPECIES[layerIndex];
  if (!specs || specs.length <= 1) return 0;
  // Active weather banks push clusters toward the taller / denser species.
  const v = roll + (weather - 0.5) * 0.45;
  const u = v - Math.floor(v);
  if (specs.length === 4) {
    if (u < 0.20) return 0;
    if (u < 0.56) return 1;
    if (u < 0.84) return 2;
    return 3;
  }
  if (specs.length === 3) {
    // Altocumulus: mostly ragged patch sheets / tufts; smooth lens clouds (lenticularis) are rare.
    if (u < 0.54) return 0;
    if (u < 0.90) return 1;
    return 2;
  }
  return Math.min(specs.length - 1, Math.floor(u * specs.length));
}

export interface CloudCluster {
  layer: number;
  ix: number;
  iz: number;
  /** Base (time = 0) centre in world metres. Add layer drift * time for the live centre. */
  x: number;
  z: number;
  radiusM: number;
  thicknessM: number;
  strength: number;
  /** Species index within CLOUD_SPECIES[layer]. */
  species: number;
  /** Render/analytic envelope (vertical centre stays on the layer altitude). */
  envRadiusM: number;
  envThicknessM: number;
  alongStretch: number;
  shear: number;
  baseCut: number;
  /** Per-cluster [0,1) phase so shared noise fields carve every cloud differently. */
  phase: number;
}

/** Weather-driven cloud field modifiers shared by analytic density, billboards and shadows. */
export interface CloudFieldModifier {
  coverage: readonly [number, number, number];
  width: number;
  density: number;
  thickness: number;
  speciesBias: number;
}

export const NEUTRAL_CLOUD_FIELD: CloudFieldModifier = {
  coverage: [1, 1, 1], width: 1, density: 1, thickness: 1, speciesBias: 0,
};

export function cloudFieldForWeather(weatherId: unknown): CloudFieldModifier {
  const c = weatherPreset(weatherId).clouds;
  return {
    coverage: [
      clampField(c.coverage[0], 1, 0, 3),
      clampField(c.coverage[1], 1, 0, 3),
      clampField(c.coverage[2], 1, 0, 3),
    ],
    width: clampField(c.width, 1, 0.5, 2),
    density: clampField(c.density, 1, 0.2, 2),
    thickness: clampField(c.thickness, 1, 0.5, 2),
    speciesBias: clampField(c.speciesBias, 0, -1, 1),
  };
}

/** Deterministic cluster for cell (ix, iz) at time 0; null when the cell is clear. */
export function cloudClusterAt(
  layerIndex: number, ix: number, iz: number, seed: number, field: CloudFieldModifier = NEUTRAL_CLOUD_FIELD,
): CloudCluster | null {
  const layer = CLOUD_LAYERS[layerIndex];
  if (!layer) return null;
  const s = (seed | 0) + layerIndex * 7919;
  const presence = hashInt2(ix, iz, s + 401);
  const coverageMul = field.coverage[layerIndex] ?? 1;
  if (presence >= clamp01(layer.coverage * coverageMul)) return null;
  const h2 = hashInt2(ix, iz, s + 402);
  const h3 = hashInt2(ix, iz, s + 403);
  const h4 = hashInt2(ix, iz, s + 404);
  const h5 = hashInt2(ix, iz, s + 405);
  const h6 = hashInt2(ix, iz, s + 406);
  const x = (ix + 0.18 + 0.64 * h2) * layer.cellM;
  const z = (iz + 0.18 + 0.64 * h3) * layer.cellM;
  const width = clamp(field.width, 0.5, 2);
  const radiusM = (layer.radiusMinM + (layer.radiusMaxM - layer.radiusMinM) * h4) * width;
  const thicknessM = layer.halfThicknessM * (0.68 + 0.64 * h5) * clamp(field.thickness, 0.5, 2);
  const strength = clamp01(layer.strength * (0.74 + 0.26 * h6) * clamp(field.density, 0.2, 2));
  const weather = valueNoise2(x / 46000 + 3.7, z / 46000 - 9.1, seed + 9001 + layerIndex * 37);
  const species = cloudSpeciesIndex(layerIndex, hashInt2(ix, iz, s + 407), clamp01(weather + field.speciesBias));
  const spec = CLOUD_SPECIES[layerIndex][species];
  return {
    layer: layerIndex,
    ix,
    iz,
    x,
    z,
    radiusM,
    thicknessM,
    strength,
    species,
    envRadiusM: radiusM * spec.envRadiusFactor,
    envThicknessM: thicknessM * spec.envThicknessFactor,
    alongStretch: spec.alongStretch,
    shear: spec.shear,
    baseCut: spec.baseCut,
    phase: hashInt2(ix, iz, s + 408),
  };
}

/** World-space cluster centre at timeSimS (base centre + deterministic layer drift). */
export function cloudClusterCenterAtTime(c: CloudCluster, timeSimS: number): { x: number; z: number } {
  const layer = CLOUD_LAYERS[c.layer];
  return { x: c.x + layer.driftX * timeSimS, z: c.z + layer.driftZ * timeSimS };
}

/** Value noise in [0,1] on a 2D integer lattice (quintic interpolation, deterministic). */
export function valueNoise2(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  let fx = x - ix;
  let fz = z - iz;
  fx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  fz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const a = hashInt2(ix, iz, seed);
  const b = hashInt2(ix + 1, iz, seed);
  const c = hashInt2(ix, iz + 1, seed);
  const d = hashInt2(ix + 1, iz + 1, seed);
  const lo = a + (b - a) * fx;
  const hi = c + (d - c) * fx;
  return lo + (hi - lo) * fz;
}

function layerDensityAt(
  layerIndex: number, x: number, y: number, z: number, timeSimS: number, seed: number,
  field: CloudFieldModifier = NEUTRAL_CLOUD_FIELD,
): number {
  const layer = CLOUD_LAYERS[layerIndex];
  const t = Number.isFinite(timeSimS) ? timeSimS : 0;
  const bx = x - layer.driftX * t;
  const bz = z - layer.driftZ * t;
  const driftLen = Math.max(1e-6, Math.hypot(layer.driftX, layer.driftZ));
  const wdx = layer.driftX / driftLen;
  const wdz = layer.driftZ / driftLen;
  // Wind-aligned basis matching the billboard shader: wdir along drift, sdir to its right.
  const sdx = wdz;
  const sdz = -wdx;
  const ix0 = Math.floor(bx / layer.cellM);
  const iz0 = Math.floor(bz / layer.cellM);
  let best = 0;
  for (let dz = -1; dz <= 1; dz += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const c = cloudClusterAt(layerIndex, ix0 + dx, iz0 + dz, seed, field);
      if (!c) continue;
      const relx = bx - c.x;
      const relz = bz - c.z;
      const yN = (y - layer.altitudeM) / Math.max(1, c.envThicknessM);
      const baseMask = smoothstep(c.baseCut - 0.10, c.baseCut + 0.18, yN);
      if (baseMask <= 0) continue;
      const along = relx * wdx + relz * wdz - c.shear * yN * c.envRadiusM;
      const across = relx * sdx + relz * sdz;
      const nx = along / Math.max(1, c.envRadiusM * c.alongStretch);
      const nz = across / Math.max(1, c.envRadiusM);
      const q = nx * nx + nz * nz + yN * yN;
      if (q >= 1.21) continue;
      const r = Math.sqrt(q);
      // Lumpy boundary: low-frequency value noise perturbs the radial distance.
      const lump = (valueNoise2(bx / (c.radiusM * 0.6) + 13.7, bz / (c.radiusM * 0.6) - 7.3, seed + 91 + layerIndex * 131) - 0.5) * 0.38;
      const rr = clamp(r + lump * (1 - 0.6 * Math.min(1, Math.abs(yN))), 0, 1.3);
      const d = (1 - smoothstep(0.32, 1.0, rr)) * c.strength * baseMask;
      if (d > best) best = d;
    }
  }
  return best;
}

/**
 * Analytic cloud density (0..1) at a world point. The three ellipsoidal cluster layers are
 * combined with saturating union; each layer drifts by its documented deterministic wind.
 */
export function sampleCloudDensityWorld(
  x: number, y: number, z: number, timeSimS: number, seed: number, field: CloudFieldModifier = NEUTRAL_CLOUD_FIELD,
): number {
  const px = Number.isFinite(x) ? x : 0;
  const py = Number.isFinite(y) ? y : 0;
  const pz = Number.isFinite(z) ? z : 0;
  let clear = 1;
  for (let li = 0; li < CLOUD_LAYERS.length; li += 1) {
    const d = layerDensityAt(li, px, py, pz, timeSimS, seed, field);
    if (d > 0) clear *= 1 - clamp01(d);
  }
  return clamp01(1 - clear);
}

/** Maps an analytic cloud density to the 0..1 whiteout / in-cloud factor used by the handle. */
export function inCloudFactorFromDensity(density: number): number {
  return smoothstep(0.18, 0.65, density);
}

/** All clusters of one layer whose (drifted) footprint can touch the query square. */
export function cloudClustersInRange(
  layerIndex: number, centerXWorld: number, centerZWorld: number, halfExtentM: number,
  seed: number, timeSimS: number, field: CloudFieldModifier = NEUTRAL_CLOUD_FIELD,
): CloudCluster[] {
  const layer = CLOUD_LAYERS[layerIndex];
  if (!layer) return [];
  const t = Number.isFinite(timeSimS) ? timeSimS : 0;
  const bx = centerXWorld - layer.driftX * t;
  const bz = centerZWorld - layer.driftZ * t;
  const ix0 = Math.floor((bx - halfExtentM) / layer.cellM);
  const ix1 = Math.floor((bx + halfExtentM) / layer.cellM);
  const iz0 = Math.floor((bz - halfExtentM) / layer.cellM);
  const iz1 = Math.floor((bz + halfExtentM) / layer.cellM);
  const out: CloudCluster[] = [];
  for (let iz = iz0; iz <= iz1; iz += 1) {
    for (let ix = ix0; ix <= ix1; ix += 1) {
      const c = cloudClusterAt(layerIndex, ix, iz, seed, field);
      if (!c) continue;
      const reach = halfExtentM + c.radiusM;
      if (Math.abs(c.x - bx) <= reach && Math.abs(c.z - bz) <= reach) out.push(c);
    }
  }
  return out;
}

/**
 * Cloud shadow proxy (0..1) on a ground point at (x, z): the cloud density sampled at the
 * sun-ray intersection with each layer's mid altitude. Zero when the sun is below 3.4 deg.
 */
export function sampleCloudShadowWorld(
  x: number, z: number, sunElevationDeg: number, timeSimS: number, seed: number,
  field: CloudFieldModifier = NEUTRAL_CLOUD_FIELD,
): number {
  const el = clamp(sunElevationDeg, -4, 75);
  const dir = sunDirection(el);
  if (dir.y <= 0.06) return 0;
  let clear = 1;
  for (let li = 0; li < CLOUD_LAYERS.length; li += 1) {
    const layer = CLOUD_LAYERS[li];
    if (layer.shadowWeight <= 0) continue;
    const off = layer.altitudeM / dir.y;
    const sx = x + dir.x * off;
    const sz = z + dir.z * off;
    const d = layerDensityAt(li, sx, layer.altitudeM, sz, timeSimS, seed, field);
    if (d > 0) clear *= 1 - clamp01(d * layer.shadowWeight);
  }
  return clamp01(1 - clear);
}
