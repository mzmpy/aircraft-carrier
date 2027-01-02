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
uniform float uLightning;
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

  // Thunderstorm lightning: a cool flash brightens the whole dome, strongest near the zenith.
  col += vec3(0.55, 0.68, 1.0) * uLightning * (0.40 + 0.60 * smoothstep(-0.02, 0.55, h));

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
attribute vec4 aCluster;
attribute float aThick;
attribute vec4 aForm;
attribute float aSpecies;
uniform float uTime;
uniform int uLayerKind;
uniform vec3 uStreakDir;
varying vec2 vP;
varying vec3 vMeta;
varying vec2 vHalfSize;
varying vec3 vNormalW;
varying vec3 vViewPos;
varying vec3 vRightW;
varying vec3 vUpW;
varying vec3 vPlaneOffsetW;
varying vec3 vCenterW;
varying vec4 vCluster;
varying float vThick;
varying vec4 vForm;
varying float vSpecies;
varying float vPuffDepth;
void main() {
  vMeta = vec3(aSeed, aPuff, aDensity);
  vCluster = aCluster;
  vThick = aThick;
  vForm = aForm;
  vSpecies = aSpecies;
  vP = uv * 2.0 - 1.0;
  vec4 centerWorld = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vCenterW = centerWorld.xyz;
  float sx = length(instanceMatrix[0].xyz);
  float sy = length(instanceMatrix[1].xyz);
  // Slow convective breathing: every lobe swells and settles on its own phase.
  float breathe = 1.0 + 0.028 * sin(uTime * 0.060 + aSeed * 43.0) + 0.016 * sin(uTime * 0.137 + aPuff * 17.0);
  sx *= breathe;
  sy *= breathe;
  vHalfSize = vec2(sx, sy) * 0.5;

  // Cylindrical world-up billboard: cloud tops stay lit from above and never pinwheel.
  vec4 mvCenter = viewMatrix * centerWorld;
  vec3 upView = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  vec3 rightView = normalize(cross(upView, vec3(0.0, 0.0, 1.0)) + vec3(1e-5, 0.0, 0.0));
  vec3 upOrtho = normalize(cross(vec3(0.0, 0.0, 1.0), rightView));
  vec2 localXY = position.xy * vec2(sx, sy);
  vec3 offsetView = rightView * localXY.x + upOrtho * localXY.y;
  vec4 mv = vec4(mvCenter.xyz + offsetView, 1.0);

  vec2 p = vP;
  float zc = sqrt(max(0.06, 1.0 - dot(p, p) * 0.84));
  vec3 nView = normalize(rightView * (p.x * 0.84) + upOrtho * (p.y * 0.92 + 0.10) + vec3(0.0, 0.0, zc));
  vNormalW = normalize((vec4(nView, 0.0) * viewMatrix).xyz);
  vRightW = normalize((vec4(rightView, 0.0) * viewMatrix).xyz);
  vUpW = normalize((vec4(upOrtho, 0.0) * viewMatrix).xyz);
  vPlaneOffsetW = (vec4(offsetView, 0.0) * viewMatrix).xyz;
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
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uRenderOrigin;
uniform vec3 uTint;
uniform vec3 uStreakDir;
uniform vec2 uDrift;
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
uniform float uClusterShadow;
uniform float uRelief;
uniform float uMotion;
uniform float uDensityExtinction;
uniform float uSilverLining;
uniform float uHorizonFusion;
uniform float uWeatherDarkness;
uniform float uLightning;
uniform float uCloudOpacity;
uniform int uLayerKind;
varying vec2 vP;
varying vec3 vMeta;
varying vec2 vHalfSize;
varying vec3 vNormalW;
varying vec3 vViewPos;
varying vec3 vRightW;
varying vec3 vUpW;
varying vec3 vPlaneOffsetW;
varying vec3 vCenterW;
varying vec4 vCluster;
varying float vThick;
varying vec4 vForm;
varying float vSpecies;
varying float vPuffDepth;

${GLSL_NOISE}
${GLSL_SKY_RADIANCE}

float envHg(float mu, float g) {
  float g2 = g * g;
  float b = max(1.0 + g2 - 2.0 * g * mu, 0.001);
  return (1.0 - g2) / (b * sqrt(b));
}

// Optical depth through an exponential atmosphere (scale height 8.5 km) along a ray of length
// dist between two altitudes. Clouds near the horizon sit behind far more air than overhead ones.
float envAerialTau(float dist, float y0, float y1, float density) {
  float a0 = max(y0, 0.0);
  float a1 = max(y1, 0.0);
  float k = (a1 - a0) / 8500.0;
  float e0 = exp(-a0 / 8500.0);
  float e1 = exp(-a1 / 8500.0);
  float avg = abs(k) > 0.001 ? (e0 - e1) / k : e0;
  return density * dist * avg;
}

float envHash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

// Value-only 3D noise (same quintic lattice as envNoiseGrad3) for detail that only needs a value.
float envNoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float x00 = mix(envHash13(i), envHash13(i + vec3(1.0, 0.0, 0.0)), f.x);
  float x10 = mix(envHash13(i + vec3(0.0, 1.0, 0.0)), envHash13(i + vec3(1.0, 1.0, 0.0)), f.x);
  float x01 = mix(envHash13(i + vec3(0.0, 0.0, 1.0)), envHash13(i + vec3(1.0, 0.0, 1.0)), f.x);
  float x11 = mix(envHash13(i + vec3(0.0, 1.0, 1.0)), envHash13(i + vec3(1.0, 1.0, 1.0)), f.x);
  return mix(mix(x00, x10, f.y), mix(x01, x11, f.y), f.z);
}

// 3D value noise with analytic quintic gradient: (value, d/dx, d/dy, d/dz). True 3D sampling keeps
// billows isotropic in a wide, flat cumulus cluster (a sheared 2D projection smears into streaks).
vec4 envNoiseGrad3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec3 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float n000 = envHash13(i);
  float n100 = envHash13(i + vec3(1.0, 0.0, 0.0));
  float n010 = envHash13(i + vec3(0.0, 1.0, 0.0));
  float n110 = envHash13(i + vec3(1.0, 1.0, 0.0));
  float n001 = envHash13(i + vec3(0.0, 0.0, 1.0));
  float n101 = envHash13(i + vec3(1.0, 0.0, 1.0));
  float n011 = envHash13(i + vec3(0.0, 1.0, 1.0));
  float n111 = envHash13(i + vec3(1.0, 1.0, 1.0));
  float x00 = mix(n000, n100, u.x);
  float x10 = mix(n010, n110, u.x);
  float x01 = mix(n001, n101, u.x);
  float x11 = mix(n011, n111, u.x);
  float y0 = mix(x00, x10, u.y);
  float y1 = mix(x01, x11, u.y);
  float val = mix(y0, y1, u.z);
  float gx = (1.0 - u.y) * (1.0 - u.z) * (n100 - n000) + u.y * (1.0 - u.z) * (n110 - n010)
    + (1.0 - u.y) * u.z * (n101 - n001) + u.y * u.z * (n111 - n011);
  float gy = (1.0 - u.z) * (x10 - x00) + u.z * (x11 - x01);
  float gz = y1 - y0;
  return vec4(val, gx * du.x, gy * du.y, gz * du.z);
}

vec2 cloudWindDir() {
  vec3 w3 = normalize(uStreakDir + vec3(1e-5, 0.0, 0.0));
  return normalize(w3.xz + vec2(1e-5, 0.0));
}

// Normalised species-shaped cluster coordinates: x along the layer wind, y in units of the
// species vertical semi-axis, z across the wind. Towers lean downwind via the shear term and
// wind banks / cirrus bands are stretched along the wind by vForm.x.
vec3 cloudClusterCoord(vec3 p) {
  vec3 rel = p - vCluster.xyz;
  float radius = max(vCluster.w, 1.0);
  float thick = max(vThick, 1.0);
  vec2 wdir = cloudWindDir();
  vec2 sdir = vec2(wdir.y, -wdir.x);
  float yN = rel.y / thick;
  float along = dot(rel.xz, wdir) - vForm.y * yN * radius;
  float across = dot(rel.xz, sdir);
  return vec3(along / (radius * max(vForm.x, 0.2)), yN, across / radius);
}

// Analytic gradient of |clusterCoord|^2 / 2: the outward cluster normal in world space.
vec3 cloudClusterNormal(vec3 cq) {
  float radius = max(vCluster.w, 1.0);
  float thick = max(vThick, 1.0);
  float stretch = max(vForm.x, 0.2);
  vec2 wdir = cloudWindDir();
  vec2 sdir = vec2(wdir.y, -wdir.x);
  float gAlong = cq.x / (radius * stretch);
  float gAcross = cq.z / radius;
  float gUp = cq.y / thick - cq.x * vForm.y / (thick * stretch);
  return normalize(vec3(wdir.x * gAlong + sdir.x * gAcross, gUp, wdir.y * gAlong + sdir.y * gAcross) + vec3(0.0, 1e-6, 0.0));
}

// Returns (density proxy, rounded-lobe thickness) plus the shared-field relief gradient (world
// space) and the crevice term through the out parameters. Every puff of a cloud samples ONE
// continuous species-shaped field, and its own quad only acts as a soft volume sample: the
// puffs interlock into a single body instead of showing their own outlines.
vec2 cloudVolume(vec2 p, float detailScale, float distanceDetail, float footprint, out vec3 relief, out float crevice) {
  float boundary = 1.0 - smoothstep(0.82, 1.0, length(p));
  relief = vec3(0.0);
  crevice = 1.0;
  if (boundary <= 0.0) return vec2(0.0);
  float t = uTime * uMotion;
  vec3 wposRaw = vCenterW + vPlaneOffsetW;
  // The field is anchored to the drifting cloud (layer wind removed), so shapes travel with it.
  vec3 wpos = wposRaw - vec3(uDrift.x, 0.0, uDrift.y) * uTime;
  vec3 cq = cloudClusterCoord(wposRaw);
  float cr = length(cq);
  float phase = vForm.w;

  if (uLayerKind == 2) {
    float along = dot(vPlaneOffsetW, uStreakDir);
    // A high veil is a thin horizontal sheet: reject the huge empty part of its card before noise.
    if (abs(cq.y) > 1.85 || dot(cq.xz, cq.xz) > 2.4) return vec2(0.0);
    // Cirrus: wind-sheared veils sampled in world space, so overlapping veils share one set of
    // fibres. Long streaks along the wind, hair-thin fibres across it.
    float wAlong = dot(wpos, uStreakDir);
    float wAcross = dot(wpos, vec3(uStreakDir.z, 0.0, -uStreakDir.x));
    // Species: 0 fibratus (long parallel fibres), 1 uncinus (warped hooks + fall streaks),
    // 2 spissatus (denser, shorter fibrous patch).
    float isUncinus = 1.0 - step(0.5, abs(vSpecies - 1.0));
    float isSpissatus = step(1.5, vSpecies);
    float kAlong = mix(1.0, 0.66, isSpissatus);
    float hook = isUncinus * (sin(wAlong * 0.00042 + phase * 6.283) * 1500.0 + sin(wAlong * 0.00105 + 2.1 + phase * 3.1) * 520.0);
    float wa = wAcross + hook + (phase - 0.5) * 1800.0;
    // Height enters the fibre field and the vertical profile, so the veil is not a flat extruded
    // slab: fibres wander through the layer thickness and edges break into wisps instead of
    // ruler-straight horizontal lines when the sheet is seen edge-on from near its altitude.
    float wy = wpos.y + (phase - 0.5) * 380.0;
    float radial = sqrt(dot(cq.xz, cq.xz));
    vec2 qa = vec2(wAlong * 0.00044 * kAlong - t * 0.0028, wa * 0.0030 + wy * 0.0042);
    float f = envFbm3(qa);
    float swath = 1.0 - smoothstep(0.30, 1.00, radial + (f - 0.5) * 0.55);
    float vNoise = envNoise2(vec2(wAlong * 0.00110 + wy * 0.0045, wa * 0.0060));
    float vProf = 1.0 - smoothstep(0.25, 1.25, abs(cq.y) + (f - 0.5) * 0.35 + (vNoise - 0.5) * 0.55);
    float env = swath * vProf;
    if (env <= 0.0) return vec2(0.0);
    vec2 qb = vec2(wAlong * 0.00110 * kAlong - t * 0.0050, wa * 0.0098 + wy * 0.0130);
    float fib = envNoise2(qb);
    float fineFade = (1.0 - smoothstep(0.30, 1.30, footprint * 0.0320)) * detailScale;
    vec2 qc = vec2(wAlong * 0.00330 * kAlong - t * 0.0088, wa * 0.0320 + wy * 0.0400);
    float fine = mix(0.5, envNoise2(qc), fineFade);
    float fibreContrast = mix(1.0, 0.42, isSpissatus);
    float streaks = smoothstep(0.27, 0.66, f * 0.52 + fib * 0.42 + fine * 0.24);
    streaks = mix(0.35 + 0.65 * f, streaks, fibreContrast);
    float churn = 0.52 + 0.48 * smoothstep(0.30, 0.82, fib * 0.68 + fine * 0.32);
    float hookCrest = mix(1.0, 0.55 + 0.75 * smoothstep(0.35, 0.80, f), isUncinus);
    float densK = mix(1.12, 1.42, isSpissatus);
    float dens = env * boundary * (0.30 + 0.70 * streaks) * churn * hookCrest * densK;
    return vec2(clamp(dens, 0.0, 1.25), env * boundary * (0.42 + 0.58 * streaks));
  }

  // Cumulus / altocumulus: one lumpy body per cluster, shaped by its species envelope.
  float isLow = uLayerKind == 0 ? 1.0 : 0.0;
  // Flat condensation base: the cloud body does not exist below the species base cut.
  if (cq.y < vForm.z - 0.40 || cr > 2.6) return vec2(0.0);

  // Broad round puff lobe: cards merge into one body instead of showing their own discs.
  float yShift = 0.02 + 0.03 * isLow;
  float splat = 1.0 - smoothstep(0.42, 1.0, length(vec2(p.x, p.y + yShift)));
  if (splat <= 0.0) return vec2(0.0);

  // Shared TRUE-3D shape field anchored to the drifting cloud: isotropic billows (no sheared 2D
  // projection, so a wide flat cloud never smears into vertical curtains or diagonal streaks).
  vec3 phaseOff = vec3(phase * 137.0, phase * 71.0 + 19.0, phase * 193.0 + 47.0);
  vec3 macroFreq = mix(vec3(0.00180, 0.00230, 0.00180), vec3(0.00215, 0.00255, 0.00215), isLow);
  vec3 wq = wpos * macroFreq + phaseOff + vec3(t * 0.0030, -t * 0.0045, -t * 0.0085);
  vec4 g1 = envNoiseGrad3(wq);
  vec4 g2 = envNoiseGrad3(wq * 2.13 + vec3(17.1, -9.2, 5.7));
  float f = g1.x * 0.66 + g2.x * 0.34;
  vec3 fGrad = (g1.yzw * 0.66 + g2.yzw * (0.34 * 2.13)) * macroFreq;

  // Smooth lenticularis: smooth almond shell, so erosion is heavily toned down.
  float lensSpec = (uLayerKind == 1 && vSpecies > 1.5) ? 1.0 : 0.0;
  float erosionAmp = mix(1.0, 0.34, lensSpec);

  // Fine erosion octave, band-limited by the pixel footprint, plus a close-range octave.
  vec3 detailFreq = vec3(mix(0.0080, 0.0100, isLow), mix(0.0100, 0.0120, isLow), mix(0.0080, 0.0100, isLow));
  float detailFade = detailScale * distanceDetail * (1.0 - smoothstep(0.30, 1.20, footprint * detailFreq.y));
  float df = mix(0.5, envNoise3(wpos * detailFreq + phaseOff * 3.1 + vec3(-t * 0.0040, -t * 0.0120, -t * 0.0210)), detailFade);
  float nearDetailFade = detailFade * (1.0 - smoothstep(1400.0, 5600.0, vPuffDepth));
  if (nearDetailFade > 0.02) {
    float df2 = envNoise3(wpos * detailFreq * 3.9 + phaseOff * 7.7 + vec3(-t * 0.0110, -t * 0.0240, -t * 0.0480));
    df = mix(df, df * 0.60 + df2 * 0.40, nearDetailFade * (1.0 - 0.8 * lensSpec));
  }

  // Billow cells: rounded 3D lobes, only close to the camera and where pixels can resolve them.
  // Their analytic gradient also perturbs the shading normal, so lumps catch sunlight and the
  // crevices between them read as real cauliflower structure instead of flat texture.
  vec3 cellFreq = vec3(0.0030, 0.0040, 0.0030);
  // Altocumulus sits 5.5 km up and is usually seen from 10-35 km away, so its billows must stay
  // resolved farther out than the low cumulus layer or it flattens into smooth plates.
  float cellFar0 = uLayerKind == 1 ? 14000.0 : 8000.0;
  float cellFar1 = uLayerKind == 1 ? 36000.0 : 20000.0;
  float cellFade = detailScale
    * (1.0 - smoothstep(cellFar0, cellFar1, vPuffDepth))
    * (1.0 - smoothstep(0.30, 1.20, footprint * cellFreq.y * 1.6));
  float billow = 0.5;
  vec3 billowGrad = vec3(0.0);
  if (cellFade > 0.02) {
    vec3 wqw = wpos * cellFreq + phaseOff * 0.7 + vec3(t * 0.0018, -t * 0.0012, -t * 0.0065);
    vec4 q1 = envNoiseGrad3(wqw);
    float r1 = 1.0 - abs(2.0 * q1.x - 1.0);
    float r2 = r1;
    vec3 gw = q1.yzw * 0.60;
    // The second octave fades in smoothly over cellFade 0.25..0.45: below 0.25 its weight is zero,
    // so skipping the gradient there saves ALU far away without leaving a distance ring / seam in
    // the cloud layer (a hard threshold made puffs on either side of ~15.5 km shade differently).
    if (cellFade > 0.25) {
      vec4 q2 = envNoiseGrad3(wqw * 2.35 + vec3(11.3, 5.1, -7.7));
      float w2 = smoothstep(0.25, 0.45, cellFade);
      r2 = mix(r1, 1.0 - abs(2.0 * q2.x - 1.0), w2);
      gw += q2.yzw * (0.94 * w2);
    }
    billow = mix(0.5, r1 * 0.60 + r2 * 0.40, cellFade);
    billow = billow * billow * (3.0 - 2.0 * billow);
    gw *= cellFreq;
    // Very close to the camera a third octave breaks the lobes into florets.
    float fineCellFade = cellFade * (1.0 - smoothstep(1800.0, 9000.0, vPuffDepth))
      * (1.0 - smoothstep(0.30, 1.20, footprint * cellFreq.y * 5.0));
    if (fineCellFade > 0.02) {
      vec4 q3 = envNoiseGrad3(wqw * 5.2 + vec3(-3.1, 8.4, 27.9));
      float r3 = 1.0 - abs(2.0 * q3.x - 1.0);
      billow = mix(billow, billow * 0.70 + r3 * 0.30, fineCellFade);
      gw = mix(gw, gw * 0.70 + q3.yzw * (5.2 * cellFreq) * 0.30, fineCellFade);
    }
    billowGrad = gw * cellFade;
  }

  // The cloud outline is the species envelope carved by the shared 3D field. Detail erosion bites
  // harder near the envelope rim so silhouettes break into ragged lobes while dense cores stay
  // smooth; close to the camera the rim is also crisper (nearSharp) than at long range.
  float edgeGain = mix(0.85, 1.15, smoothstep(0.30, 0.92, cr));
  float macroAmp = (0.62 + 0.20 * (1.0 - isLow)) * erosionAmp;
  float erosion = (f - 0.5) * macroAmp
    + (df - 0.5) * 0.26 * edgeGain * mix(1.0, 0.38, lensSpec)
    + (billow - 0.5) * 0.20 * edgeGain * mix(1.0, 0.30, lensSpec);
  float nearSharp = 1.0 - smoothstep(2200.0, 14000.0, vPuffDepth);
  // Vertical domain warp: the whole envelope (top, base and rim) rolls up and down with the shared
  // field instead of being a smooth ellipsoid slice. Without it a wide, flat bank seen at a shallow
  // angle collapses its rim into a ruler-straight horizontal dividing line across the cloud layer.
  float yWarp = ((f - 0.5) * 0.50 + (billow - 0.5) * 0.30) * (1.0 - 0.70 * lensSpec);
  float crW = length(vec3(cq.x, cq.y + yWarp, cq.z));
  // Altocumulus keeps a softer, fuzzier rim than cumulus so mid-level patches do not read as
  // smooth-cut plates or wafers from below.
  float midSoft = uLayerKind == 1 ? 1.0 : 0.0;
  float envIn = 0.59 - 0.12 * nearSharp - 0.10 * midSoft;
  float envOut = 1.00 - 0.16 * nearSharp + 0.05 * midSoft;
  float env = 1.0 - smoothstep(envIn, envOut, crW + erosion);
  // Contrast the envelope so faint outer islands vanish instead of floating as detached specks,
  // while the dense body stays solid.
  env = env * env * (3.0 - 2.0 * env);
  if (env <= 0.0) return vec2(0.0);
  float lump = smoothstep(0.20, 0.82, f * 0.56 + df * 0.30 + billow * 0.24);
  float baseMask = smoothstep(vForm.z - 0.10, vForm.z + 0.35, cq.y + yWarp * 0.35 + (f - 0.5) * 0.10);
  float dens = splat * env * boundary * baseMask * (0.55 + 0.45 * lump);
  if (uLayerKind == 1) {
    // Ragged altocumulus patchwork: split the cluster into sub-clumps with real gaps and punch
    // fine holes through the patch edges instead of shading one continuous wafer.
    float clump = envNoise3(wpos * vec3(0.00105, 0.00150, 0.00105) + phaseOff * 1.9 + vec3(t * 0.0012, -t * 0.0006, -t * 0.0030));
    float gaps = smoothstep(0.34, 0.50, clump + (f - 0.5) * 0.12);
    float holes = smoothstep(0.24, 0.62, f * 0.55 + df * 0.45 + (billow - 0.5) * 0.35);
    dens *= mix(mix(0.06, 1.0, gaps) * mix(0.20, 1.0, holes), mix(0.80, 1.0, holes), lensSpec) * mix(0.94, 1.0, lensSpec);
  } else {
    // Cumulus bases thin out into ragged scud just above the condensation level.
    dens *= mix(0.80, 1.0, smoothstep(vForm.z, vForm.z + 0.45, cq.y));
  }
  float dome = sqrt(clamp(1.0 - cr * cr, 0.0, 1.0));
  // True 3D gradient of the shared field lights the lobes; main() projects it on the normal.
  float refLen = sqrt(vHalfSize.x * vHalfSize.y);
  relief = fGrad * (refLen * macroAmp * distanceDetail) + billowGrad * (refLen * 0.10 * distanceDetail);
  // Crevices between billow cells are darker and thinner than the lobes themselves.
  crevice = mix(1.0, 0.80 + 0.20 * billow, cellFade);
  return vec2(clamp(dens * 1.42, 0.0, 1.3), dome * boundary * (0.70 + 0.30 * lump));
}

void main() {
  vec2 p = vP;
  vec2 lp = p * vHalfSize;
  // Screen-space footprint in metres, taken before any discard or branch.
  float footprint = max(length(dFdx(lp)), length(dFdy(lp)));
  // Fine erosion fades with distance so far cumulus keep soft silhouettes instead of crunchy edges.
  float distanceDetail = uLayerKind == 1
    ? mix(1.0, 0.55, smoothstep(8000.0, 36000.0, vPuffDepth))
    : mix(1.0, 0.36, smoothstep(6000.0, 28000.0, vPuffDepth));
  vec3 relief = vec3(0.0);
  float crevice = 1.0;
  vec2 vol = cloudVolume(p, uDetailScale, distanceDetail, footprint, relief, crevice);
  float d0 = vol.x;
  float thick = vol.y;
  if (d0 < 0.002) discard;

  float nearFade = smoothstep(uNearFadeM * 0.28, max(uNearFadeM, 10.0), vPuffDepth);
  float farFade = 1.0 - smoothstep(uMaxDist * 0.72, uMaxDist, vPuffDepth);
  // Per-instance density only nudges the optical thickness, so no puff reads as a separate sheet.
  float densityMul = mix(0.86, 1.10, clamp(vMeta.z, 0.0, 1.0));
  float alpha = (1.0 - exp(-d0 * uDensityExtinction * densityMul)) * uOpacity * uCloudOpacity * nearFade * farFade;
  // Distant cirrus veils melt into the sky instead of reading as flat white discs near the horizon.
  if (uLayerKind == 2) alpha *= mix(1.0, 0.40, smoothstep(24000.0, 62000.0, vPuffDepth));
  // Cards that nearly envelop the camera (flying inside a cluster / at the layer's altitude) fade
  // out smoothly instead of smearing giant blurry billboards across the screen.
  alpha *= smoothstep(0.35, 0.95, vPuffDepth / max(max(vHalfSize.x, vHalfSize.y), 1.0));
  if (alpha < 0.003) discard;

  // Cluster geometry shared by every puff: one continuous species-shaped normal field.
  vec3 wposRaw = vCenterW + vPlaneOffsetW;
  vec3 cq = cloudClusterCoord(wposRaw);
  vec3 Nc = cloudClusterNormal(cq);
  vec3 reliefT = relief - Nc * dot(relief, Nc);
  vec3 N = normalize(mix(normalize(vNormalW), Nc, 0.82) - reliefT * uRelief);
  vec3 viewDir = normalize((vec4(normalize(vViewPos), 0.0) * viewMatrix).xyz);
  vec3 toCamW = -viewDir;
  // Edge-on thin cirrus veils: a flat ice sheet seen nearly tangent to the view ray would collapse
  // into a ruler-straight bright bar across the sky; melt it into the atmospheric haze instead.
  if (uLayerKind == 2) alpha *= mix(0.10, 1.0, smoothstep(0.030, 0.150, abs(viewDir.y)));
  float ndl = dot(N, uSunDir);
  float wrap = clamp((ndl + 0.35) * 0.74, 0.0, 1.0);
  wrap = wrap * wrap * (3.0 - 2.0 * wrap);

  // Analytic optical chord through the pseudo-lobe toward the sun (keeps small-scale relief).
  vec3 Lloc = normalize(vec3(dot(uSunDir, vRightW), dot(uSunDir, vUpW), dot(uSunDir, toCamW)) + vec3(0.0, 0.0, 1e-4));
  float flatScale = uLayerKind == 2 ? 0.34 : 0.92;
  vec3 P = vec3(p.x * flatScale, p.y * flatScale, clamp(thick, 0.0, 1.0) * flatScale);
  float pl2 = min(dot(P, P), 0.96);
  float plDot = dot(P, Lloc);
  float chord = max(0.0, -plDot + sqrt(max(0.0, plDot * plDot + 1.0 - pl2)));
  // Chord from this fragment toward the sun through the whole species envelope: the sunlit flank
  // exits almost immediately, the far side and the base look through the entire body.
  float clR = max(vCluster.w, 1.0);
  float clT = max(vThick, 1.0);
  float clS = max(vForm.x, 0.2);
  vec2 windDir = cloudWindDir();
  vec2 sideDir = vec2(windDir.y, -windDir.x);
  vec3 sd = vec3(
    dot(uSunDir.xz, windDir) / (clR * clS) - vForm.y * uSunDir.y / (clT * clS),
    uSunDir.y / clT,
    dot(uSunDir.xz, sideDir) / clR
  );
  vec3 cs = cq;
  float sdd = max(dot(sd, sd), 1e-12);
  float spd = dot(cs, sd);
  float sdisc = spd * spd - sdd * (dot(cs, cs) - 1.0);
  float clusterChord = sdisc > 0.0 ? max(0.0, (-spd + sqrt(sdisc)) / sdd) / clR : 0.0;
  float shadowScale = uLayerKind == 2 ? 0.18 : (uLayerKind == 1 ? 0.82 : 1.0);
  float densTerm = 0.75 + 1.45 * clamp(d0, 0.0, 1.3);
  // Thick billow cores carry more water path than thin fringes, deepening sun shadows inside the body.
  float bodyShadow = mix(0.82, 1.18, clamp(thick, 0.0, 1.0));
  float optical = (chord * 0.55 + clusterChord * 1.10 * uClusterShadow) * densTerm * uSelfShadow * shadowScale * 1.95 * bodyShadow;
  // Sun-facing slopes see a short path through the body; slopes turned away light through all of it.
  float opticalW = optical * mix(1.30, 0.74, wrap);
  // Two-octave multiple scattering: cores go grey instead of black, thin edges keep glowing.
  float sunTrans = exp(-opticalW) * 0.66 + exp(-opticalW * 0.24) * 0.34;
  // Flat, darker condensation base: little sky light reaches it and the towers above block the sun.
  float baseShade = 1.0;
  if (uLayerKind == 0) baseShade = mix(0.42, 1.0, smoothstep(vForm.z, vForm.z + 0.90, cq.y));
  else if (uLayerKind == 1) baseShade = mix(0.68, 1.0, smoothstep(vForm.z, vForm.z + 0.90, cq.y));
  // Direct sunlight only exists while the sun is above the horizon; below it the sky dome is the
  // only light source, so relief / occlusion terms must not keep carving a sunlit shape.
  float sunUp = smoothstep(-0.04, 0.05, uSunDir.y);
  // Dawn/dusk underlighting: a sun just below (or grazing) the horizon still lights cloud bases
  // and flanks through a long warm path, so twilight clouds glow from below instead of going flat.
  float twilight = smoothstep(-0.10, 0.02, uSunDir.y) * (1.0 - smoothstep(0.04, 0.22, uSunDir.y));

  float vertical = clamp(0.50 + 0.42 * cq.y + 0.20 * thick + 0.18 * N.y, 0.0, 1.0);
  float coreOcc = smoothstep(0.18, 0.95, d0);
  // Twilight: the bright horizon band becomes the dominant sky light for the cloud body.
  vec3 skyAmb = uSkyColor * 1.12 + uHazeColor * (0.14 + 0.34 * (1.0 - sunUp));
  vec3 bounceAmb = (uGroundColor * 1.15 + uSunColor * (uSunIntensity * 0.028)) * 0.85;
  vec3 ambientCol = mix(bounceAmb, skyAmb, vertical) * (0.26 + 0.46 * uHemiIntensity);
  // Core occlusion of the sky light is a daytime effect (a thick core hides the sky behind it);
  // with the sun down the whole dome lights the cloud evenly, so keep the body from blotching.
  ambientCol *= mix(1.0, uLayerKind == 2 ? 0.80 : 0.38, coreOcc * mix(0.30, 1.0, sunUp)) * mix(0.62, 1.08, vertical);
  ambientCol *= baseShade;
  ambientCol *= mix(1.0, crevice, 0.70);

  float mu = dot(viewDir, uSunDir);
  float phase = mix(envHg(mu, 0.60), envHg(mu, -0.22), 0.24);
  float bodyPhase = 0.64 + 0.16 * min(phase, 3.6);
  float direct = sunTrans * bodyPhase * (0.14 + 0.86 * wrap * wrap) * baseShade * crevice * sunUp;
  // Powder: away from the sun, the thin fringes of a dense lobe read darker than its body.
  float powder = 1.0 - exp(-d0 * 5.0);
  direct *= mix(1.0, 0.58 + 0.42 * powder, 0.50 * (1.0 - clamp(mu, 0.0, 1.0)) * (uLayerKind == 2 ? 0.0 : 1.0));
  direct += 0.02 * (0.35 + 0.65 * wrap) * (1.0 - 0.40 * coreOcc);
  ambientCol *= vec3(0.88, 0.97, 1.10);
  vec3 col = uTint * (ambientCol + uSunColor * (uSunIntensity * 1.15 * direct));
  // Overcast / storm decks: dim the body and press dense cores toward the grey cloud base
  // colour so a high straight-line sun cannot leave cumulus looking bright and fair-weather.
  col *= mix(1.0, 0.58, uWeatherDarkness);
  col = mix(col, uCloudFogColor * 0.66, uWeatherDarkness * 0.36 * coreOcc);
  if (twilight > 0.001) {
    vec3 lowDir = normalize(vec3(uSunDir.x, min(uSunDir.y, 0.0) - 0.20, uSunDir.z));
    float wrapLow = clamp((dot(N, lowDir) + 0.30) * 0.72, 0.0, 1.0);
    wrapLow = wrapLow * wrapLow * (3.0 - 2.0 * wrapLow);
    float lowTrans = exp(-optical * 0.85) * 0.55 + exp(-optical * 0.22) * 0.45;
    float lowDirect = lowTrans * (0.30 + 0.70 * wrapLow * wrapLow) * (0.55 + 0.45 * smoothstep(vForm.z, vForm.z + 0.90, cq.y));
    col += uTint * uSunColor * (twilight * (0.45 + 0.55 * uSunIntensity) * 1.6 * lowDirect);
  }

  // Silver lining: only thin cloud seen toward the sun catches the forward-scatter peak.
  float thinEdge = 1.0 - smoothstep(0.05, 0.38, d0);
  float forwardPeak = envPow7(max(mu, 0.0));
  col += uSunColor * (uSunIntensity * thinEdge * forwardPeak * uSilverLining * 0.55 * (0.25 + 0.75 * sunUp));
  float rim = pow(clamp(1.0 - abs(dot(N, toCamW)), 0.0, 1.0), 3.0);
  col += skyAmb * rim * 0.18 * (uLayerKind == 2 ? 0.5 : 1.0);
  // Lightning lights the deck from inside: cores flare brighter than thin edges.
  col += vec3(0.52, 0.64, 0.94) * uLightning * (0.26 + 0.86 * coreOcc + 0.30 * vertical);

  // Aerial perspective through an exponential atmosphere. The in-scattered colour is the sky
  // radiance behind the cloud, so distant decks dissolve into the exact sky colour at that
  // bearing instead of a flat haze tint, and the horizon transition needs no special case.
  float camY = max(cameraPosition.y, 0.0);
  float worldY = vCenterW.y + uRenderOrigin.y;
  float layerHaze = uLayerKind == 2 ? 0.80 : 0.90;
  float tau = envAerialTau(max(vPuffDepth - 1200.0, 0.0), camY, worldY, uHazeDensity * layerHaze);
  float fogF = 1.0 - exp(-tau - uInCloud * 0.011 * vPuffDepth);
  vec3 skyBehind = envSkyBaseRadiance(
    viewDir, uSunDir, uZenith, uHorizon, uHazeColor, uSunColor,
    0.22 + 0.78 * clamp(uSunIntensity / 3.0, 0.0, 1.0)
  );
  vec3 fogCol = mix(skyBehind, uCloudFogColor, clamp(uInCloud, 0.0, 1.0));
  float horizonBand = exp(-abs(viewDir.y) * 24.0) * smoothstep(10000.0, 46000.0, vPuffDepth);
  col = mix(col, fogCol, clamp(max(fogF, horizonBand * uHorizonFusion), 0.0, 1.0));

  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const AIRFLOW_VERTEX = /* glsl */ `
attribute vec4 aSeed;
attribute float aKind;
uniform float uTime;
uniform vec3 uFlow;
uniform vec3 uAircraftWorld;
uniform float uTurbulence;
uniform float uTurbEnergy;
uniform float uConveyor;
uniform float uOpacity;
uniform float uSeedPhase;
varying float vSide;
varying vec3 vColor;
varying float vAlpha;

// Analytic sweep of one streamline through mean flow + coherent eddies + wing-tip wake.
// aKind: 0 = laminar streamline, 1 = wing-tip vortex filament, 2 = wake-eddy tracer.
vec3 airflowCenter(
  vec4 seed, float along, float tailS, float lenS,
  vec3 A, vec3 R, vec3 U, float speed, float wakeAmt, float turbAmp, float vortexGain
) {
  float s = tailS + along * lenS;
  float x0 = seed.x * 29.0;
  float y0 = seed.y * 12.5;
  float p1 = seed.w * 6.28318 + uSeedPhase;
  vec3 baseLocal = R * x0 + U * y0 + A * s;
  vec3 w = uAircraftWorld + baseLocal;

  // Coherent eddies: nearby streamlines bend together because phases depend on world position.
  float wavX = sin(w.y * 0.18 + s * 0.11 + uTime * 0.90) * 0.62
    + sin(w.x * 0.07 - s * 0.19 + uTime * 1.30 + seed.w * 0.7) * 0.38;
  float wavY = sin(w.x * 0.14 + s * 0.17 - uTime * 0.75) * 0.58
    + cos(w.z * 0.11 - s * 0.15 + uTime * 1.10 + seed.w * 0.9) * 0.42;
  float wavS = sin(w.y * 0.12 + w.x * 0.07 + uTime * 0.60 + p1 * 0.35) * 0.45;
  float dx = turbAmp * wavX;
  float dy = turbAmp * wavY;
  float ds = turbAmp * 0.42 * wavS;

  // Trailing pair of wing-tip vortices: helical rotation about each contracted, sinking core.
  float sw = smoothstep(0.0, 9.0, s);
  float decay = 1.0 - exp(-max(s, 0.0) / 25.0);
  float sideCore = clamp(x0 * 0.5, -1.0, 1.0);
  float cx = sideCore * (9.7 - 1.6 * sw);
  float cy = -0.8 - 0.055 * max(s, 0.0);
  vec2 d = vec2(x0 + dx - cx, y0 + dy - cy);
  float r2 = dot(d, d);
  float theta = sideCore * wakeAmt * vortexGain * 5.6 * decay / (0.085 * r2 + 0.8);
  float ct = cos(theta);
  float st = sin(theta);
  vec2 dr = vec2(d.x * ct - d.y * st, d.x * st + d.y * ct);
  float wx = cx + dr.x;
  float wy = cy + dr.y;

  // Downwash behind the wing, gentle upwash ahead of it.
  float spanW = exp(-(x0 * x0) / 225.0);
  float down = wakeAmt * 2.6 * spanW * smoothstep(0.0, 12.0, s) * exp(-max(s - 12.0, 0.0) / 65.0);
  float up = wakeAmt * 0.75 * spanW * (1.0 - smoothstep(-8.0, 3.0, s)) * smoothstep(-28.0, -8.0, s);
  wy += up - down;

  // Wake turbulence grows behind the aircraft with ambient turbulence intensity.
  float eddyGain = mix(1.0, 2.0, step(1.5, aKind));
  float wakeEddy = wakeAmt * smoothstep(4.0, 18.0, s) * (0.35 + 1.1 * uTurbulence) * eddyGain;
  wx += wakeEddy * 0.95 * sin(s * 0.27 - y0 * 0.23 - uTime * 1.6 + p1);
  wy += wakeEddy * 1.35 * sin(s * 0.31 + x0 * 0.17 + uTime * 1.9 + p1 * 1.3);

  return R * wx + U * wy + A * (s + ds);
}

void main() {
  float along = clamp(uv.x, 0.0, 1.0);
  float sideSign = uv.y >= 0.0 ? 1.0 : -1.0;
  vec3 flow = uFlow;
  float speed = length(flow);
  vec3 A = speed > 0.05 ? flow / speed : vec3(0.0, 0.0, 1.0);
  vec3 U = vec3(0.0, 1.0, 0.0) - A * A.y;
  float upLen = length(U);
  U = upLen > 0.02 ? U / upLen : vec3(0.0, 1.0, 0.0);
  vec3 R = normalize(cross(U, A) + vec3(1e-4, 0.0, 0.0));
  U = normalize(cross(A, R));

  float isVortex = step(0.5, aKind) * (1.0 - step(1.5, aKind));
  float isTurb = step(1.5, aKind);
  float wakeAmt = smoothstep(16.0, 80.0, speed);
  float turbAmp = uTurbulence * (4.0 + 0.040 * clamp(speed, 0.0, 460.0)) * (0.62 + 0.38 * clamp(uTurbEnergy, 0.0, 1.5));
  float wob = mix(0.40, 0.18, isVortex);
  wob = mix(wob, 1.75, isTurb);
  float vortexGain = mix(0.20, 1.75, isVortex);
  float lenS = mix(26.0, 44.0, smoothstep(70.0, 360.0, speed)) * (0.84 + 0.28 * aSeed.w);
  lenS *= mix(1.0, 1.25, isVortex);
  float frac = fract(aSeed.z + uTime * uConveyor);
  float headS = mix(-38.0, 58.0, frac);
  headS = mix(headS, mix(2.0, 58.0, frac), isVortex);
  float tailS = headS - lenS;
  float sMid = tailS + along * lenS;

  vec3 localP = airflowCenter(aSeed, along, tailS, lenS, A, R, U, speed, wakeAmt, turbAmp * wob, vortexGain);
  vec3 localNext = airflowCenter(aSeed, min(along + 0.022, 1.0), tailS, lenS, A, R, U, speed, wakeAmt, turbAmp * wob, vortexGain);
  vec3 localPrev = airflowCenter(aSeed, max(along - 0.022, 0.0), tailS, lenS, A, R, U, speed, wakeAmt, turbAmp * wob, vortexGain);
  vec3 tangent = normalize(localNext - localPrev + vec3(1e-5, 0.0, 0.0));
  vec3 centerW = (modelMatrix * vec4(localP, 1.0)).xyz;
  vec3 toCam = cameraPosition - centerW;
  float dist = length(toCam);
  vec3 viewDir = toCam / max(dist, 1e-4);
  vec3 sideAxis = cross(tangent, viewDir);
  float sideLen = length(sideAxis);
  sideAxis = sideLen > 0.001 ? sideAxis / sideLen : normalize(cross(tangent, vec3(0.0, 1.0, 0.0)) + vec3(1e-4, 0.0, 0.0));
  float halfW = clamp(dist * 0.00135, 0.035, 1.4) * (0.72 + 0.55 * aSeed.w) * mix(1.0, 1.25, isVortex);
  vec3 worldP = centerW + sideAxis * sideSign * halfW;
  gl_Position = projectionMatrix * viewMatrix * vec4(worldP, 1.0);

  // Colour reads the local flow: cyan/teal core, pale-cyan vortex turns, amber turbulence.
  float x0 = aSeed.x * 29.0;
  float y0 = aSeed.y * 12.5;
  float decay = 1.0 - exp(-max(sMid, 0.0) / 25.0);
  float sideCore = x0 >= 0.0 ? 1.0 : -1.0;
  float cx = sideCore * (9.7 - 1.6 * smoothstep(0.0, 9.0, sMid));
  float cy = -0.8 - 0.055 * max(sMid, 0.0);
  vec2 d = vec2(x0 - cx, y0 - cy);
  float swirl = isVortex * wakeAmt * mix(0.35, 1.0, decay);
  swirl += (1.0 - isVortex) * clamp(wakeAmt * decay * 0.40 / (0.085 * dot(d, d) + 0.8), 0.0, 1.0);
  float p1 = aSeed.w * 6.28318 + uSeedPhase;
  float waveArg = uAircraftWorld.y * 0.12 + uAircraftWorld.x * 0.07 + sMid * 0.12 + uTime * 0.8 + p1;
  float heatBase = uTurbulence * (0.35 + 0.22 * sin(waveArg)) * (0.80 + 0.30 * clamp(uTurbEnergy, 0.0, 1.5));
  float heatTurb = clamp(0.55 + 0.45 * sin(waveArg * 1.3), 0.0, 1.0) * smoothstep(0.02, 0.25, uTurbulence);
  float heat = clamp(mix(heatBase, heatTurb, isTurb), 0.0, 1.0);
  vec3 laminar = mix(vec3(0.16, 0.55, 0.98), vec3(0.15, 0.86, 0.98), smoothstep(40.0, 340.0, speed));
  vec3 col = mix(laminar, vec3(0.80, 0.97, 1.0), swirl * mix(0.45, 0.92, isVortex));
  col = mix(col, vec3(1.0, 0.52, 0.12), heat * 0.86);
  float pulse = pow(0.5 + 0.5 * sin((along * 2.1 - (uTime * (uConveyor * 4.2) + aSeed.w * 0.6)) * 6.28318), 3.0);
  float sFade = smoothstep(-39.0, -29.0, sMid) * (1.0 - smoothstep(43.0, 59.0, sMid));
  float tipFade = smoothstep(0.0, 0.08, along) * (1.0 - smoothstep(0.90, 1.0, along));
  float kindAlpha = mix(0.78, 1.0, isVortex);
  kindAlpha = mix(kindAlpha, 0.95, isTurb);
  vSide = sideSign;
  vColor = col * (0.86 + 0.30 * pulse);
  vAlpha = uOpacity * kindAlpha * sFade * tipFade * (0.55 + 0.45 * pulse) * (0.82 + 0.26 * clamp(heat + isVortex * 0.35, 0.0, 1.0));
}
`;

export const AIRFLOW_FRAGMENT = /* glsl */ `
precision highp float;
varying float vSide;
varying vec3 vColor;
varying float vAlpha;
void main() {
  float edge = 1.0 - abs(vSide);
  float soft = smoothstep(0.0, 0.85, edge);
  float core = smoothstep(0.25, 0.92, edge);
  float alpha = vAlpha * soft * (0.42 + 0.58 * core);
  vec3 col = vColor * (0.82 + 0.30 * core) + vec3(0.10, 0.10, 0.08) * core;
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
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
