// src/environment/shaders.ts
// GLSL sources for the RANGE-02 environment lane. All colours arriving in uniforms are LINEAR
// (converted from the sRGB hex strings of pure.ts via THREE.Color). Tone mapping / output colour
// space conversion happen at the end of each fragment shader through three's standard chunks.

const GLSL_NOISE = /* glsl */ `
float envHash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float envHash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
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
  float elev = asin(clamp(dir.y, -1.0, 1.0));
  float h = elev + uHorizonDip;
  float up = clamp(h / 1.5707963, 0.0, 1.0);
  float t = pow(up, 0.5);
  vec3 col = mix(uHorizon, uZenith, t);

  // Warm scattering band hugging the horizon (stronger toward the sun azimuth).
  vec3 flatDir = normalize(vec3(dir.x, 0.0, dir.z) + vec3(1e-5));
  vec3 flatSun = normalize(vec3(uSunDir.x, 0.0, uSunDir.z) + vec3(1e-5));
  float sunAz = max(dot(flatDir, flatSun), 0.0);
  float band = exp(-max(h, 0.0) * 9.0);
  col += uSunColor * band * (0.05 + 0.16 * sunAz * sunAz);

  // Mie-like glow around the sun plus the solar disk.
  float mu = max(dot(dir, uSunDir), 0.0);
  float glow = pow(mu, 6.0) * 0.20 + pow(mu, 48.0) * 0.42 + pow(mu, 600.0) * 1.05;
  col += uSunColor * glow * (0.22 + 0.78 * uSunDisk) * (0.35 + 0.65 * exp(-max(h, 0.0) * 3.0));
  float disk = smoothstep(0.999972, 0.999992, mu);
  col += uSunColor * disk * 22.0 * uSunDisk * smoothstep(-0.01, 0.02, h);

  // Procedural star lattice (no texture). Fades near the horizon and with daylight.
  float starVis = uStarVisibility * smoothstep(0.02, 0.28, h);
  if (starVis > 0.001) {
    float s = starLayer(dir, 230.0, 0.9955) + starLayer(dir, 95.0, 0.998) * 1.7;
    col += vec3(0.82, 0.90, 1.0) * s * starVis * (0.55 + 0.45 * (1.0 - t));
  }

  // Below the apparent (dipped) horizon: the Earth/haze tone fills the limb gap.
  if (h < 0.0) {
    col = mix(uHaze, uGround, clamp(-h * 4.0, 0.0, 1.0));
  }
  float hazeBand = exp(-abs(h) * 24.0);
  col = mix(col, uHaze, clamp(hazeBand * 0.55, 0.0, 1.0));

  // In-cloud whiteout blends the entire sky toward the cloud-scattered light colour.
  col = mix(col, uCloudFog, clamp(uInCloud, 0.0, 1.0));

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const TERRAIN_VERTEX = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec3 vViewPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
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
uniform float uCloudShadowStrength;
uniform vec2 uShadowCenter;
uniform float uShadowSize;
uniform sampler2D uShadowMap;
uniform float uCutHalf;
uniform vec2 uCutCenter;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec3 vViewPos;

${GLSL_NOISE}

void main() {
  if (uCutHalf > 0.0) {
    if (abs(vWorld.x - uCutCenter.x) < uCutHalf && abs(vWorld.z - uCutCenter.y) < uCutHalf) discard;
  }
  vec3 N = normalize(vNormalW);
  float dist = length(vViewPos);
  float detail = exp(-dist / 14000.0);
  float h = vWorld.y;
  float r = length(vWorld.xz);
  float dryW = 1.0 - smoothstep(9000.0, 14000.0, r);

  float n1 = envFbm(vWorld.xz * 0.0006 + 3.1);
  float n2 = envFbm(vWorld.xz * 0.0045 - 1.7);
  float n3 = envNoise2(vWorld.xz * 0.028);

  // Dry-lake salt pan: warm grey with mottling and fine polygonal cracks.
  vec3 salt = mix(vec3(0.205, 0.19, 0.155), vec3(0.36, 0.33, 0.265), clamp(n1 * 0.55 + n2 * 0.45, 0.0, 1.0));
  float crackField = abs(envNoise2(vWorld.xz * 0.011 + 7.3) - 0.5);
  float crack = (1.0 - smoothstep(0.0, 0.035, crackField)) * 0.3 * detail;
  salt *= 1.0 - crack;
  salt *= 0.9 + 0.2 * n3 * detail;

  // Plains: olive / tan land cover with lowland vegetation patchwork.
  vec3 plain = mix(vec3(0.085, 0.085, 0.048), vec3(0.17, 0.135, 0.075), clamp(n1 * 0.6 + n3 * 0.4, 0.0, 1.0));
  float fieldPatch = smoothstep(0.45, 0.6, envNoise2(vWorld.xz * 0.0009 + 31.0));
  plain = mix(plain, plain * vec3(0.82, 0.95, 0.74), fieldPatch * 0.55 * (1.0 - dryW));

  float sand = (1.0 - smoothstep(0.0, 42.0, abs(h - 10.0))) * (1.0 - dryW) * step(-4.0, h);
  vec3 base = mix(plain, vec3(0.24, 0.195, 0.125), sand * 0.8);
  base = mix(base, salt, dryW);

  // Procedural range calibration marks on the dry lake (painted in world space, derivative-
  // antialiased so there is no z-fighting with the terrain). These are synthetic range marks,
  // not real runway numbers or a real aerodrome.
  // Derivatives are taken in uniform control flow (top level) before the branch.
  float fwr = fwidth(r);
  float fwz = fwidth(vWorld.z);
  float fwx = fwidth(vWorld.x);
  if (dryW > 0.01 && r < 9200.0) {
    float ringPhase = abs(fract(r / 1000.0 + 0.5) - 0.5) * 1000.0;
    float ring = 1.0 - smoothstep(fwr * 0.6, fwr * 2.2 + 0.4, ringPhase);
    ring *= step(500.0, r) * (1.0 - smoothstep(8200.0, 8600.0, r));
    float crossZ = 1.0 - smoothstep(fwz * 0.6, fwz * 2.2 + 0.4, abs(vWorld.z));
    float crossX = 1.0 - smoothstep(fwx * 0.6, fwx * 2.2 + 0.4, abs(vWorld.x));
    float tickPhaseX = abs(fract(vWorld.x / 500.0 + 0.5) - 0.5) * 500.0;
    float tickX = (1.0 - smoothstep(fwx * 0.7, fwx * 2.2 + 0.4, tickPhaseX)) * (1.0 - smoothstep(22.0, 46.0, abs(vWorld.z)));
    float tickPhaseZ = abs(fract(vWorld.z / 500.0 + 0.5) - 0.5) * 500.0;
    float tickZ = (1.0 - smoothstep(fwz * 0.7, fwz * 2.2 + 0.4, tickPhaseZ)) * (1.0 - smoothstep(22.0, 46.0, abs(vWorld.x)));
    float mark = clamp(max(max(ring, max(crossZ, crossX)), max(tickX, tickZ)), 0.0, 1.0);
    mark *= (1.0 - smoothstep(6200.0, 9000.0, r)) * 0.42;
    base = mix(base, vec3(0.60, 0.56, 0.48), mark);
  }

  // Rock on steep slopes.
  float slope = 1.0 - clamp(N.y, 0.0, 1.0);
  float rock = smoothstep(0.2, 0.46, slope + (n2 - 0.5) * 0.14);
  base = mix(base, vec3(0.07, 0.068, 0.066) * (0.8 + 0.45 * n3), rock * (1.0 - dryW));

  // Snow on the highest ridges (less on steep faces).
  float snow = smoothstep(2200.0, 3100.0, h + (n2 - 0.5) * 320.0) * (1.0 - smoothstep(0.3, 0.7, slope));
  base = mix(base, vec3(0.52, 0.54, 0.56), snow * (1.0 - dryW));

  // Submerged basin.
  base = mix(base, vec3(0.012, 0.03, 0.035), 1.0 - smoothstep(-45.0, 0.0, h));

  float ndl = max(dot(N, uSunDir), 0.0);

  // Analytic cloud-shadow lookup (CPU-baked from the same cluster field as the clouds).
  float shadow = 0.0;
  if (uCloudShadowStrength > 0.001) {
    vec2 suv = (vWorld.xz - uShadowCenter) / uShadowSize + 0.5;
    vec2 e = smoothstep(vec2(0.0), vec2(0.06), suv) * smoothstep(vec2(0.0), vec2(0.06), vec2(1.0) - suv);
    shadow = texture2D(uShadowMap, suv).r * e.x * e.y * uCloudShadowStrength;
  }

  vec3 direct = uSunColor * uSunIntensity * (1.0 - 0.7 * shadow) * ndl;
  vec3 ambient = mix(uGroundColor, uSkyColor, 0.5 + 0.5 * N.y) * uHemiIntensity * 0.52;
  vec3 col = base * (direct + ambient);
  col *= 0.9 + 0.1 * (n3 * detail + (1.0 - detail));

  // Aerial perspective + in-cloud extinction.
  float dens = uHazeDensity + uInCloud * 0.014;
  vec3 fogCol = mix(uHazeColor, uCloudFogColor, clamp(uInCloud, 0.0, 1.0));
  float fogF = 1.0 - exp(-dist * dens);
  col = mix(col, fogCol, clamp(fogF, 0.0, 1.0));

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const WATER_VERTEX = /* glsl */ `
varying vec3 vWorld;
varying vec3 vViewPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vec4 mv = viewMatrix * wp;
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

export const WATER_FRAGMENT = /* glsl */ `
precision highp float;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uHazeColor;
uniform vec3 uCloudFogColor;
uniform float uSunIntensity;
uniform float uHemiIntensity;
uniform float uHazeDensity;
uniform float uInCloud;
uniform float uTime;
varying vec3 vWorld;
varying vec3 vViewPos;

void main() {
  float t = uTime;
  vec2 w = vWorld.xz;
  vec3 N = normalize(vec3(
    0.024 * sin(w.x * 0.0029 + t * 0.55) + 0.013 * sin(w.y * 0.0091 - t * 0.9) + 0.006 * sin((w.x + w.y) * 0.021 + t * 1.7),
    1.0,
    0.024 * cos(w.y * 0.0027 + t * 0.48) + 0.013 * cos(w.x * 0.0103 + t * 1.05) + 0.006 * cos((w.x - w.y) * 0.019 - t * 1.4)
  ));
  vec3 V = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 5.0);
  vec3 deep = vec3(0.006, 0.032, 0.05);
  vec3 skyRef = mix(uHorizon, uZenith, 0.35);
  vec3 col = mix(deep, skyRef, 0.1 + 0.82 * fres) * (0.35 + 0.45 * uHemiIntensity);
  vec3 H = normalize(V + uSunDir);
  float nh = max(dot(N, H), 0.0);
  col += uSunColor * (pow(nh, 240.0) * 0.9 + pow(nh, 22.0) * 0.05) * uSunIntensity * smoothstep(-0.02, 0.06, uSunDir.y);

  float dist = length(vViewPos);
  float dens = uHazeDensity + uInCloud * 0.014;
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
varying vec2 vUv;
varying float vSeed;
varying float vPuff;
varying vec3 vWorldCenter;
varying vec3 vNormalW;
varying float vViewDist;
uniform float uTime;
void main() {
  vUv = uv;
  vSeed = aSeed;
  vPuff = aPuff;
  vec4 centerWorld = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vWorldCenter = centerWorld.xyz;
  float sx = length(instanceMatrix[0].xyz);
  float sy = length(instanceMatrix[1].xyz);
  vec4 mvCenter = viewMatrix * centerWorld;
  float ang = aSeed * 6.2831853 + uTime * 0.015 * (aPuff - 0.5);
  float c = cos(ang);
  float s = sin(ang);
  vec2 p = position.xy * vec2(sx, sy);
  vec2 pr = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  vec4 mv = mvCenter + vec4(pr, 0.0, 0.0);
  vViewDist = length(mv.xyz);
  vec2 q = uv * 2.0 - 1.0;
  vec3 nView = vec3(q.x, q.y, sqrt(max(0.0, 1.0 - dot(q, q))));
  vNormalW = normalize((vec4(nView, 0.0) * viewMatrix).xyz);
  gl_Position = projectionMatrix * mv;
}
`;

export const CLOUD_FRAGMENT = /* glsl */ `
precision highp float;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uHazeColor;
uniform vec3 uCloudFogColor;
uniform vec3 uTint;
uniform float uSunIntensity;
uniform float uHemiIntensity;
uniform float uHazeDensity;
uniform float uInCloud;
uniform float uOpacity;
uniform float uMaxDist;
uniform float uTime;
uniform float uSeedBase;
varying vec2 vUv;
varying float vSeed;
varying float vPuff;
varying vec3 vWorldCenter;
varying vec3 vNormalW;
varying float vViewDist;

${GLSL_NOISE}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;

  float sd = vSeed * 37.0 + uSeedBase;
  vec2 q = p * (1.5 + 1.5 * vPuff) + vec2(sd, sd * 0.37) + vec2(uTime * 0.005, uTime * 0.002);
  float n = envFbm(q * 1.7 + 4.2);
  float n2 = envNoise2(p * 4.5 + sd + uTime * 0.008);
  float edge = r + (n - 0.5) * 0.95 + (n2 - 0.5) * 0.22;
  float shape = 1.0 - smoothstep(0.24, 1.0, edge);
  if (shape < 0.004) discard;

  vec3 N = normalize(vNormalW);
  vec3 toCam = normalize(cameraPosition - vWorldCenter);
  float ndl = dot(N, uSunDir);
  float wrap = clamp(ndl * 0.5 + 0.5, 0.0, 1.0);
  float lit = smoothstep(-0.15, 0.75, ndl);

  // Ambient (sky-lit) shade + direct sun-lit body.
  vec3 shadowCol = vec3(0.30, 0.36, 0.46) * (0.55 + 0.45 * wrap) * (uHemiIntensity * 0.9);
  vec3 litCol = uSunColor * uSunIntensity * (0.5 + 0.5 * wrap) * 0.62;
  vec3 col = uTint * mix(shadowCol, litCol, lit);

  // Silver lining when looking toward the sun through the cloud edge.
  float phase = pow(max(dot(-toCam, uSunDir), 0.0), 5.0);
  float rim = pow(1.0 - abs(dot(N, toCam)), 2.5);
  col += uSunColor * uSunIntensity * phase * rim * 0.6;

  // Top-lit / bottom-shaded body.
  col *= 0.84 + 0.3 * clamp(N.y * 0.5 + 0.5, 0.0, 1.0);

  // Haze + in-cloud extinction toward the cloud fog colour.
  float dens = uHazeDensity + uInCloud * 0.01;
  col = mix(col, mix(uHazeColor, uCloudFogColor, clamp(uInCloud, 0.0, 1.0)), clamp(1.0 - exp(-vViewDist * dens), 0.0, 1.0));

  float nearFade = smoothstep(28.0, 85.0, vViewDist);
  float farFade = 1.0 - smoothstep(uMaxDist * 0.72, uMaxDist, vViewDist);
  float alpha = shape * uOpacity * nearFade * farFade;
  alpha *= 0.7 + 0.3 * smoothstep(0.1, 0.9, shape);
  if (alpha < 0.003) discard;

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
  vec3 col = mix(uHorizon, uZenith, pow(up, 0.5));
  col = mix(col * 0.22, col, smoothstep(-0.15, 0.05, dir.y));
  float mu = max(dot(dir, uSunDir), 0.0);
  col += uSunColor * (pow(mu, 24.0) * 0.6 + pow(mu, 400.0) * 2.0) * uSunIntensity * 0.35;
  gl_FragColor = vec4(col, 1.0);
}
`;
