// src/environment/shaders.ts
import { SALT_CRUST_TILE_CELLS } from './visualTuning';

// GLSL sources for the RANGE-02 environment lane. All colours arriving in uniforms are LINEAR
// (converted from the sRGB hex strings of pure.ts via THREE.Color). Tone mapping / output colour
// space conversion happen at the end of each fragment shader through three's standard chunks.
// Coordinate convention: world = render + uRenderOrigin (origin.y is normally 0). Procedural
// surface coordinates, LOD cut squares and cloud-shadow lookups MUST use true world positions.

const GLSL_NOISE = /* glsl */ `
float envHash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float envNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = envHash12(i);
  float b = envHash12(i + vec2(1.0, 0.0));
  float c = envHash12(i + vec2(0.0, 1.0));
  float d = envHash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
// Value noise with analytic quintic derivatives: (value in 0..1, d/dpx, d/dpy).
// Avoids 2x2-pixel quad-derivative faceting and needs no extra noise taps.
vec3 envNoiseGrad2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float ux = f.x * f.x * f.x * (f.x * (f.x * 6.0 - 15.0) + 10.0);
  float uy = f.y * f.y * f.y * (f.y * (f.y * 6.0 - 15.0) + 10.0);
  float dx = 30.0 * f.x * f.x * (f.x * (f.x - 2.0) + 1.0);
  float dy = 30.0 * f.y * f.y * (f.y * (f.y - 2.0) + 1.0);
  float a = envHash12(i);
  float b = envHash12(i + vec2(1.0, 0.0));
  float c = envHash12(i + vec2(0.0, 1.0));
  float d = envHash12(i + vec2(1.0, 1.0));
  float k1 = b - a;
  float k2 = c - a;
  float k3 = a - b - c + d;
  return vec3(a + k1 * ux + k2 * uy + k3 * ux * uy, dx * (k1 + k3 * uy), dy * (k2 + k3 * ux));
}
float envFbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * envNoise2(p);
    p = p * 2.03 + vec2(17.1, -9.2);
    a *= 0.5;
  }
  return s / 0.9375;
}
float envPow5(float x) { float x2 = x * x; return x2 * x2 * x; }
float envPow7(float x) { float x2 = x * x; float x4 = x2 * x2; return x4 * x2 * x; }
float envPow8(float x) { float x2 = x * x; float x4 = x2 * x2; return x4 * x4; }
float envFbm3(vec2 p) {
  float s = 0.5 * envNoise2(p);
  p = p * 2.03 + vec2(17.1, -9.2);
  s += 0.25 * envNoise2(p);
  p = p * 2.03 + vec2(17.1, -9.2);
  s += 0.125 * envNoise2(p);
  return s / 0.875;
}
`;

// Shared analytic sky radiance used by the sky dome and water reflections so they match.
const GLSL_SKY_RADIANCE = /* glsl */ `
vec3 envSkyBaseRadiance(
  vec3 dir, vec3 sunDir, vec3 zenith, vec3 horizon, vec3 haze, vec3 sunColor, float glowWeight
) {
  // Avoid asin/pow in a helper called by both sky and every water pixel: sqrt matches pow(elev,.44).
  float t = sqrt(clamp(dir.y * 0.72, 0.0, 1.0));
  vec3 col = mix(horizon, zenith, t);

  // Subtle Rayleigh blue enrichment above the aerosol horizon band.
  float midSky = smoothstep(0.04, 0.32, dir.y) * (1.0 - smoothstep(0.45, 1.15, dir.y));
  col *= mix(vec3(1.0), vec3(0.93, 0.99, 1.07), midSky * 0.45);

  // Warm forward-scattered horizon band around the solar azimuth.
  vec3 flatDir = normalize(vec3(dir.x, 0.0, dir.z) + vec3(1e-5, 0.0, 0.0));
  vec3 flatSun = normalize(vec3(sunDir.x, 0.0, sunDir.z) + vec3(1e-5, 0.0, 0.0));
  float sunAz = max(dot(flatDir, flatSun), 0.0);
  float band = 1.0 / (1.0 + max(dir.y, 0.0) * 12.0);
  col += sunColor * band * (0.035 + 0.19 * sunAz * sunAz * sunAz);

  // Multi-lobe Mie aureole via binary exponentiation (exact powers, no libm pow/exp).
  float mu = max(dot(dir, sunDir), 0.0);
  float mu2 = mu * mu;
  float mu4 = mu2 * mu2;
  float mu8 = mu4 * mu4;
  float mu16 = mu8 * mu8;
  float mu32 = mu16 * mu16;
  float mu64 = mu32 * mu32;
  float mu128 = mu64 * mu64;
  float mu256 = mu128 * mu128;
  float mu512 = mu256 * mu256;
  float p42 = mu32 * mu8 * mu2;
  float p700 = mu512 * mu128 * mu32 * mu16 * mu8 * mu4;
  float glow = mu2 * mu2 * mu * 0.18 + p42 * 0.36 + p700 * 1.2;
  float mieH = 1.0 / (1.0 + max(dir.y, 0.0) * 5.0);
  col += sunColor * glow * glowWeight * (0.35 + 0.65 * mieH);
  float hr = 1.0 / (1.0 + abs(dir.y) * 20.0);
  col = mix(col, haze, clamp(hr * hr * 0.24, 0.0, 1.0));
  return col;
}
`;

// Seabed albedo shared by the terrain shader (submerged edge) and water refraction.
const GLSL_SEABED = /* glsl */ `
vec3 envSeabedColor(vec2 wxz, float h, float grain) {
  float depth = max(0.0, -h);
  vec3 sand = mix(vec3(0.34, 0.275, 0.175), vec3(0.22, 0.185, 0.12), grain);
  vec3 silt = mix(vec3(0.12, 0.13, 0.085), vec3(0.065, 0.085, 0.065), grain);
  vec3 c = mix(sand, silt, smoothstep(4.0, 48.0, depth));
  float reef = smoothstep(0.68, 0.86, grain);
  c = mix(c, vec3(0.085, 0.09, 0.078), reef * 0.6 * (1.0 - smoothstep(30.0, 90.0, depth)));
  return c;
}
`;

export const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_Position.z = gl_Position.w;
}
`;

export const SKY_FRAGMENT = /* glsl */ `
precision highp float;
uniform vec3 uSunDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uHaze;
uniform vec3 uGround;
uniform vec3 uSunColor;
uniform vec3 uCloudFog;
uniform float uHorizonDip;
uniform float uStarVisibility;
uniform float uInCloud;
uniform float uSunDisk;
varying vec3 vDir;

${GLSL_SKY_RADIANCE}

float skyHash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float starLayer(vec3 dir, float scale, float threshold) {
  vec3 p = dir * scale;
  vec3 c = floor(p);
  vec3 f = fract(p) - 0.5;
  float rnd = skyHash13(c);
  float present = step(threshold, rnd);
  float core = 1.0 - smoothstep(0.03, 0.42, length(f));
  float bright = 0.35 + 0.65 * skyHash13(c + 7.1);
  return present * core * bright;
}

void main() {
  vec3 dir = normalize(vDir);
  vec3 col = envSkyBaseRadiance(dir, uSunDir, uZenith, uHorizon, uHaze, uSunColor, 0.22 + 0.78 * uSunDisk);

  // Sharp solar disk, softened by horizon air mass.
  float elev = asin(clamp(dir.y, -1.0, 1.0));
  float h = elev + uHorizonDip;
  float mu = max(dot(dir, uSunDir), 0.0);
  float disk = smoothstep(0.999972, 0.999992, mu);
  float horizonExt = mix(0.35, 1.0, smoothstep(0.0, 0.18, max(h, 0.0)));
  col += uSunColor * disk * 22.0 * uSunDisk * horizonExt * smoothstep(-0.01, 0.02, h);

  // Anti-solar twilight arch (Belt of Venus proxy) close to the horizon.
  float antiSun = max(dot(normalize(vec3(dir.x, 0.0, dir.z) + vec3(1e-5, 0.0, 0.0)), -normalize(vec3(uSunDir.x, 0.0, uSunDir.z) + vec3(1e-5, 0.0, 0.0))), 0.0);
  float archX = (h - 0.055) * 14.0;
  float duskBand = exp(-archX * archX);
  float lowSun = (1.0 - smoothstep(0.08, 0.36, uSunDir.y)) * smoothstep(-0.06, 0.06, uSunDir.y);
  col += vec3(0.16, 0.07, 0.11) * duskBand * antiSun * lowSun * 0.45;

  // Procedural star lattice (no texture). Fades near the horizon and with daylight.
  float starVis = uStarVisibility * smoothstep(0.02, 0.28, h);
  if (starVis > 0.001) {
    float s = starLayer(dir, 230.0, 0.9955) + starLayer(dir, 95.0, 0.998) * 1.7;
    col += vec3(0.82, 0.90, 1.0) * s * starVis * (0.55 + 0.45 * (1.0 - clamp(h, 0.0, 1.0)));
  }

  // Smooth Earth-limb fill below the apparent dipped horizon (avoids a hard sky/sea seam).
  float below = 1.0 - smoothstep(-0.014, 0.016, h);
  vec3 limbCol = mix(uHaze, uGround, clamp(-h * 4.5, 0.0, 1.0));
  col = mix(col, limbCol, below);

  // In-cloud whiteout blends the entire sky toward the cloud-scattered light colour.
  col = mix(col, uCloudFog, clamp(uInCloud, 0.0, 1.0));

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const TERRAIN_VERTEX = /* glsl */ `
uniform vec3 uRenderOrigin;
varying vec3 vWorld;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec3 vViewPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vWorldPos = wp.xyz + uRenderOrigin;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 mv = viewMatrix * wp;
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

export const TERRAIN_FRAGMENT = /* glsl */ `
precision highp float;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uGroundColor;
uniform vec3 uHazeColor;
uniform vec3 uCloudFogColor;
uniform float uSunIntensity;
uniform float uHemiIntensity;
uniform float uHazeDensity;
uniform float uInCloud;
uniform float uTime;
uniform float uDetailScale;
uniform float uCloudShadowStrength;
uniform vec2 uShadowCenter;
uniform float uShadowSize;
uniform sampler2D uShadowMap;
uniform sampler2D uSaltMap;
uniform float uCutHalf;
uniform vec2 uCutCenter;
uniform float uBumpStrength;
uniform float uCrackCellM;
uniform float uCrackStrength;
uniform float uSnowLineM;
uniform float uWetBandM;
uniform float uSunInscatter;
uniform float uMarkOpacity;
varying vec3 vWorld;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec3 vViewPos;

${GLSL_NOISE}
${GLSL_SEABED}

void main() {
  // Early LOD cut discard FIRST (before any derivatives or noise) so hidden outer-ring
  // overlap pixels terminate immediately instead of shading through derivative quads.
  if (uCutHalf > 0.0) {
    if (abs(vWorldPos.x - uCutCenter.x) < uCutHalf && abs(vWorldPos.z - uCutCenter.y) < uCutHalf) discard;
  }
  vec2 wxz = vWorldPos.xz;
  float r = length(wxz);
  float h = vWorldPos.y;
  float footprint = max(length(dFdx(wxz)), length(dFdy(wxz)));
  float hFw = fwidth(h);
  float fwr = fwidth(r);
  float fwz = fwidth(wxz.y);
  float fwx = fwidth(wxz.x);

  vec3 Ng = normalize(vNormalW);
  vec3 N = Ng;
  float dist = length(vViewPos);
  float nearDetail = 1.0 / (1.0 + dist * 0.00042);
  float dryW = 1.0 - smoothstep(9000.0, 14000.0, r);

  float n1 = envFbm3(wxz * 0.00042 + vec2(3.1, -4.7));   // ~2.4 km land-cover variation
  float n2 = envFbm3(wxz * 0.0031 - vec2(1.7, -2.3));    // ~320 m patches
  // b1 gives both 48 m material mottling and smooth analytic micro-normal gradients.
  // Non-axis-aligned rotation + low-frequency domain warp hides value-noise lattice lines.
  vec2 bCoord1 = mat2(0.80, -0.60, 0.60, 0.80) * wxz * 0.021 + vec2(n2, n1) * 2.6 + vec2(5.3, -1.7);
  vec3 b1 = envNoiseGrad2(bCoord1);
  float fadeB1 = 1.0 - smoothstep(3.5, 10.0, footprint);
  float n3 = b1.x;

  float slopeGeo = 1.0 - clamp(Ng.y, 0.0, 1.0);
  float northFace = clamp(-Ng.z * 2.2, 0.0, 1.0);

  // Straight-line material layering (compiler-friendly SIMD basic blocks, like baseline):
  // 3+3 octave macro FBM + one analytic-gradient crag noise + one fine grain noise (< baseline taps).
  float fadeB2 = (1.0 - smoothstep(0.3, 1.05, footprint)) * uDetailScale;
  vec2 bCoord2 = mat2(0.36, -0.93, 0.93, 0.36) * wxz * 0.125 + vec2(n1, n3) * 4.2 - 2.1;
  float n4 = envNoise2(bCoord2);

  // Dry-lake alkaline crust (one mipmapped texture fetch gives hardware-filtered polygon cracks).
  vec2 saltBaseUV = mat2(0.80, -0.60, 0.60, 0.80) * wxz / (max(uCrackCellM, 1.2) * ${SALT_CRUST_TILE_CELLS.toFixed(1)});
  vec2 saltUV = saltBaseUV + (vec2(n1, fract(n1 * 3.7 + n2 * 0.3)) - 0.5) * 0.06;
  vec3 st = texture2D(uSaltMap, saltUV).rgb;
  vec3 salt = mix(vec3(0.215, 0.20, 0.165), vec3(0.45, 0.42, 0.35), clamp(n1 * 0.62 + n2 * 0.38, 0.0, 1.0));
  salt = mix(salt, vec3(0.255, 0.23, 0.18), smoothstep(0.56, 0.78, n2 + (n3 - 0.5) * 0.25) * 0.55);
  salt *= 0.92 + 0.16 * st.g;
  salt = mix(salt, vec3(0.52, 0.49, 0.42), st.b * 0.24);
  salt *= 1.0 - st.r * uCrackStrength * 0.58;
  salt *= 0.97 + 0.06 * (n3 - 0.5) * fadeB1;

  // Land cover: dry grass, sage scrub, soil, coastal sand, strata rock, talus, snow and wet shore.
  float moisture = clamp(n1 * 0.55 + n2 * 0.35 + northFace * 0.2 - slopeGeo * 0.45 + (n3 - 0.5) * 0.12, 0.0, 1.0);
  vec3 plain = mix(vec3(0.14, 0.115, 0.060), vec3(0.062, 0.082, 0.035), smoothstep(0.30, 0.70, moisture));
  plain = mix(plain, vec3(0.038, 0.060, 0.028), smoothstep(0.60, 0.94, moisture) * 0.72);
  plain = mix(plain, vec3(0.15, 0.102, 0.060), smoothstep(0.58, 0.78, n2 + slopeGeo * 0.3) * 0.58);
  plain *= 0.86 + 0.24 * mix(0.5, n3, fadeB1) + 0.24 * (n4 - 0.5) * fadeB2;

  float wet = (1.0 - smoothstep(0.0, max(uWetBandM, 0.5), h + (n2 - 0.5) * 1.4)) * (1.0 - dryW);
  float sand = smoothstep(-2.0, 2.0, h) * (1.0 - smoothstep(14.0, 55.0, h + (n3 - 0.5) * 10.0)) * (1.0 - dryW);
  vec3 sandCol = mix(vec3(0.36, 0.29, 0.185), vec3(0.22, 0.175, 0.105), wet * 0.85) * (0.9 + 0.2 * n4);
  vec3 base = mix(plain, sandCol, sand);

  float rock = smoothstep(0.11, 0.33, slopeGeo + (n2 - 0.5) * 0.30 + (n3 - 0.5) * 0.16);
  float strataFade = 1.0 - smoothstep(6.0, 26.0, hFw);
  float strata = 0.5 + 0.5 * sin((h * 0.052 + n2 * 6.0 + n3 * 1.1) * 6.2831853);
  float strataBand = mix(0.5, smoothstep(0.25, 0.85, strata), strataFade);
  vec3 rockCol = mix(vec3(0.055, 0.057, 0.060), vec3(0.175, 0.158, 0.132), clamp(strataBand * 0.58 + n3 * 0.38, 0.0, 1.0));
  rockCol = mix(rockCol, vec3(0.19, 0.12, 0.078), smoothstep(0.66, 0.88, n1) * 0.26);
  rockCol *= 0.86 + 0.26 * mix(0.5, n4, fadeB2);
  float scree = smoothstep(0.09, 0.21, slopeGeo) * (1.0 - smoothstep(0.30, 0.46, slopeGeo)) * smoothstep(0.48, 0.78, n2);
  base = mix(base, rockCol, rock * (1.0 - dryW));
  base = mix(base, mix(rockCol, plain, 0.42), scree * 0.48 * (1.0 - dryW));

  float snowLine = uSnowLineM - 220.0 * northFace + (n2 - 0.5) * 320.0;
  float snowH = h + (n2 - 0.5) * 460.0 + (n3 - 0.5) * 250.0 * fadeB1;
  float snow = smoothstep(snowLine, snowLine + 260.0, snowH) * (1.0 - smoothstep(0.42, 0.82, slopeGeo + (n3 - 0.5) * 0.24));
  snow *= mix(0.55, 1.0, smoothstep(0.28, 0.66, n3));
  base = mix(base, vec3(0.70, 0.74, 0.78) * (0.94 + 0.10 * n3), snow * (1.0 - dryW));

  base = mix(base, base * 0.5 + vec3(0.012, 0.010, 0.007), wet * 0.78);
  base = mix(base, envSeabedColor(wxz, h, n3), (1.0 - smoothstep(-24.0, -0.5, h)) * (1.0 - dryW));
  base = mix(base, salt, dryW);

  // Analytic heightfield micro-relief normal (smooth quintic gradient, rotated + domain warped).
  float rockMask0 = smoothstep(0.11, 0.32, slopeGeo + (n2 - 0.5) * 0.28 + (n3 - 0.5) * 0.12);
  float amp1 = (0.45 + 3.4 * rockMask0) * fadeB1;
  vec2 microSlope = b1.yz * (0.021 * amp1);
  microSlope = mix(microSlope, microSlope * 0.08, dryW);
  microSlope = clamp(microSlope * uBumpStrength, vec2(-0.38), vec2(0.38));
  N = normalize(Ng + vec3(-microSlope.x, 0.0, -microSlope.y));

  // Procedural range calibration marks (synthetic range marks, derivative-antialiased).
  if (dryW > 0.01 && r < 9200.0) {
    float ringPhase = abs(fract(r / 1000.0 + 0.5) - 0.5) * 1000.0;
    float ring = 1.0 - smoothstep(fwr * 0.6, fwr * 2.2 + 0.4, ringPhase);
    ring *= step(500.0, r) * (1.0 - smoothstep(8200.0, 8600.0, r));
    float crossZ = 1.0 - smoothstep(fwz * 0.6, fwz * 2.2 + 0.4, abs(wxz.y));
    float crossX = 1.0 - smoothstep(fwx * 0.6, fwx * 2.2 + 0.4, abs(wxz.x));
    float tickPhaseX = abs(fract(wxz.x / 500.0 + 0.5) - 0.5) * 500.0;
    float tickX = (1.0 - smoothstep(fwx * 0.7, fwx * 2.2 + 0.4, tickPhaseX)) * (1.0 - smoothstep(22.0, 46.0, abs(wxz.y)));
    float tickPhaseZ = abs(fract(wxz.y / 500.0 + 0.5) - 0.5) * 500.0;
    float tickZ = (1.0 - smoothstep(fwz * 0.7, fwz * 2.2 + 0.4, tickPhaseZ)) * (1.0 - smoothstep(22.0, 46.0, abs(wxz.x)));
    float mark = clamp(max(max(ring, max(crossZ, crossX)), max(tickX, tickZ)), 0.0, 1.0);
    mark *= (1.0 - smoothstep(4800.0, 8800.0, r)) * (0.45 + 0.55 * n3) * uMarkOpacity;
    base = mix(base, vec3(0.56, 0.53, 0.46), mark);
  }

  float ndl = max(dot(N, uSunDir), 0.0);

  // Analytic cloud shadow lookup in TRUE world coordinates (correct after origin rebasing).
  float shadow = 0.0;
  if (uCloudShadowStrength > 0.001) {
    vec2 suv = (wxz - uShadowCenter) / uShadowSize + 0.5;
    vec2 e = smoothstep(vec2(0.0), vec2(0.08), suv) * smoothstep(vec2(0.0), vec2(0.08), vec2(1.0) - suv);
    shadow = texture2D(uShadowMap, suv).r * e.x * e.y * uCloudShadowStrength;
  }
  float sunVis = 1.0 - 0.68 * shadow;
  float sunUp = smoothstep(-0.02, 0.06, uSunDir.y);

  // Dielectric specular on wet shore, salt crust and snow; rougher soil/rock (GGX rational, no pow).
  float rough = mix(0.86, 0.78, rock);
  rough = mix(rough, 0.58, max(dryW * 0.55, snow * 0.65));
  rough = mix(rough, 0.22, wet);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 H = normalize(V + uSunDir);
  float ndh = max(dot(N, H), 0.0);
  float a = rough * rough;
  float a2 = a * a;
  float specDenom = ndh * ndh * (a2 - 1.0) + 1.0;
  float spec = (a2 * a2) / max(specDenom * specDenom, 1e-4) * (0.018 + 0.14 * wet + 0.016 * dryW);
  float ndv = max(dot(N, V), 0.0);
  float grazing = envPow5(1.0 - ndv);
  vec3 skyGloss = mix(uHazeColor, uSkyColor, 0.4) * (wet * grazing * 0.32 * uHemiIntensity);

  float hemiMix = 0.5 + 0.5 * N.y;
  vec3 ambient = mix(uGroundColor * 1.12, mix(uHazeColor, uSkyColor, 0.45), hemiMix) * (uHemiIntensity * 0.60);
  float ao = clamp(0.80 + 0.22 * N.y - 0.12 * slopeGeo, 0.58, 1.0);
  ambient *= ao * (1.0 - 0.16 * shadow);
  vec3 direct = uSunColor * (uSunIntensity * sunUp * sunVis * ndl);
  vec3 col = base * (direct + ambient) + (uSunColor * (uSunIntensity * sunUp * sunVis) * spec) + skyGloss * (1.0 - shadow * 0.5);

  // Height-aware Beer-Lambert aerial perspective with warm forward Mie in-scattering.
  float camY = max(cameraPosition.y, 0.0);
  float avgAlt = 0.5 * (camY + max(h, 0.0));
  float hazeMul = clamp(1.0 + (camY - avgAlt) * 0.0002, 0.55, 1.6);
  float dens = uHazeDensity * (0.68 * hazeMul) + uInCloud * 0.014;
  vec3 viewDir = normalize(vWorld - cameraPosition);
  float mie = envPow8(max(dot(viewDir, uSunDir), 0.0)) * uSunInscatter * clamp(uSunIntensity * 0.35, 0.0, 1.2) * (1.0 - uInCloud);
  vec3 fogCol = mix(uHazeColor, uCloudFogColor, clamp(uInCloud, 0.0, 1.0)) + uSunColor * (mie * 0.55);
  float fogF = 1.0 - exp(-dist * dens);
  col = mix(col, fogCol, clamp(fogF, 0.0, 1.0));

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const WATER_VERTEX = /* glsl */ `
uniform vec3 uRenderOrigin;
varying vec3 vWorld;
varying vec3 vWorldPos;
varying vec3 vViewPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  // Earth-curvature drop beyond 25 km matches the terrain rings and horizon dip.
  float d = max(length(wp.xz - cameraPosition.xz) - 25000.0, 0.0);
  wp.y -= (d * d) / (2.0 * 6371000.0);
  vWorld = wp.xyz;
  vWorldPos = wp.xyz + uRenderOrigin;
  vec4 mv = viewMatrix * wp;
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

export const WATER_FRAGMENT = /* glsl */ `
precision highp float;
precision highp int;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSkyColor;
uniform vec3 uHazeColor;
uniform vec3 uCloudFogColor;
uniform float uSunIntensity;
uniform float uHemiIntensity;
uniform float uHazeDensity;
uniform float uInCloud;
uniform float uTime;
uniform float uDetailScale;
uniform float uWaveSlopeScale;
uniform float uCloudsVisible;
uniform float uCloudShadowStrength;
uniform vec2 uShadowCenter;
uniform float uShadowSize;
uniform sampler2D uShadowMap;
uniform int uSeed;
uniform float uRefractionStrength;
uniform float uAbsorptionScale;
uniform vec3 uAbsorption;
uniform vec3 uShallowColor;
uniform vec3 uDeepColor;
uniform float uFoamDepthM;
uniform float uFoamIntensity;
uniform float uGlintRoughness;
uniform float uReflectionStrength;
varying vec3 vWorld;
varying vec3 vWorldPos;
varying vec3 vViewPos;

${GLSL_NOISE}
${GLSL_SKY_RADIANCE}
${GLSL_SEABED}

// Exact integer-lattice replica of shared/terrain.ts (hashInt2 + quintic value noise).
// Only used inside the coastal bathymetry band; x > 34 km is analytically constant -145 m.
float envTerrainHashI(int ix, int iz, int seed) {
  uint h = (uint(ix) * 374761393u) ^ (uint(iz) * 668265263u) ^ (uint(seed) * 1442695041u);
  h = (h ^ (h >> 13u)) * 1274126177u;
  h = h ^ (h >> 16u);
  return float(h) * (1.0 / 4294967296.0);
}
float envTerrainVNoise(float x, float z, int seed) {
  float ix = floor(x);
  float iz = floor(z);
  float fx = x - ix;
  float fz = z - iz;
  float u = fx * fx * fx * (fx * (fx * 6.0 - 15.0) + 10.0);
  float v = fz * fz * fz * (fz * (fz * 6.0 - 15.0) + 10.0);
  int i0 = int(ix);
  int k0 = int(iz);
  float a = envTerrainHashI(i0, k0, seed);
  float b = envTerrainHashI(i0 + 1, k0, seed);
  float c = envTerrainHashI(i0, k0 + 1, seed);
  float d = envTerrainHashI(i0 + 1, k0 + 1, seed);
  return mix(mix(a, b, u), mix(c, d, u), v);
}
float envTerrainFbm4(float x, float z, int seed) {
  float f = 1.0;
  float amp = 0.5;
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    s += amp * envTerrainVNoise(x * f, z * f, seed + i * 1013);
    amp *= 0.5;
    f *= 2.03;
  }
  return s / 0.9375;
}
float envTerrainHeightExact(vec2 wxz) {
  // Exact algebraic early-outs (zero approximation, just skip terms multiplied by zero).
  if (wxz.x > 34000.0) return -145.0;
  float r = length(wxz);
  float dryW = 1.0 - smoothstep(9000.0, 14000.0, r);
  float n1 = envTerrainFbm4(wxz.x / 6500.0, wxz.y / 6500.0, uSeed);
  float coastLine = 22000.0 + (n1 - 0.5) * 9000.0;
  // Once coastT is saturated at 1 and dryW at 0, outerH is identically -145 m.
  if (wxz.x >= coastLine + 6500.0 && r >= 14000.0) return -145.0;
  float n2 = envTerrainFbm4(wxz.x / 17000.0 + 31.7, wxz.y / 17000.0 - 17.3, uSeed + 77);
  float mountainMask = smoothstep(0.5, 0.76, n2);
  float ridge = 1.0 - abs(2.0 * envTerrainVNoise(wxz.x / 5200.0, wxz.y / 5200.0, uSeed + 303) - 1.0);
  float landH = 180.0 + (n1 - 0.5) * 520.0 + mountainMask * (ridge * ridge * 3100.0 + 260.0);
  float coastT = smoothstep(coastLine - 4500.0, coastLine + 6500.0, wxz.x);
  float outerH = landH * (1.0 - coastT) + (-145.0) * coastT;
  return 40.0 * dryW + outerH * (1.0 - dryW);
}

// Three directional swells + three octaves of analytic-gradient chop (no periodic corduroy).
vec2 envWaveGradient(
  vec2 w, float t, float microFade, float fineFade, vec2 phaseNoise, float gustMask
) {
  vec2 g = vec2(0.0);
  float p1 = dot(w, vec2(0.82, 0.5724)) * 0.027314 - 0.5176 * t + (phaseNoise.x - 0.5) * 12.0;
  float p2 = dot(w, vec2(-0.4472, 0.8944)) * 0.05712 - 0.7487 * t + (phaseNoise.y - 0.5) * 14.0;
  g += vec2(0.82, 0.5724) * (0.0200 * cos(p1));
  g += vec2(-0.4472, 0.8944) * (0.0190 * cos(p2));
  if (microFade > 0.02) {
    float p3 = dot(w, vec2(0.96, -0.28)) * 0.1496 - 1.2115 * t + (phaseNoise.x - 0.5) * 19.0;
    g += vec2(0.96, -0.28) * ((0.0170 * microFade) * cos(p3));
  }
  // Non-periodic, rotated lattice-gradient chop (ampMetres * freqPerMetre weights).
  vec3 gA = envNoiseGrad2(mat2(0.80, -0.60, 0.60, 0.80) * w * 0.016 + vec2(t * 0.06, -t * 0.04));
  g += (mat2(0.80, 0.60, -0.60, 0.80) * gA.yz) * 0.026;
  if (microFade > 0.02) {
    vec3 gB = envNoiseGrad2(mat2(0.36, 0.93, -0.93, 0.36) * w * 0.055 - vec2(t * 0.15, t * 0.11) + 13.1);
    g += (mat2(0.36, -0.93, 0.93, 0.36) * gB.yz) * (0.025 * microFade);
  }
  if (fineFade > 0.02) {
    vec3 gC = envNoiseGrad2(mat2(0.6, 0.8, -0.8, 0.6) * w * 0.21 + vec2(-t * 0.28, t * 0.22));
    g += (mat2(0.6, -0.8, 0.8, 0.6) * gC.yz) * (0.017 * fineFade);
  }
  return g * (1.0 + gustMask * 0.8); // caller applies wind / wave scale
}

void main() {
  float t = uTime;
  vec2 wxz = vWorldPos.xz;
  // Derivatives in uniform control flow before branches.
  float footprint = max(length(dFdx(wxz)), length(dFdy(wxz)));
  float dist = length(vViewPos);

  float h0 = envTerrainHeightExact(wxz);
  float depthGuess = max(0.0, -h0);

  float microFade = 1.0 - smoothstep(0.6, 3.5, footprint);
  float fineFade = (1.0 - smoothstep(0.12, 0.55, footprint)) * uDetailScale;
  float gustN = envNoise2(wxz * 0.00055 + vec2(t * 0.006, -t * 0.004));
  float phaseB = envNoise2(wxz * 0.0014 + vec2(-t * 0.011, t * 0.007) + 7.3);
  float gustMask = smoothstep(0.24, 0.76, gustN);
  float effMicroFade = uDetailScale > 0.5 ? microFade : 0.0; // low tier keeps 2 swells + base chop only
  vec2 grad = envWaveGradient(wxz, t, effMicroFade, fineFade, vec2(gustN, phaseB), gustMask) * uWaveSlopeScale;
  float gradLen = length(grad);
  if (gradLen > 0.24) grad *= 0.24 / gradLen;
  float capFade = fineFade;
  vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));

  vec3 V = normalize(cameraPosition - vWorld);
  float ndv = max(dot(N, V), 0.001);
  float fres = 0.02 + 0.98 * envPow5(1.0 - ndv);

  // Cloud shadows affect direct sun, glitter and caustics on the water as well.
  float shadow = 0.0;
  if (uCloudShadowStrength > 0.001) {
    vec2 suv = (wxz - uShadowCenter) / uShadowSize + 0.5;
    vec2 e = smoothstep(vec2(0.0), vec2(0.08), suv) * smoothstep(vec2(0.0), vec2(0.08), vec2(1.0) - suv);
    shadow = texture2D(uShadowMap, suv).r * e.x * e.y * uCloudShadowStrength;
  }
  float cloudVis = 1.0 - 0.68 * shadow;
  float sunUp = smoothstep(-0.02, 0.08, uSunDir.y);
  vec3 sunLight = uSunColor * (uSunIntensity * sunUp * cloudVis);
  vec3 ambientLight = mix(uHazeColor, uSkyColor, 0.42) * (uHemiIntensity * 0.72);

  // Snell refraction of the underwater view ray + Beer-Lambert water-column optics.
  vec3 refr = refract(-V, N, 1.0 / 1.333);
  if (refr.y > -0.06) refr = normalize(refr + vec3(0.0, -0.35, 0.0));
  vec2 shift = refr.xz * (min(depthGuess, 120.0) / max(-refr.y, 0.22)) * uRefractionStrength;
  float shiftLen = length(shift);
  if (shiftLen > 34.0) shift *= 34.0 / shiftLen;
  vec2 bottomXZ = wxz + shift;
  // High tier refines the bottom intersection with a second exact height lookup near shore;
  // medium/low and deep water reuse the first sample to cap ALU cost.
  float bedH = h0;
  if (uDetailScale > 0.85 && depthGuess < 16.0 && depthGuess > 0.0) {
    bedH = envTerrainHeightExact(bottomXZ);
  }
  float depth = max(0.0, -bedH);
  float pathLen = depth / max(-refr.y, 0.18);
  vec3 T = exp(-uAbsorption * (pathLen * uAbsorptionScale));

  float grainB = depth < 60.0 ? envNoise2(bottomXZ * 0.045) : 0.5;
  vec3 bedAlbedo = envSeabedColor(bottomXZ, -bedH, grainB);
  vec3 causticLight = vec3(0.0);
  if (depth < 22.0 && uDetailScale > 0.5) {
    float c1 = envNoise2(bottomXZ * 0.32 + vec2(t * 0.22, -t * 0.17));
    float c2 = envNoise2(bottomXZ * 0.29 - vec2(t * 0.18, t * 0.25) + 7.1);
    float depthCaustic = 1.0 / (1.0 + depth * 0.16);
    float caustic = envPow5(max(0.0, 1.0 - abs(c1 - c2) * 4.2)) * depthCaustic;
    causticLight = uSunColor * (caustic * uSunIntensity * sunUp * cloudVis * 0.55);
  }
  float depthFade = 1.0 / (1.0 + depth * 0.085); // shared smooth depth decay (one divide, no extra exp)
  vec3 bottomRad = bedAlbedo * (sunLight * 0.85 + ambientLight) + causticLight * (bedAlbedo * 3.0);
  vec3 scatterCol = mix(uDeepColor, uShallowColor, depthFade) * (0.35 + 0.85 * uHemiIntensity)
    + uSunColor * (uSunIntensity * 0.012 * sunUp * cloudVis);
  vec3 waterBody = bottomRad * T + scatterCol * (1.0 - T);

  // Backlit jade subsurface glow through shallow, tilted wave crests.
  float forward = max(dot(-V, uSunDir), 0.0);
  float sss = envPow5(forward) * (1.0 - ndv) * (1.0 - ndv) * depthFade * uSunIntensity * sunUp * cloudVis;
  waterBody += uShallowColor * (sss * 2.2);

  // Analytic sky + cloud-deck reflection, blurred and broken up by wave normals.
  vec3 R = reflect(-V, N);
  R.y = max(R.y, 0.012);
  R = normalize(R);
  float glowWeight = 0.22 + 0.78 * clamp(uSunIntensity / 3.0, 0.0, 1.0);
  vec3 skyRef = envSkyBaseRadiance(R, uSunDir, uZenith, uHorizon, uHazeColor, uSunColor, glowWeight);
  if (uCloudsVisible > 0.01 && uDetailScale > 0.65) {
    float tCloud = 2300.0 / max(R.y, 0.02);
    vec2 cPos = wxz + R.xz * tCloud + vec2(7.0, -3.0) * t;
    float cf = envFbm3(cPos * 0.00034);
    float cMask = smoothstep(0.46, 0.70, cf) * (1.0 - smoothstep(45000.0, 125000.0, tCloud)) * uCloudsVisible;
    float cShade = mix(0.42, 1.15, smoothstep(0.45, 0.8, cf));
    vec3 cloudRefCol = mix(uHazeColor * 0.62, uSunColor * (0.28 + uSunIntensity * 0.26) + uSkyColor * 0.16, 0.55)
      * cShade * (0.4 + 0.6 * uHemiIntensity);
    skyRef = mix(skyRef, cloudRefCol, cMask * 0.68);
  }
  // Low-angle reflection of nearby coastal cliffs/hills grounds the shoreline in the water.
  if (uDetailScale > 0.65 && wxz.x < 35000.0 && R.y < 0.42) {
    float dRef = 520.0;
    float hRefl = envTerrainHeightExact(wxz + R.xz * dRef);
    float block = smoothstep(R.y * dRef - 15.0, R.y * dRef + 25.0, hRefl);
    vec3 landRefl = (vec3(0.048, 0.055, 0.042) + uHazeColor * 0.06) * (0.4 + 0.6 * uHemiIntensity);
    skyRef = mix(skyRef, landRefl, block * 0.85);
  }

  vec3 col = mix(waterBody, skyRef, clamp(fres * uReflectionStrength, 0.0, 1.0));

  // GGX solar glitter (bounded to prevent fireflies) plus a weak wide sheen.
  vec3 H = normalize(V + uSunDir);
  float ndl = max(dot(N, uSunDir), 0.0);
  float ndh = max(dot(N, H), 0.0);
  float rough = clamp(uGlintRoughness + (1.0 - microFade) * 0.08, 0.07, 0.3);
  if (uDetailScale > 0.65) {
    float a = rough * rough;
    float a2 = a * a;
    float denom = ndh * ndh * (a2 - 1.0) + 1.0;
    float D = a2 / max(3.14159265 * denom * denom, 1e-5);
    float k = (rough + 1.0) * (rough + 1.0) * 0.125;
    float Gv = ndv / max(ndv * (1.0 - k) + k, 0.01);
    float Gl = ndl / max(ndl * (1.0 - k) + k, 0.01);
    float hv = max(dot(V, H), 0.0);
    float Fh = 0.02 + 0.98 * envPow5(1.0 - hv);
    float spec = (D * Gv * Gl * Fh) / max(4.0 * ndv, 0.02);
    col += sunLight * min(spec, 26.0) * 0.42;
  } else {
    col += sunLight * (pow(ndh, 140.0) * 0.55);
  }
  float ndh2 = ndh * ndh;
  col += sunLight * (ndh2 * ndh2 * ndh2 * 0.035);

  // Shoreline swash, breaking surf lace and wind-driven whitecaps.
  float foamD = max(uFoamDepthM, 1.2);
  float foam = 0.0;
  float foamDistFade = 1.0 - smoothstep(6000.0, 26000.0, dist);
  if (depth < foamD * 1.25 && depth > 0.001 && foamDistFade > 0.01) {
    float fn = uDetailScale > 0.5
      ? (envNoise2(wxz * 0.16 + vec2(t * 0.11, -t * 0.08)) * 0.62 + envNoise2(wxz * 0.58 - vec2(t * 0.19, t * 0.13)) * 0.38)
      : envNoise2(wxz * 0.16 + vec2(t * 0.11, -t * 0.08));
    float waveBand = 0.5 + 0.5 * sin(depth * 2.15 + t * 1.65 + fn * 3.2);
    float breaker = smoothstep(0.62, 0.95, waveBand) * (1.0 - smoothstep(0.8, foamD, depth)) * smoothstep(0.32, 0.68, fn);
    float swash = (1.0 - smoothstep(0.05, 0.9 + 0.95 * fn, depth)) * smoothstep(0.24, 0.62, fn);
    foam = clamp((swash * 0.52 + breaker * 0.42) * uFoamIntensity * foamDistFade, 0.0, 0.82);
  }
  float whitecap = smoothstep(0.115, 0.17, length(grad)) * smoothstep(1.12, 1.55, uWaveSlopeScale) * capFade;
  foam = max(foam, whitecap * 0.55 * uFoamIntensity);
  if (foam > 0.001) {
    vec3 foamCol = (uSunColor * (uSunIntensity * 0.46 * sunUp * (0.55 + 0.45 * cloudVis))
      + mix(uHazeColor, uSkyColor, 0.35) * (uHemiIntensity * 0.85)) * vec3(0.86, 0.89, 0.9);
    col = mix(col, foamCol, foam);
  }

  // Aerial perspective consistent with terrain and sky.
  float hazeMul = clamp(1.0 + cameraPosition.y * 0.0001, 0.55, 1.2);
  float dens = uHazeDensity * (0.88 * hazeMul) + uInCloud * 0.014;
  vec3 fogCol = mix(uHazeColor, uCloudFogColor, clamp(uInCloud, 0.0, 1.0));
  float fogF = 1.0 - exp(-dist * dens);
  col = mix(col, fogCol, clamp(fogF, 0.0, 1.0));

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const CLOUD_VERTEX = /* glsl */ `
attribute float aSeed;
attribute float aPuff;
attribute float aDensity;
uniform float uTime;
uniform int uLayerKind;
varying vec2 vUv;
varying vec3 vMeta;
varying vec2 vHalfSize;
varying vec3 vWorldCenter;
varying vec3 vNormalW;
varying vec3 vViewPos;
varying vec3 vRightW;
varying vec3 vUpW;
varying float vPuffDepth;
void main() {
  vUv = uv;
  vMeta = vec3(aSeed, aPuff, aDensity);
  vec4 centerWorld = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vWorldCenter = centerWorld.xyz;
  float sx = length(instanceMatrix[0].xyz);
  float sy = length(instanceMatrix[1].xyz);
  vHalfSize = vec2(sx, sy) * 0.5;

  // Cylindrical (world-up) billboard: never pinwheels, so cloud tops/bases stay lit correctly.
  vec4 mvCenter = viewMatrix * centerWorld;
  vec3 upView = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  vec3 rightView = cross(upView, vec3(0.0, 0.0, 1.0)) + vec3(1e-5, 0.0, 0.0);
  rightView = normalize(rightView);
  vec3 upOrtho = normalize(cross(vec3(0.0, 0.0, 1.0), rightView));

  vec2 localXY = position.xy * vec2(sx, sy);
  if (uLayerKind == 2) {
    // Cirrus wind shear: gentle slant along the filament axis instead of seed spin.
    localXY.x += localXY.y * 0.42;
  }
  vec3 mvOffset = rightView * localXY.x + upOrtho * localXY.y;
  vec4 mv = vec4(mvCenter.xyz + mvOffset, 1.0);

  vec2 p = uv * 2.0 - 1.0;
  float zc = sqrt(max(0.08, 1.0 - dot(p, p) * 0.85));
  vec3 nView = normalize(rightView * (p.x * 0.78) + upOrtho * (p.y * 0.88 + 0.12) + vec3(0.0, 0.0, zc));
  vNormalW = normalize((vec4(nView, 0.0) * viewMatrix).xyz);
  vRightW = normalize((vec4(rightView, 0.0) * viewMatrix).xyz);
  vUpW = normalize((vec4(upOrtho, 0.0) * viewMatrix).xyz);
  vViewPos = mv.xyz;
  vPuffDepth = length(mvCenter.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

export const CLOUD_FRAGMENT = /* glsl */ `
precision highp float;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uGroundColor;
uniform vec3 uHazeColor;
uniform vec3 uCloudFogColor;
uniform vec3 uTint;
uniform float uSunIntensity;
uniform float uHemiIntensity;
uniform float uHazeDensity;
uniform float uInCloud;
uniform float uOpacity;
uniform float uMaxDist;
uniform float uNearFadeM;
uniform float uTime;
uniform float uSeedBase;
uniform float uDetailScale;
uniform float uSelfShadow;
uniform float uDensityExtinction;
uniform float uSilverLining;
uniform float uHorizonFusion;
uniform int uLayerKind;
varying vec2 vUv;
varying vec3 vMeta;
varying vec2 vHalfSize;
varying vec3 vWorldCenter;
varying vec3 vNormalW;
varying vec3 vViewPos;
varying vec3 vRightW;
varying vec3 vUpW;
varying float vPuffDepth;

${GLSL_NOISE}

float envHg(float mu, float g) {
  float g2 = g * g;
  float b = max(1.0 + g2 - 2.0 * g * mu, 0.001);
  return (1.0 - g2) / (b * sqrt(b));
}

// Returns (optical density proxy, dome thickness chord proxy). Smooth continuous paraboloid
// lobes avoid flat plateaus and hard cutout rims while needing only ONE noise field evaluation.
// Coordinates are world metres in the billboard's tangent plane so wide/short puffs do not stretch.
vec2 cloudVolume(vec2 p, vec2 seedOff, float detailScale) {
  vec2 lp = p * vHalfSize;
  if (uLayerKind == 2) {
    vec2 q = vec2(lp.x * 0.00055, lp.y * 0.0042) + seedOff + vec2(uTime * 0.0012, 0.0);
    float f = envFbm3(q * 1.2);
    float band = 1.0 - smoothstep(0.12, 0.98, abs(p.y) + abs(p.x) * 0.30 + (f - 0.5) * 0.85);
    float endFade = 1.0 - smoothstep(0.45, 1.0, abs(p.x));
    float fibre = envNoise2(vec2(lp.x * 0.0016, lp.y * 0.018) + seedOff * 1.7 + vec2(uTime * 0.002, 0.0));
    float fil = smoothstep(0.26, 0.76, f * 0.76 + fibre * 0.32);
    float envelope = band * endFade;
    return vec2(clamp(envelope * fil * 1.75, 0.0, 1.2), envelope);
  }

  // Cumulus/altocumulus: compressed lower half -> flat-ish condensation base, domed lobes.
  float yScale = uLayerKind == 0 ? mix(1.32, 0.91, smoothstep(-0.28, 0.38, p.y)) : mix(1.16, 0.96, p.y * 0.5 + 0.5);
  vec2 sp = vec2(p.x, (p.y + 0.04) * yScale);
  float r2 = dot(sp, sp);
  vec2 q = lp * (uLayerKind == 0 ? vec2(0.0017, 0.0020) : vec2(0.00125, 0.0018)) + seedOff
    + vec2(uTime * 0.0022, -uTime * 0.0013);
  float f = envFbm3(q);
  float d = envNoise2(lp * 0.0085 + seedOff * 2.3 - vec2(uTime * 0.004, 0.0));
  float rad = sqrt(r2) + (f - 0.5) * 0.76 + (d - 0.5) * 0.22 * detailScale;
  float dome = max(0.0, 1.0 - rad * rad);
  float z = sqrt(dome);
  float lobe = clamp(0.74 + 0.56 * (f - 0.5) + 0.30 * (d - 0.5), 0.25, 1.25);
  return vec2(z * lobe, z);
}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  vec2 seedOff = vec2(vMeta.x * 53.17 + uSeedBase, vMeta.x * 19.31 - uSeedBase * 0.61 + vMeta.y * 7.3);

  vec2 vol = cloudVolume(p, seedOff, uDetailScale);
  float d0 = vol.x;
  float thick = vol.y;
  if (d0 < 0.002) discard;

  // Early alpha rejection BEFORE lighting (saves fill-rate on thin overlapping halo fragments).
  float nearFade = smoothstep(uNearFadeM * 0.28, max(uNearFadeM, 10.0), vPuffDepth);
  float farFade = 1.0 - smoothstep(uMaxDist * 0.74, uMaxDist, vPuffDepth);
  float alpha = (1.0 - exp(-d0 * uDensityExtinction)) * uOpacity * clamp(vMeta.z, 0.35, 1.3) * nearFade * farFade;
  if (alpha < 0.004) discard;

  vec3 N = normalize(vNormalW);
  vec3 viewDir = normalize((vec4(normalize(vViewPos), 0.0) * viewMatrix).xyz);

  // Analytic optical chord toward the sun through the pseudo-ellipsoid lobe (no second noise tap).
  vec3 toCamW = -viewDir;
  vec3 Lloc = normalize(vec3(dot(uSunDir, vRightW), dot(uSunDir, vUpW), dot(uSunDir, toCamW)) + vec3(0.0, 0.0, 1e-4));
  float flatScale = uLayerKind == 2 ? 0.32 : 0.85;
  vec3 P = vec3(p.x * flatScale, p.y * flatScale, thick * flatScale);
  float pl2 = min(dot(P, P), 0.96);
  float plDot = dot(P, Lloc);
  float chord = max(0.0, -plDot + sqrt(max(0.0, plDot * plDot + 1.0 - pl2)));
  float lobeDens = 0.45 + d0 * 1.05;
  float shadowKindScale = uLayerKind == 2 ? 0.30 : 1.0;
  float sunTrans = exp(-chord * lobeDens * 1.95 * uSelfShadow * shadowKindScale);

  float wrap = clamp(dot(N, uSunDir) * 0.55 + 0.55, 0.0, 1.0);
  float mu = dot(viewDir, uSunDir);
  float phase = mix(envHg(mu, 0.60), envHg(mu, -0.24), 0.26);
  float bodyPhase = 0.52 + 0.15 * min(phase, 4.0);

  // Sky-dome ambient + warm ground-bounce ambient, smoothly attenuated inside thick cores.
  vec3 skyAmb = mix(uSkyColor, uHazeColor, 0.20);
  vec3 groundAmb = uGroundColor * 1.15 + uSunColor * (uSunIntensity * 0.02);
  float vertical = clamp(0.44 + 0.44 * p.y + 0.24 * thick, 0.0, 1.0);
  float coreAo = mix(1.0, uLayerKind == 2 ? 0.90 : 0.54, clamp(d0, 0.0, 1.0));
  vec3 ambientCol = mix(groundAmb, skyAmb, vertical) * (0.26 + 0.54 * uHemiIntensity) * coreAo * mix(0.78, 1.06, vertical);
  vec3 directCol = uSunColor * (uSunIntensity * sunTrans * bodyPhase * (0.68 + 0.32 * wrap));
  vec3 col = uTint * (ambientCol + directCol);

  // Silver lining strictly from forward scattering through thin optical depth toward the sun.
  float thinEdge = 1.0 - smoothstep(0.06, 0.38, d0);
  float forwardPeak = envPow7(max(mu, 0.0));
  float silver = thinEdge * forwardPeak * uSilverLining;
  col += uSunColor * (uSunIntensity * silver * 0.85);
  float m2 = max(mu, 0.0);
  col += uSunColor * (uSunIntensity * m2 * m2 * m2 * m2 * (1.0 - clamp(d0, 0.0, 1.0)) * 0.08 * uSilverLining);

  // Distance haze + horizon atmospheric fusion (clouds near horizon melt into the sky).
  float dens = uHazeDensity * 0.88 + uInCloud * 0.01;
  float fogF = 1.0 - exp(-vPuffDepth * dens);
  float horizonBand = exp(-abs(viewDir.y) * 22.0) * smoothstep(12000.0, 45000.0, vPuffDepth);
  vec3 fogCol = mix(uHazeColor, uCloudFogColor, clamp(uInCloud, 0.0, 1.0));
  col = mix(col, fogCol, clamp(max(fogF, horizonBand * uHorizonFusion), 0.0, 1.0));

  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const AIRFLOW_VERTEX = /* glsl */ `
attribute float aAlpha;
attribute vec3 aTint;
varying float vAlpha;
varying vec3 vTint;
void main() {
  vAlpha = aAlpha;
  vTint = aTint;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const AIRFLOW_FRAGMENT = /* glsl */ `
precision highp float;
varying float vAlpha;
varying vec3 vTint;
void main() {
  gl_FragColor = vec4(vTint * vAlpha, 1.0);
}
`;

/** Simple two-stop gradient sky used only by the PMREM environment baker (linear output). */
export const ENV_SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
}
`;

export const ENV_SKY_FRAGMENT = /* glsl */ `
precision highp float;
uniform vec3 uSunDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform float uSunIntensity;
varying vec3 vDir;
void main() {
  vec3 dir = normalize(vDir);
  float up = clamp(dir.y, 0.0, 1.0);
  vec3 col = mix(uHorizon, uZenith, pow(up, 0.46));
  // Below horizon: darkened ground bounce with a small warm reflected-sun component.
  vec3 bounce = (uHorizon * 0.24 + uSunColor * (uSunIntensity * 0.018)) * vec3(0.95, 0.92, 0.86);
  col = mix(bounce, col, smoothstep(-0.08, 0.06, dir.y));
  float mu = max(dot(dir, uSunDir), 0.0);
  col += uSunColor * (pow(mu, 24.0) * 0.6 + pow(mu, 400.0) * 2.0) * uSunIntensity * 0.35;
  gl_FragColor = vec4(col, 1.0);
}
`;
